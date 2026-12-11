import { HOP_COLORS } from './pipeline';

// Same hop definitions as server/src/feed/stages.js
export const HOP_DEFS = [
  { key: 'exchange', label: 'Exchange', from: 'exch', to: 'send' },
  { key: 'network', label: 'Network', from: 'send', to: 'rx' },
  { key: 'decode', label: 'Decoder', from: 'rx', to: 'decode' },
  { key: 'sequencer', label: 'Sequencer', from: 'decode', to: 'seq' },
  { key: 'book', label: 'Order book', from: 'seq', to: 'book' },
  { key: 'db', label: 'MongoDB', from: 'book', to: 'db' },
  { key: 'publish', label: 'WebSocket', from: 'db', to: 'ws' },
  { key: 'delivery', label: 'Browser', from: 'ws', to: 'ui' },
];

export const STAGE_LABELS = {
  exch: 'Exchange timestamp',
  send: 'Left exchange',
  rx: 'Received (socket)',
  decode: 'Decoded',
  seq: 'Released in order',
  book: 'Order book updated',
  db: 'MongoDB ack',
  ws: 'Pushed on WebSocket',
  ui: 'Arrived in browser',
};

export function buildSpans(ts, recovered) {
  return HOP_DEFS.filter((h) => ts?.[h.from] != null && ts?.[h.to] != null).map((h) => {
    const isRetx = h.key === 'exchange' && recovered;
    return {
      hop: isRetx ? 'retransmit' : h.key,
      label: isRetx ? 'Retransmit' : h.label,
      start: ts[h.from] - ts.exch,
      duration: ts[h.to] - ts[h.from],
      color: HOP_COLORS[isRetx ? 'retransmit' : h.key],
    };
  });
}

// Prefer the stored packet, but keep browser-side timestamps from the live copy
// in case the ack hasn't reached Mongo yet.
export function mergePacket(live, stored) {
  if (!stored) return live;
  if (!live) return stored;
  return { ...stored, ts: { ...live.ts, ...stored.ts, ui: stored.ts?.ui ?? live.ts?.ui, ws: stored.ts?.ws ?? live.ts?.ws } };
}
