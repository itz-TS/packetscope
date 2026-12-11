// The visual pipeline: 9 nodes, and the hop (from the server's HOPS) that
// carries a packet *into* each node.
export const NODES = [
  { id: 'engine', label: 'Matching engine', sub: 'exchange-sim', zone: 'exchange', icon: 'cpu', hopIn: null },
  { id: 'exgw', label: 'Exchange GW', sub: 'UDP sender', zone: 'exchange', icon: 'send', hopIn: 'exchange' },
  { id: 'rx', label: 'NIC / RX', sub: 'udp socket', zone: 'gateway', icon: 'antenna', hopIn: 'network' },
  { id: 'decoder', label: 'Decoder', sub: '56B frame', zone: 'gateway', icon: 'binary', hopIn: 'decode' },
  { id: 'sequencer', label: 'Sequencer', sub: 'gaps + recovery', zone: 'gateway', icon: 'layers', hopIn: 'sequencer' },
  { id: 'book', label: 'Order book', sub: 'top of book', zone: 'gateway', icon: 'book', hopIn: 'book' },
  { id: 'mongo', label: 'MongoDB', sub: 'batched insert', zone: 'storage', icon: 'db', hopIn: 'db' },
  { id: 'ws', label: 'WebSocket', sub: 'socket.io', zone: 'delivery', icon: 'radio', hopIn: 'publish' },
  { id: 'browser', label: 'Browser', sub: 'React', zone: 'delivery', icon: 'monitor', hopIn: 'delivery' },
];

export const ZONES = [
  { id: 'exchange', label: 'EXCHANGE', color: '#8b5cf6' },
  { id: 'gateway', label: 'FEED GATEWAY', color: '#22d3ee' },
  { id: 'storage', label: 'STORAGE', color: '#34d399' },
  { id: 'delivery', label: 'DELIVERY', color: '#f472b6' },
];

export const HOP_ORDER = NODES.filter((n) => n.hopIn).map((n) => n.hopIn);

export const HOP_COLORS = {
  exchange: '#8b5cf6',
  retransmit: '#fbbf24',
  network: '#6366f1',
  decode: '#22d3ee',
  sequencer: '#06b6d4',
  book: '#14b8a6',
  db: '#34d399',
  publish: '#f472b6',
  delivery: '#fb7185',
};

// per-hop thresholds (µs) for colouring links: what's "normal" differs a lot by hop
export const HOP_THRESHOLDS = {
  exchange: [200, 2000],
  network: [1000, 10000],
  decode: [100, 1000],
  sequencer: [100, 20000],
  book: [100, 1000],
  db: [15000, 60000],
  publish: [5000, 50000],
  delivery: [10000, 100000],
};
