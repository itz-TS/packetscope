import dgram from 'node:dgram';
import { EventEmitter } from 'node:events';
import mongoose from 'mongoose';
import {
  decode,
  DecodeError,
  nowMicros,
  encodeRetransmitRequest,
  MSG_TYPE_NAMES,
  SYMBOLS,
  MsgType,
} from '../../../shared/protocol.js';
import { Sequencer } from './sequencer.js';
import { OrderBook } from './OrderBook.js';
import { HOPS, computeLatencies } from './stages.js';
import { LatencyWindow } from '../metrics/LatencyWindow.js';
import { PacketWriter } from '../store/PacketWriter.js';

/**
 * Receives the UDP feed and walks every packet through the pipeline:
 *
 *   rx → decode → sequencer → order book → MongoDB → (sampled) WebSocket → browser
 *
 * Each stage stamps packet.ts.<stage>. Hop latencies go into rolling
 * windows that the metrics loop summarises.
 *
 * Events: 'sampled' (packets to push to browsers), 'gap', 'reset'
 */
export class Gateway extends EventEmitter {
  constructor({ feedPort, recoveryHost = '127.0.0.1', recoveryPort, collection, sampleRate = 40, dbFlushMs = 10, reorderWindowMs, recoveryTimeoutMs }) {
    super();
    this.feedPort = feedPort;
    this.recovery = { host: recoveryHost, port: recoveryPort };
    this.sampleRate = sampleRate; // packets/s pushed to browsers (head sampling)
    this.book = new OrderBook();
    this.windows = Object.fromEntries([...HOPS.map((h) => h.key), 'retransmit', 'ingest', 'e2e'].map((k) => [k, new LatencyWindow()]));
    this.counters = {
      rx: 0,
      decodeErrors: 0,
      released: 0,
      duplicates: 0,
      recovered: 0,
      gapsOpened: 0,
      gapsRecovered: 0,
      gapsReordered: 0,
      gapsLost: 0,
      lostMsgs: 0,
      sampled: 0,
      acked: 0,
    };
    this.sampleBudget = 0;
    this.lastSampleRefill = Date.now();
    this.awaitingAck = new Map(); // "session:seq" -> timestamps of packets sent to browsers

    this.socket = dgram.createSocket({ type: 'udp4', recvBufferSize: 8 * 1024 * 1024 });
    this.sequencer = new Sequencer({
      reorderWindowMs,
      recoveryTimeoutMs,
      requestRetransmit: (session, from, to) => this.requestRetransmit(session, from, to),
    });
    this.writer = new PacketWriter(collection, {
      flushMs: dbFlushMs,
      onFlushed: (batch, ackTs) => this.afterPersist(batch, ackTs),
    });

    this.sequencer.on('packet', (msg) => this.onReleased(msg));
    this.sequencer.on('duplicate', () => (this.counters.duplicates += 1));
    this.sequencer.on('gap', (gap) => this.onGap(gap));
    this.sequencer.on('reset', (info) => this.emit('reset', info));
  }

  async start() {
    this.socket.on('message', (buf) => this.onDatagram(buf));
    await new Promise((resolve, reject) => {
      this.socket.once('error', reject);
      this.socket.bind(this.feedPort, '127.0.0.1', resolve);
    });
    this.feedPort = this.socket.address().port;
  }

  setRecoveryPort(port) {
    this.recovery.port = port;
  }

  onDatagram(buf) {
    const rx = nowMicros();
    this.counters.rx += 1;
    let msg;
    try {
      msg = decode(buf);
    } catch (err) {
      if (err instanceof DecodeError) {
        this.counters.decodeErrors += 1;
        return;
      }
      throw err;
    }
    if (msg.type !== MsgType.HEARTBEAT) {
      msg.raw = Buffer.from(buf); // keep a copy, the frame is stored as-is
      msg.ts = { exch: msg.exchTs, send: msg.sendTs, rx, decode: nowMicros() };
    }
    this.sequencer.handle(msg);
  }

  onReleased(msg) {
    this.book.apply(msg);
    msg.ts.book = nowMicros();
    this.counters.released += 1;
    if (msg.recovered) this.counters.recovered += 1;

    const doc = {
      _id: new mongoose.Types.ObjectId(),
      session: msg.session,
      seq: msg.seq,
      type: MSG_TYPE_NAMES[msg.type],
      symbol: SYMBOLS[msg.symbolId] ?? `#${msg.symbolId}`,
      recovered: msg.recovered,
      ts: msg.ts,
      lat: computeLatencies(msg.ts, { recovered: msg.recovered }),
      sampled: false,
      raw: msg.raw,
      createdAt: new Date(),
    };
    if (msg.type === MsgType.QUOTE) Object.assign(doc, { bidPx: msg.bidPx, bidQty: msg.bidQty, askPx: msg.askPx, askQty: msg.askQty });
    else Object.assign(doc, { price: msg.price, qty: msg.qty, side: msg.side });

    this.writer.enqueue({ doc });
  }

  afterPersist(batch, ackTs) {
    const now = Date.now();
    const sampled = [];
    this.refillSampleBudget(now);

    for (const { doc } of batch) {
      doc.lat = computeLatencies(doc.ts, { recovered: doc.recovered });
      for (const [hop, v] of Object.entries(doc.lat)) this.windows[hop]?.push(v, now);

      // head sampling within a per-second budget, plus always keep the
      // interesting ones (recovered, or slow) - a poor man's tail sampling
      const slow = doc.lat.ingest > (this.ingestP99 ?? Infinity);
      if (doc.recovered || slow || this.sampleBudget >= 1) {
        if (!doc.recovered && !slow) this.sampleBudget -= 1;
        sampled.push(doc);
      }
    }

    if (sampled.length) {
      const wsTs = nowMicros();
      for (const doc of sampled) {
        doc.ts.ws = wsTs;
        doc.lat.publish = wsTs - ackTs;
        doc.sampled = true;
      }
      this.counters.sampled += sampled.length;
      for (const doc of sampled) {
        this.windows.publish.push(doc.lat.publish, now);
        this.awaitingAck.set(`${doc.session}:${doc.seq}`, { exch: doc.ts.exch, db: doc.ts.db, ws: wsTs });
      }
      this.emit('sampled', sampled);
    }
  }

  refillSampleBudget(now) {
    const elapsed = (now - this.lastSampleRefill) / 1000;
    this.sampleBudget = Math.min(this.sampleRate, this.sampleBudget + elapsed * this.sampleRate);
    this.lastSampleRefill = now;
  }

  // Browser reports when it received a sampled packet; that closes the trace.
  // Only `ui` comes from the client - the other timestamps are our own copy.
  async recordAcks(acks) {
    const now = Date.now();
    const ops = [];
    for (const { session, seq, ui } of acks) {
      const key = `${session}:${seq}`;
      const ts = this.awaitingAck.get(key);
      if (!ts) continue;
      this.awaitingAck.delete(key);
      const delivery = ui - ts.ws;
      if (delivery < 0 || delivery > 60e6) continue; // browser clock is off; don't record nonsense
      const e2e = ui - ts.exch;
      this.windows.delivery.push(delivery, now);
      this.windows.e2e.push(e2e, now);
      ops.push({
        updateOne: {
          filter: { session, seq },
          update: { $set: { sampled: true, 'ts.ws': ts.ws, 'ts.ui': ui, 'lat.publish': ts.ws - ts.db, 'lat.delivery': delivery, 'lat.e2e': e2e } },
        },
      });
    }
    this.counters.acked += ops.length;
    if (ops.length) await this.writer.collection.bulkWrite(ops, { ordered: false });
    return ops.length;
  }

  pruneAwaitingAck() {
    const cutoff = nowMicros() - 30e6;
    for (const [key, ts] of this.awaitingAck) {
      if (ts.ws >= cutoff) break; // Map keeps insertion order, oldest first
      this.awaitingAck.delete(key);
    }
  }

  onGap(gap) {
    if (gap.status === 'open') this.counters.gapsOpened += 1;
    else if (gap.status === 'recovered') this.counters.gapsRecovered += 1;
    else if (gap.status === 'reordered') this.counters.gapsReordered += 1;
    else if (gap.status === 'lost' || gap.status === 'partial') {
      this.counters.gapsLost += 1;
      this.counters.lostMsgs += gap.lost;
    }
    this.emit('gap', gap);
  }

  requestRetransmit(session, from, to) {
    if (!this.recovery.port) return;
    this.socket.send(encodeRetransmitRequest(session, from, to), this.recovery.port, this.recovery.host);
  }

  hopSummary(windowMs = 5000) {
    const now = Date.now();
    const out = {};
    for (const [k, w] of Object.entries(this.windows)) out[k] = w.summary(windowMs, now);
    this.ingestP99 = out.ingest.p99 ?? undefined;
    return out;
  }

  async close() {
    this.sequencer.close();
    await new Promise((r) => this.socket.close(r));
    await this.writer.close();
  }
}
