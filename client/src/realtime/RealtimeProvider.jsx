import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { nowMicros } from '../lib/format';

const RealtimeContext = createContext(null);

const SERIES_LEN = 240; // 2 minutes at 2 snapshots/s
const TAIL_LEN = 150;
const GAP_LEN = 60;

/**
 * One socket for the whole app.
 *  - metrics snapshots (2/s) and the rolling series go into React state
 *  - sampled packets are stamped with ts.ui on arrival, acked back to the
 *    server, and handed to `packetBus` subscribers (the pipeline canvas)
 *    without going through React, so 40+ packets/s don't cause re-renders
 *  - the live tail list is flushed into state at most 4 times a second
 */
export function RealtimeProvider({ children }) {
  const [connected, setConnected] = useState(false);
  const [hello, setHello] = useState(null);
  const [snapshot, setSnapshot] = useState(null);
  const [series, setSeries] = useState([]);
  const [tail, setTail] = useState([]);
  const [gaps, setGaps] = useState([]);
  const [paused, setPaused] = useState(false);

  const busRef = useRef(new Set());
  const pausedRef = useRef(false);
  pausedRef.current = paused;

  useEffect(() => {
    const socket = io({ transports: ['websocket'] });
    let pendingAcks = [];
    let pendingTail = [];

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('hello', (h) => {
      setHello(h);
      if (h.snapshot) setSnapshot(h.snapshot);
    });

    socket.on('metrics', (s) => {
      setSnapshot(s);
      setSeries((prev) => {
        const point = {
          t: s.t,
          rx: s.rates.rx ?? 0,
          db: s.rates.dbWritten ?? 0,
          ...Object.fromEntries(Object.entries(s.hops).map(([k, v]) => [`${k}_p50`, v.p50])),
          ...Object.fromEntries(Object.entries(s.hops).map(([k, v]) => [`${k}_p99`, v.p99])),
        };
        const next = prev.length >= SERIES_LEN ? prev.slice(prev.length - SERIES_LEN + 1) : prev.slice();
        next.push(point);
        return next;
      });
    });

    socket.on('packets', (packets) => {
      const ui = nowMicros();
      for (const p of packets) {
        p.ts.ui = ui;
        p.lat.delivery = ui - p.ts.ws;
        p.lat.e2e = ui - p.ts.exch;
        pendingAcks.push({ session: p.session, seq: p.seq, ui });
      }
      for (const fn of busRef.current) fn(packets);
      if (!pausedRef.current) pendingTail.push(...packets);
    });

    socket.on('gap', (gap) => {
      setGaps((prev) => {
        const key = `${gap.session}:${gap.from}`;
        const rest = prev.filter((g) => `${g.session}:${g.from}` !== key);
        return [gap, ...rest].slice(0, GAP_LEN);
      });
    });

    socket.on('session-reset', () => {
      setTail([]);
      setGaps([]);
    });

    const ackTimer = setInterval(() => {
      if (pendingAcks.length && socket.connected) {
        socket.emit('ack', pendingAcks.splice(0, 1000));
      }
    }, 250);
    const tailTimer = setInterval(() => {
      if (!pendingTail.length) return;
      const batch = pendingTail.reverse();
      pendingTail = [];
      setTail((prev) => [...batch, ...prev].slice(0, TAIL_LEN));
    }, 250);

    return () => {
      clearInterval(ackTimer);
      clearInterval(tailTimer);
      socket.disconnect();
    };
  }, []);

  const value = useMemo(
    () => ({
      connected,
      hello,
      snapshot,
      series,
      tail,
      gaps,
      paused,
      setPaused,
      subscribePackets: (fn) => {
        busRef.current.add(fn);
        return () => busRef.current.delete(fn);
      },
    }),
    [connected, hello, snapshot, series, tail, gaps, paused]
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useRealtime() {
  const ctx = useContext(RealtimeContext);
  if (!ctx) throw new Error('useRealtime must be used inside RealtimeProvider');
  return ctx;
}
