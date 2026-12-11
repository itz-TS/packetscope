import request from 'supertest';
import mongoose from 'mongoose';
import { createApp } from '../src/app.js';
import { Packet } from '../src/models/Packet.js';
import { Gap } from '../src/models/Gap.js';
import { clearAnalyticsCache } from '../src/controllers/analyticsController.js';
import { setupDB, clearDB, teardownDB } from './helpers.js';

const app = createApp({ logging: false });

beforeAll(setupDB);
afterEach(async () => {
  clearAnalyticsCache();
  await clearDB();
});
afterAll(teardownDB);

function makePacket(seq, overrides = {}) {
  const exch = 1797000000000000 + seq * 1000;
  const ts = { exch, send: exch + 10, rx: exch + 200, decode: exch + 205, seq: exch + 206, book: exch + 210, db: exch + 2000 + seq };
  return {
    _id: new mongoose.Types.ObjectId(),
    session: 1,
    seq,
    type: seq % 3 === 0 ? 'trade' : 'quote',
    symbol: seq % 2 ? 'TCS' : 'INFY',
    recovered: seq === 7,
    ts,
    lat: { network: 190, ingest: ts.db - ts.exch },
    raw: Buffer.alloc(56, seq),
    createdAt: new Date(),
    ...overrides,
  };
}

async function seed(n = 12) {
  await Packet.collection.insertMany(Array.from({ length: n }, (_, i) => makePacket(i + 1)));
}

describe('GET /api/packets', () => {
  it('lists newest first without raw bytes', async () => {
    await seed();
    const res = await request(app).get('/api/packets?limit=5');
    expect(res.status).toBe(200);
    expect(res.body.total).toBe(12);
    expect(res.body.packets).toHaveLength(5);
    expect(res.body.packets[0].raw).toBeUndefined();
  });

  it('filters by symbol, type, recovered and seq range', async () => {
    await seed();
    const tcs = await request(app).get('/api/packets?symbol=TCS&type=trade');
    expect(tcs.body.packets.every((p) => p.symbol === 'TCS' && p.type === 'trade')).toBe(true);

    const rec = await request(app).get('/api/packets?recovered=true');
    expect(rec.body.packets.map((p) => p.seq)).toEqual([7]);

    const range = await request(app).get('/api/packets?seqFrom=3&seqTo=5&sort=slowest');
    expect(range.body.packets.map((p) => p.seq)).toEqual([5, 4, 3]);
  });

  it('filters by minimum ingest latency', async () => {
    await seed();
    const res = await request(app).get('/api/packets?minLatencyUs=2010');
    expect(res.body.packets.map((p) => p.seq).sort((a, b) => a - b)).toEqual([10, 11, 12]);
  });

  it('validates the query', async () => {
    const res = await request(app).get('/api/packets?symbol=NOPE&limit=1000&seqFrom=9&seqTo=1');
    expect(res.status).toBe(400);
    const fields = res.body.error.details.map((d) => d.field);
    expect(fields).toEqual(expect.arrayContaining(['symbol', 'limit']));
  });
});

describe('GET /api/packets/:session/:seq', () => {
  it('returns the packet with hex bytes and waterfall spans', async () => {
    await seed(3);
    const res = await request(app).get('/api/packets/1/2');
    expect(res.status).toBe(200);
    expect(res.body.packet.raw).toBe('02'.repeat(56));
    expect(res.body.spans.map((s) => s.hop)).toEqual(['exchange', 'network', 'decode', 'sequencer', 'book', 'db']);
    expect(res.body.spans[1]).toMatchObject({ start: 10, duration: 190 });
  });

  it('labels the first span as retransmit for recovered packets', async () => {
    await seed(8);
    const res = await request(app).get('/api/packets/1/7');
    expect(res.body.spans[0]).toMatchObject({ hop: 'retransmit', label: 'Retransmit' });
  });

  it('404s for an unknown packet and 400s for a bad seq', async () => {
    expect((await request(app).get('/api/packets/1/999')).status).toBe(404);
    expect((await request(app).get('/api/packets/1/abc')).status).toBe(400);
  });
});

describe('analytics', () => {
  it('builds a latency histogram and per-symbol breakdown', async () => {
    await seed();
    const res = await request(app).get('/api/analytics/latency?minutes=5');
    expect(res.status).toBe(200);
    const total = res.body.histogram.reduce((s, b) => s + b.count, 0);
    expect(total).toBe(12);
    expect(res.body.histogram.find((b) => b.from === 1000).count).toBe(12); // all ~2ms
    expect(res.body.bySymbol.map((s) => s.symbol).sort()).toEqual(['INFY', 'TCS']);
    expect(res.body.hopAverages.network).toBe(190);

    // second call within 5s is served from cache
    const again = await request(app).get('/api/analytics/latency?minutes=5');
    expect(again.body.cached).toBe(true);
  });

  it('lists sessions', async () => {
    await seed(4);
    const res = await request(app).get('/api/sessions');
    expect(res.body.sessions[0]).toMatchObject({ session: 1, packets: 4, firstSeq: 1, lastSeq: 4 });
  });

  it('lists gaps newest first, filterable by status', async () => {
    await Gap.create([
      { session: 1, from: 5, to: 5, size: 1, status: 'recovered', detectedAt: new Date(Date.now() - 1000) },
      { session: 1, from: 9, to: 10, size: 2, status: 'lost', lost: 2, detectedAt: new Date() },
    ]);
    const all = await request(app).get('/api/gaps');
    expect(all.body.gaps.map((g) => g.from)).toEqual([9, 5]);
    const lost = await request(app).get('/api/gaps?status=lost');
    expect(lost.body.gaps).toHaveLength(1);
  });
});

describe('exchange control', () => {
  const fakeExchange = {
    status: 'running',
    config: { rate: 200 },
    configure(patch) {
      this.last = patch;
      Object.assign(this.config, patch);
    },
    info() {
      return { status: this.status, config: this.config };
    },
  };
  const withExchange = createApp({ exchange: fakeExchange, logging: false });

  it('updates config with validated values', async () => {
    const res = await request(withExchange).patch('/api/exchange').send({ rate: 1000, lossPct: 1.5 });
    expect(res.status).toBe(200);
    expect(res.body.config).toMatchObject({ rate: 1000, lossPct: 1.5 });
  });

  it('rejects out-of-range or unknown fields', async () => {
    expect((await request(withExchange).patch('/api/exchange').send({ rate: 0 })).status).toBe(400);
    expect((await request(withExchange).patch('/api/exchange').send({ lossPct: 80 })).status).toBe(400);
    expect((await request(withExchange).patch('/api/exchange').send({ hack: true })).status).toBe(400);
    expect((await request(withExchange).patch('/api/exchange').send({})).status).toBe(400);
  });

  it('triggers a burst', async () => {
    const res = await request(withExchange).post('/api/exchange/burst');
    expect(res.status).toBe(200);
    expect(fakeExchange.last).toEqual({ burst: true });
  });

  it('returns 503 when the exchange runs externally', async () => {
    const res = await request(app).get('/api/exchange');
    expect(res.status).toBe(503);
  });
});

describe('misc', () => {
  it('health reports the db state', async () => {
    const res = await request(app).get('/api/health');
    expect(res.body).toMatchObject({ status: 'ok', db: 'connected' });
  });

  it('JSON 404 for unknown routes and 400 for bad JSON', async () => {
    expect((await request(app).get('/api/nope')).status).toBe(404);
    const bad = await request(app).patch('/api/exchange').set('Content-Type', 'application/json').send('{"rate":');
    expect(bad.status).toBe(400);
  });
});
