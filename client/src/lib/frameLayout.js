// Mirrors shared/protocol.js so the hex view can label each byte.
export const FRAME_FIELDS = [
  { name: 'magic', offset: 0, size: 2, color: '#64748b' },
  { name: 'version', offset: 2, size: 1, color: '#64748b' },
  { name: 'msgType', offset: 3, size: 1, color: '#f472b6' },
  { name: 'flags', offset: 4, size: 1, color: '#fbbf24' },
  { name: 'reserved', offset: 5, size: 1, color: '#334155' },
  { name: 'symbolId', offset: 6, size: 2, color: '#22d3ee' },
  { name: 'session', offset: 8, size: 4, color: '#a78bfa' },
  { name: 'reserved', offset: 12, size: 4, color: '#334155' },
  { name: 'seq', offset: 16, size: 8, color: '#8b5cf6' },
  { name: 'exchTs', offset: 24, size: 8, color: '#34d399' },
  { name: 'sendTs', offset: 32, size: 8, color: '#10b981' },
  { name: 'body', offset: 40, size: 16, color: '#fb923c' },
];

export function fieldAt(byteIndex) {
  return FRAME_FIELDS.find((f) => byteIndex >= f.offset && byteIndex < f.offset + f.size);
}

export function hexToBytes(hex = '') {
  const out = [];
  for (let i = 0; i < hex.length; i += 2) out.push(hex.slice(i, i + 2));
  return out;
}
