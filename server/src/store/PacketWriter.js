import { nowMicros } from '../../../shared/protocol.js';

/**
 * Batches packets into insertMany calls. A batch goes out when it reaches
 * `maxBatch` docs or `flushMs` after the first doc was queued, whichever
 * comes first. Only one insert is in flight at a time; while it runs, new
 * packets keep queueing, which is what the "db queue" gauge shows.
 *
 * After the ack, each packet gets ts.db and a follow-up updateMany stores it
 * along with lat.db / lat.ingest (one extra round trip per batch, not per packet).
 */
export class PacketWriter {
  constructor(collection, { flushMs = 20, maxBatch = 1000, maxQueue = 50000, onFlushed = () => {}, onError = console.error } = {}) {
    this.collection = collection;
    this.flushMs = flushMs;
    this.maxBatch = maxBatch;
    this.maxQueue = maxQueue;
    this.onFlushed = onFlushed;
    this.onError = onError;
    this.queue = [];
    this.inFlight = false;
    this.timer = null;
    this.stats = { written: 0, dropped: 0, batches: 0, errors: 0, lastBatchMs: 0 };
  }

  enqueue(entry) {
    if (this.queue.length >= this.maxQueue) {
      this.stats.dropped += 1;
      return;
    }
    this.queue.push(entry);
    if (this.queue.length >= this.maxBatch) this.flush();
    else if (!this.timer) this.timer = setTimeout(() => this.flush(), this.flushMs);
  }

  async flush() {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.inFlight || !this.queue.length) return;

    const batch = this.queue.splice(0, this.maxBatch);
    this.inFlight = true;
    const started = performance.now();
    try {
      await this.collection.insertMany(
        batch.map((e) => e.doc),
        { ordered: false }
      );
      const ackTs = nowMicros();
      for (const e of batch) e.doc.ts.db = ackTs;
      this.stats.written += batch.length;
      this.stats.batches += 1;
      this.stats.lastBatchMs = performance.now() - started;
      // hand off to the publisher before the follow-up write, so fan-out
      // latency doesn't include a second DB round trip
      this.onFlushed(batch, ackTs);

      // pipeline update so each doc's hop latencies are derived from its own timestamps
      await this.collection.updateMany({ _id: { $in: batch.map((e) => e.doc._id) } }, [
        {
          $set: {
            'ts.db': ackTs,
            'lat.db': { $subtract: [ackTs, '$ts.book'] },
            'lat.ingest': { $subtract: [ackTs, '$ts.exch'] },
          },
        },
      ]);
    } catch (err) {
      // duplicate keys (e.g. a seq re-sent after a gateway restart) are expected; anything else is reported
      this.stats.errors += 1;
      if (err.code !== 11000) this.onError(err);
    } finally {
      this.inFlight = false;
      if (this.queue.length) this.flush();
    }
  }

  get queued() {
    return this.queue.length;
  }

  async close() {
    clearTimeout(this.timer);
    while (this.queue.length || this.inFlight) {
      if (!this.inFlight) await this.flush();
      else await new Promise((r) => setTimeout(r, 5));
    }
  }
}
