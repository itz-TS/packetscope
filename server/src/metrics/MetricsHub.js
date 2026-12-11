import { EventEmitter } from 'node:events';
import { MetricSnapshot } from '../models/MetricSnapshot.js';
import { dbState } from '../config/db.js';

/**
 * Every `intervalMs`, turns the gateway's counters and latency windows into
 * one snapshot for the dashboard. Every second, a compact copy is persisted
 * for the history view.
 */
export class MetricsHub extends EventEmitter {
  constructor({ gateway, exchange, intervalMs = 500, persist = true }) {
    super();
    this.gateway = gateway;
    this.exchange = exchange;
    this.intervalMs = intervalMs;
    this.persist = persist;
    this.prev = null;
    this.latest = null;
    this.ticks = 0;
  }

  start() {
    this.timer = setInterval(() => this.tick(), this.intervalMs);
  }

  stop() {
    clearInterval(this.timer);
  }

  tick() {
    const g = this.gateway;
    const now = Date.now();
    const c = { ...g.counters, dbWritten: g.writer.stats.written, dbDropped: g.writer.stats.dropped };

    const rates = {};
    if (this.prev) {
      const secs = (now - this.prev.t) / 1000;
      for (const k of ['rx', 'released', 'dbWritten', 'sampled', 'recovered']) rates[k] = Math.round((c[k] - this.prev.c[k]) / secs);
    }
    this.prev = { t: now, c };

    const hops = g.hopSummary(5000);
    const snapshot = {
      t: now,
      rates,
      hops,
      counters: c,
      gauges: {
        pending: g.sequencer.pendingCount,
        openGaps: g.sequencer.openGaps,
        dbQueue: g.writer.queued,
        dbBatchMs: Math.round(g.writer.stats.lastBatchMs * 10) / 10,
        awaitingAck: g.awaitingAck.size,
      },
      exchange: this.exchange?.info() ?? null,
      db: dbState(),
      market: g.book.snapshot(),
    };
    this.latest = snapshot;
    this.emit('snapshot', snapshot);
    g.pruneAwaitingAck();

    this.ticks += 1;
    if (this.persist && this.ticks % Math.max(1, Math.round(1000 / this.intervalMs)) === 0) {
      const compactHops = Object.fromEntries(Object.entries(hops).map(([k, v]) => [k, { p50: v.p50, p99: v.p99 }]));
      MetricSnapshot.create({
        t: new Date(now),
        rxRate: rates.rx,
        dbRate: rates.dbWritten,
        hops: compactHops,
        gapsOpen: snapshot.gauges.openGaps,
        pending: snapshot.gauges.pending,
        dbQueue: snapshot.gauges.dbQueue,
      }).catch(() => {}); // history is best-effort, never break the live loop over it
    }
  }
}
