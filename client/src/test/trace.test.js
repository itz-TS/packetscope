import { buildSpans, mergePacket } from '../lib/trace';
import { FRAME_FIELDS, fieldAt } from '../lib/frameLayout';

const ts = { exch: 1000, send: 1010, rx: 2210, decode: 2220, seq: 2222, book: 2225, db: 14225, ws: 14260, ui: 15000 };

describe('buildSpans', () => {
  it('creates one span per hop, offset from the exchange timestamp', () => {
    const spans = buildSpans(ts, false);
    expect(spans.map((s) => s.hop)).toEqual(['exchange', 'network', 'decode', 'sequencer', 'book', 'db', 'publish', 'delivery']);
    expect(spans[1]).toMatchObject({ start: 10, duration: 1200 });
    expect(spans.at(-1)).toMatchObject({ start: 13260, duration: 740 });
  });

  it('stops where the timestamps stop', () => {
    const { ws, ui, ...partial } = ts;
    expect(buildSpans(partial, false).at(-1).hop).toBe('db');
  });

  it('relabels the first hop for retransmitted packets', () => {
    expect(buildSpans(ts, true)[0]).toMatchObject({ hop: 'retransmit', label: 'Retransmit' });
  });
});

describe('mergePacket', () => {
  it('keeps browser timestamps from the live copy if Mongo has not got them yet', () => {
    const live = { seq: 1, ts: { ...ts } };
    const { ws, ui, ...storedTs } = ts;
    const merged = mergePacket(live, { seq: 1, raw: 'ab', ts: storedTs });
    expect(merged.raw).toBe('ab');
    expect(merged.ts.ui).toBe(15000);
  });
});

describe('frame layout', () => {
  it('covers all 56 bytes exactly once', () => {
    const covered = FRAME_FIELDS.reduce((n, f) => n + f.size, 0);
    expect(covered).toBe(56);
    expect(fieldAt(16).name).toBe('seq');
    expect(fieldAt(55).name).toBe('body');
  });
});
