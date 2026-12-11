import dgram from 'node:dgram';
import { Packet } from '../src/models/Packet.js';
import { Gateway } from '../src/feed/Gateway.js';
import { encode, decode, MsgType, FLAG_RETRANSMIT, nowMicros, setFlags, stampSendTs } from '../../shared/protocol.js';
import { setupDB, clearDB, teardownDB, waitFor } from './helpers.js';

// A fake exchange: sends frames to the gateway over real UDP and answers
// retransmission requests from its own buffer.
async function fakeExchange(gateway) {
  const sock = dgram.createSocket('udp4');
  await new Promise((r) => sock.bind(0, '127.0.0.1', r));
  const sent = new Map();
  const requests = [];
  sock.on('message', (buf) => {
    const req = JSON.parse(buf.toString());
    requests.push(req);
    for (let s = req.from; s <= req.to; s++) {
      const frame = Buffer.from(sent.get(s));
      setFlags(frame, FLAG_RETRANSMIT);
      stampSendTs(frame, nowMicros()); // like the real exchange: sendTs = time of the resend
      sock.send(frame, gateway.feedPort, '127.0.0.1');
    }
  });
  gateway.setRecoveryPort(sock.address().port);

  const frame = (seq) =>
    encode({ type: MsgType.TRADE, session: 7, seq, symbolId: seq % 8, price: 100000 + seq, qty: seq, side: 'B', exchTs: nowMicros(), sendTs: nowMicros() });

  return {
    requests,
    send(seq, { drop = false } = {}) {
      const f = frame(seq);
      sent.set(seq, f);
      if (!drop) sock.send(f, gateway.feedPort, '127.0.0.1');
    },
    close: () => sock.close(),
  };
}

let gateway;
let exchange;

beforeAll(setupDB);
afterAll(teardownDB);

beforeEach(async () => {
  await Packet.init();
  gateway = new Gateway({ feedPort: 0, collection: Packet.collection, reorderWindowMs: 10, recoveryTimeoutMs: 300, sampleRate: 1000 });
  await gateway.start();
  exchange = await fakeExchange(gateway);
});

afterEach(async () => {
  exchange.close();
  await gateway.close();
  await clearDB();
});

it('persists every packet with timestamps for each stage', async () => {
  for (let s = 1; s <= 20; s++) exchange.send(s);
  await waitFor(async () => (await Packet.countDocuments({ 'ts.db': { $exists: true } })) === 20);

  const p = await Packet.findOne({ seq: 5 }).lean();
  expect(p).toMatchObject({ session: 7, type: 'trade', symbol: 'SBIN', price: 100005, qty: 5, side: 'B', recovered: false });
  const { exch, send, rx, decode: dec, seq, book, db } = p.ts;
  expect(exch <= send && send <= rx && rx <= dec && dec <= seq && seq <= book && book <= db).toBe(true);
  expect(p.lat.ingest).toBe(db - exch);
  expect(decode(p.raw.buffer).seq).toBe(5);
});

it('recovers a dropped packet via retransmission and stores it flagged', async () => {
  exchange.send(1);
  exchange.send(2, { drop: true });
  exchange.send(3);

  await waitFor(async () => (await Packet.countDocuments()) === 3);
  expect(exchange.requests).toEqual([{ op: 'retransmit', session: 7, from: 2, to: 2 }]);

  const recovered = await Packet.findOne({ seq: 2 }).lean();
  expect(recovered.recovered).toBe(true);
  expect(recovered.lat.retransmit).toBeGreaterThan(0);
  expect(gateway.counters).toMatchObject({ gapsOpened: 1, gapsRecovered: 1, recovered: 1 });
});

it('pushes sampled packets and closes the trace when the browser acks', async () => {
  const sampled = [];
  gateway.on('sampled', (docs) => sampled.push(...docs));
  exchange.send(1);
  await waitFor(() => sampled.length === 1);

  const [doc] = sampled;
  expect(doc.ts.ws).toBeGreaterThanOrEqual(doc.ts.db);
  const ui = doc.ts.ws + 1500;
  expect(await gateway.recordAcks([{ session: 7, seq: 1, ui }])).toBe(1);

  const stored = await waitFor(async () => {
    const p = await Packet.findOne({ seq: 1 }).lean();
    return p?.ts.ui ? p : null;
  });
  expect(stored.lat.delivery).toBe(1500);
  expect(stored.lat.e2e).toBe(ui - stored.ts.exch);
  // a second ack for the same packet, or one for a packet we never sent, is ignored
  expect(await gateway.recordAcks([{ session: 7, seq: 1, ui }, { session: 7, seq: 999, ui }])).toBe(0);
});

it('counts garbage datagrams as decode errors without crashing', async () => {
  const sock = dgram.createSocket('udp4');
  sock.send(Buffer.from('hello'), gateway.feedPort, '127.0.0.1');
  await waitFor(() => gateway.counters.decodeErrors === 1);
  sock.close();
  exchange.send(1);
  await waitFor(async () => (await Packet.countDocuments()) === 1);
});
