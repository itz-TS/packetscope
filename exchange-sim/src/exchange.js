import dgram from 'node:dgram';
import {
  FRAME_SIZE,
  MsgType,
  FLAG_RETRANSMIT,
  encode,
  stampSendTs,
  setFlags,
  nowMicros,
} from '../../shared/protocol.js';
import { Market } from './market.js';

export const DEFAULT_CONFIG = {
  rate: 200, // messages per second
  lossPct: 0, // % of frames "lost on the wire" (never sent, but retransmittable)
  latencyMs: 0, // simulated one-way link delay
  jitterMs: 0, // random extra delay; > 0 also causes reordering
  paused: false,
};

const RING_SIZE = 65536;
const BURST_MULTIPLIER = 8;

export class Exchange {
  constructor({ targetHost = '127.0.0.1', targetPort, recoveryPort, config = {} }) {
    this.target = { host: targetHost, port: targetPort };
    this.recoveryPort = recoveryPort;
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.session = (Date.now() / 1000) >>> 0;
    this.seq = 0;
    this.market = new Market();
    this.ring = new Array(RING_SIZE);
    this.burstUntil = 0;
    this.stats = { sent: 0, dropped: 0, retransmitted: 0, retransmitRequests: 0 };
    this.socket = dgram.createSocket('udp4');
  }

  async start() {
    this.socket.on('message', (buf) => this.handleControl(buf));
    await new Promise((resolve) => this.socket.bind(this.recoveryPort, '127.0.0.1', resolve));
    this.recoveryPort = this.socket.address().port;

    this.startedAt = performance.now();
    this.emitted = 0;
    this.timer = setInterval(() => this.tick(), 1);
    this.heartbeatTimer = setInterval(() => this.heartbeat(), 1000);
  }

  stop() {
    clearInterval(this.timer);
    clearInterval(this.heartbeatTimer);
    this.socket.close();
  }

  configure(patch) {
    const { burst, ...rest } = patch;
    if (burst) this.burstUntil = performance.now() + 5000;
    const rateChanged = rest.rate !== undefined && rest.rate !== this.config.rate;
    Object.assign(this.config, rest);
    if (rateChanged || rest.paused === false) this.resetPacing();
  }

  resetPacing() {
    this.startedAt = performance.now();
    this.emitted = 0;
  }

  currentRate() {
    return performance.now() < this.burstUntil ? this.config.rate * BURST_MULTIPLIER : this.config.rate;
  }

  tick() {
    if (this.config.paused) return;
    // pace against elapsed time instead of counting ticks, since setInterval(1) drifts
    const elapsed = (performance.now() - this.startedAt) / 1000;
    let due = Math.floor(elapsed * this.currentRate()) - this.emitted;
    if (due > 2000) {
      // event loop was blocked for a while; don't try to catch up with a giant burst
      this.resetPacing();
      due = 1;
    }
    for (let i = 0; i < due; i++) this.emit();
    this.emitted += Math.max(due, 0);
  }

  emit() {
    this.seq += 1;
    const ev = this.market.next();
    const frame = encode({ ...ev, session: this.session, seq: this.seq, exchTs: nowMicros() });
    this.ring[this.seq % RING_SIZE] = frame;

    if (Math.random() * 100 < this.config.lossPct) {
      this.stats.dropped += 1;
      return;
    }
    this.transmit(frame);
  }

  transmit(frame) {
    // sendTs is when the frame leaves the exchange; any simulated link delay
    // after this point shows up in the gateway's network latency
    stampSendTs(frame, nowMicros());
    const { latencyMs, jitterMs } = this.config;
    const delay = latencyMs + (jitterMs > 0 ? Math.random() * jitterMs : 0);
    const send = () => this.socket.send(frame, this.target.port, this.target.host);
    if (delay > 0) setTimeout(send, delay);
    else send();
    this.stats.sent += 1;
  }

  heartbeat() {
    // lets the gateway spot a gap at the tail of the stream when traffic is quiet
    const frame = encode({
      type: MsgType.HEARTBEAT,
      session: this.session,
      seq: 0,
      exchTs: nowMicros(),
      sendTs: nowMicros(),
      nextSeq: this.seq + 1,
    });
    this.socket.send(frame, this.target.port, this.target.host);
  }

  handleControl(buf) {
    let req;
    try {
      req = JSON.parse(buf.toString());
    } catch {
      return;
    }
    if (req.op !== 'retransmit' || req.session !== this.session) return;
    this.stats.retransmitRequests += 1;

    const from = Math.max(1, req.from, this.seq - RING_SIZE + 1);
    const to = Math.min(req.to, this.seq, from + 5000);
    for (let s = from; s <= to; s++) {
      const original = this.ring[s % RING_SIZE];
      if (!original) continue;
      const copy = Buffer.allocUnsafe(FRAME_SIZE);
      original.copy(copy);
      setFlags(copy, FLAG_RETRANSMIT);
      stampSendTs(copy, nowMicros());
      this.socket.send(copy, this.target.port, this.target.host);
      this.stats.retransmitted += 1;
    }
  }

  snapshot() {
    return {
      session: this.session,
      seq: this.seq,
      config: this.config,
      burst: performance.now() < this.burstUntil,
      ...this.stats,
    };
  }
}
