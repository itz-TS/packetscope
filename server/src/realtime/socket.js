import { Server } from 'socket.io';
import { z } from 'zod';
import { HOPS } from '../feed/stages.js';
import { SYMBOLS } from '../../../shared/protocol.js';
import { Gap } from '../models/Gap.js';

const ackSchema = z
  .array(z.object({ session: z.number().int(), seq: z.number().int().positive(), ui: z.number().positive() }))
  .max(1000);

export function toWire(doc) {
  return {
    session: doc.session,
    seq: doc.seq,
    type: doc.type,
    symbol: doc.symbol,
    recovered: doc.recovered,
    bidPx: doc.bidPx,
    bidQty: doc.bidQty,
    askPx: doc.askPx,
    askQty: doc.askQty,
    price: doc.price,
    qty: doc.qty,
    side: doc.side,
    ts: doc.ts,
    lat: doc.lat,
    raw: doc.raw?.toString('hex'),
  };
}

export function attachRealtime(httpServer, { gateway, hub, clientOrigin }) {
  const io = new Server(httpServer, { cors: { origin: clientOrigin } });

  io.on('connection', (socket) => {
    socket.emit('hello', { hops: HOPS, symbols: SYMBOLS, snapshot: hub.latest });

    socket.on('ack', async (payload) => {
      const parsed = ackSchema.safeParse(payload);
      if (!parsed.success) return;
      try {
        await gateway.recordAcks(parsed.data);
      } catch (err) {
        console.error('[ws] failed to record acks:', err.message);
      }
    });
  });

  gateway.on('sampled', (docs) => io.emit('packets', docs.map(toWire)));
  gateway.on('reset', (info) => io.emit('session-reset', info));
  gateway.on('gap', (gap) => {
    io.emit('gap', gap);
    if (gap.status !== 'open' && gap.status !== 'recovering') {
      Gap.create({ ...gap, detectedAt: new Date(gap.detectedAt), resolvedAt: new Date(gap.resolvedAt) }).catch(() => {});
    }
  });
  hub.on('snapshot', (s) => io.volatile.emit('metrics', s));

  return io;
}
