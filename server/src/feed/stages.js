// The hops a packet goes through, in order. Each hop's latency is the
// difference between two timestamps recorded on the packet.
export const HOPS = [
  { key: 'exchange', label: 'Exchange', from: 'exch', to: 'send', desc: 'matching engine → exchange gateway' },
  { key: 'network', label: 'Network', from: 'send', to: 'rx', desc: 'UDP link (simulated delay/jitter/loss)' },
  { key: 'decode', label: 'Decoder', from: 'rx', to: 'decode', desc: 'binary frame → message' },
  { key: 'sequencer', label: 'Sequencer', from: 'decode', to: 'seq', desc: 'ordering, gap detection, recovery' },
  { key: 'book', label: 'Order book', from: 'seq', to: 'book', desc: 'apply to top-of-book state' },
  { key: 'db', label: 'MongoDB', from: 'book', to: 'db', desc: 'batched insert, waits for ack' },
  { key: 'publish', label: 'WebSocket', from: 'db', to: 'ws', desc: 'sampled + pushed to browsers' },
  { key: 'delivery', label: 'Browser', from: 'ws', to: 'ui', desc: 'socket → React, acked back' },
];

// For a retransmitted packet, exch → send covers the time it took us to notice
// the gap and get it re-sent, so it is reported as `retransmit` instead.
export function computeLatencies(ts, { recovered = false } = {}) {
  const lat = {};
  for (const h of HOPS) {
    if (ts[h.from] != null && ts[h.to] != null) lat[h.key] = ts[h.to] - ts[h.from];
  }
  if (recovered && lat.exchange != null) {
    lat.retransmit = lat.exchange;
    delete lat.exchange;
  }
  if (ts.db != null) lat.ingest = ts.db - ts.exch;
  if (ts.ui != null) lat.e2e = ts.ui - ts.exch;
  return lat;
}
