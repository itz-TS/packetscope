import { LatencyWindow, percentile } from '../src/metrics/LatencyWindow.js';
import { computeLatencies } from '../src/feed/stages.js';

describe('percentile', () => {
  it('uses nearest rank', () => {
    const xs = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(xs, 50)).toBe(50);
    expect(percentile(xs, 99)).toBe(99);
    expect(percentile(xs, 100)).toBe(100);
    expect(percentile([7], 99)).toBe(7);
    expect(percentile([], 50)).toBeNull();
  });
});

describe('LatencyWindow', () => {
  it('only summarises samples inside the time window', () => {
    const w = new LatencyWindow(100);
    const now = 1_000_000;
    w.push(9999, now - 10_000); // too old
    for (let i = 1; i <= 10; i++) w.push(i, now - 100);
    expect(w.summary(5000, now)).toMatchObject({ count: 10, p50: 5, max: 10 });
  });

  it('overwrites the oldest samples when full', () => {
    const w = new LatencyWindow(3);
    [1, 2, 3, 4].forEach((v) => w.push(v, 0));
    expect(w.summary(10, 0)).toMatchObject({ count: 3, max: 4, p50: 3 });
  });

  it('returns nulls when empty', () => {
    expect(new LatencyWindow().summary()).toEqual({ count: 0, p50: null, p90: null, p99: null, max: null });
  });
});

describe('computeLatencies', () => {
  const ts = { exch: 100, send: 110, rx: 400, decode: 405, seq: 406, book: 410, db: 2410 };

  it('derives each hop plus ingest', () => {
    expect(computeLatencies(ts)).toEqual({ exchange: 10, network: 290, decode: 5, sequencer: 1, book: 4, db: 2000, ingest: 2310 });
  });

  it('reports the exchange hop as retransmit for recovered packets', () => {
    const lat = computeLatencies(ts, { recovered: true });
    expect(lat.retransmit).toBe(10);
    expect(lat.exchange).toBeUndefined();
  });
});
