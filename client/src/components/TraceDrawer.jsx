import { useEffect, useState } from 'react';
import Icon from './Icon';
import HexDump from './HexDump';
import { api } from '../lib/api';
import { buildSpans, mergePacket, STAGE_LABELS } from '../lib/trace';
import { fmtUs, fmtClockUs, fmtPx } from '../lib/format';

const STAGES = ['exch', 'send', 'rx', 'decode', 'seq', 'book', 'db', 'ws', 'ui'];

export default function TraceDrawer({ packet: initial, onClose }) {
  const [stored, setStored] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!initial) return;
    setStored(null);
    setError('');
    let cancelled = false;
    // the batch may still be in flight to Mongo; retry briefly before giving up
    const load = async (attempt = 0) => {
      try {
        const { packet } = await api.packet(initial.session, initial.seq);
        if (!cancelled) setStored(packet);
      } catch (err) {
        if (cancelled) return;
        if (err.status === 404 && attempt < 3) setTimeout(() => load(attempt + 1), 300);
        else setError(err.message);
      }
    };
    load();
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      window.removeEventListener('keydown', onKey);
    };
  }, [initial, onClose]);

  if (!initial) return null;
  const p = mergePacket(initial.ts ? initial : null, stored) ?? initial;
  const ts = p.ts ?? {};
  const spans = buildSpans(ts, p.recovered);
  const total = spans.length ? spans.at(-1).start + spans.at(-1).duration : 0;
  const scale = (v) => (total ? (v / total) * 100 : 0);

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <aside className="drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Packet trace">
        <header className="drawer-head">
          <div>
            <span className="eyebrow">TRACE · session {p.session}</span>
            <h2>
              {p.symbol} <span className={`type-badge type-${p.type}`}>{p.type}</span> <span className="mono seqno">#{p.seq}</span>
            </h2>
            <div className="badges">
              {p.recovered && <span className="badge badge-amber">recovered via retransmit</span>}
              {ts.ui && <span className="badge badge-pink">full trace to browser</span>}
              <span className="badge">{spans.length} spans</span>
            </div>
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" size={18} />
          </button>
        </header>

        <div className="drawer-body">
          <div className="trace-totals">
            <div>
              <span>exchange → MongoDB</span>
              <strong className="mono">{fmtUs(ts.db && ts.db - ts.exch)}</strong>
            </div>
            <div>
              <span>exchange → browser</span>
              <strong className="mono">{fmtUs(ts.ui && ts.ui - ts.exch)}</strong>
            </div>
            <div>
              <span>{p.type === 'trade' ? 'trade' : 'bid / ask'}</span>
              <strong className="mono">
                {p.type === 'trade'
                  ? `${p.side === 'S' ? 'SELL' : 'BUY'} ${p.qty} @ ${fmtPx(p.price)}`
                  : `${fmtPx(p.bidPx)} / ${fmtPx(p.askPx)}`}
              </strong>
            </div>
          </div>

          <h3>Waterfall</h3>
          <div className="waterfall">
            {spans.map((s) => (
              <div key={s.hop} className="wf-row">
                <span className="wf-label">{s.label}</span>
                <div className="wf-track">
                  <div
                    className="wf-bar"
                    style={{ left: `${scale(s.start)}%`, width: `max(3px, ${scale(s.duration)}%)`, background: s.color, boxShadow: `0 0 12px ${s.color}66` }}
                  />
                </div>
                <span className="wf-dur mono">{fmtUs(s.duration)}</span>
              </div>
            ))}
            <div className="wf-axis mono">
              <span>0</span>
              <span>{fmtUs(total / 2)}</span>
              <span>{fmtUs(total)}</span>
            </div>
          </div>

          <h3>Timestamps</h3>
          <table className="ts-table">
            <tbody>
              {STAGES.filter((k) => ts[k] != null).map((k, i, arr) => (
                <tr key={k}>
                  <td>{STAGE_LABELS[k]}</td>
                  <td className="mono">{fmtClockUs(ts[k])}</td>
                  <td className="mono delta">{i ? `+${fmtUs(ts[k] - ts[arr[i - 1]])}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h3>Wire frame · 56 bytes</h3>
          {error && <p className="error-text">{error}</p>}
          {!stored && !error ? <p className="muted">Loading frame from MongoDB…</p> : <HexDump hex={stored?.raw} />}
        </div>
      </aside>
    </div>
  );
}
