import { EventEmitter } from 'node:events';
import { MsgType, FLAG_RETRANSMIT, nowMicros } from '../../../shared/protocol.js';

/**
 * Puts the feed back in sequence order.
 *
 * - in-order packets are released straight away
 * - packets ahead of a hole wait in `pending`
 * - a hole that isn't filled within `reorderWindowMs` triggers a
 *   retransmission request; if that doesn't fill it within
 *   `recoveryTimeoutMs`, the missing seqs are declared lost and skipped
 *
 * Emits: 'packet' (released, in order), 'gap' (on open and on resolve),
 *        'duplicate', 'reset'
 */
export class Sequencer extends EventEmitter {
  constructor({ reorderWindowMs = 20, recoveryTimeoutMs = 1000, maxPending = 50000, requestRetransmit = () => {} } = {}) {
    super();
    this.reorderWindowMs = reorderWindowMs;
    this.recoveryTimeoutMs = recoveryTimeoutMs;
    this.maxPending = maxPending;
    this.requestRetransmit = requestRetransmit;
    this.reset(null);
  }

  reset(session) {
    for (const gap of this.gaps?.values() ?? []) clearTimeout(gap.timer);
    this.session = session;
    this.expected = null; // next seq we can release
    this.highest = 0; // highest seq seen
    this.pending = new Map();
    this.gaps = new Map(); // keyed by gap.from
  }

  handle(msg) {
    if (msg.session !== this.session) {
      const previous = this.session;
      this.reset(msg.session);
      if (previous !== null) this.emit('reset', { previous, session: msg.session });
    }

    if (msg.type === MsgType.HEARTBEAT) {
      if (this.expected !== null && msg.nextSeq - 1 > this.highest) this.openGap(this.highest + 1, msg.nextSeq - 1);
      return;
    }

    msg.recovered = (msg.flags & FLAG_RETRANSMIT) !== 0;

    if (this.expected === null) {
      // first packet of the session (or we joined late): start from here
      this.expected = msg.seq;
      this.highest = msg.seq - 1;
    }

    if (msg.seq < this.expected || this.pending.has(msg.seq)) {
      this.emit('duplicate', msg);
      return;
    }

    if (msg.seq > this.highest + 1) this.openGap(this.highest + 1, msg.seq - 1);
    if (msg.seq > this.highest) this.highest = msg.seq;

    if (msg.seq === this.expected) {
      this.release(msg);
      this.drain();
    } else {
      this.pending.set(msg.seq, msg);
      if (this.pending.size > this.maxPending) this.giveUpOldestGap();
    }
  }

  release(msg) {
    msg.ts.seq = nowMicros();
    this.expected = msg.seq + 1;
    this.emit('packet', msg);
  }

  drain() {
    while (this.pending.has(this.expected)) {
      const next = this.pending.get(this.expected);
      this.pending.delete(this.expected);
      this.release(next);
    }
    this.resolveClosedGaps();
  }

  openGap(from, to) {
    if (to < from || this.gaps.has(from)) return;
    const gap = {
      session: this.session,
      from,
      to,
      size: to - from + 1,
      status: 'open',
      detectedAt: Date.now(),
      requested: false,
    };
    gap.timer = setTimeout(() => this.requestRecovery(gap), this.reorderWindowMs);
    this.gaps.set(from, gap);
    this.emit('gap', publicGap(gap));
  }

  requestRecovery(gap) {
    if (!this.gaps.has(gap.from)) return;
    gap.requested = true;
    gap.status = 'recovering';
    this.requestRetransmit(this.session, gap.from, gap.to);
    this.emit('gap', publicGap(gap));
    gap.timer = setTimeout(() => this.declareLost(gap), this.recoveryTimeoutMs);
  }

  declareLost(gap) {
    if (!this.gaps.has(gap.from)) return;
    // settle any older gap first, otherwise its missing seqs would be counted here
    for (const older of [...this.gaps.values()].filter((g) => g.from < gap.from).sort((a, b) => a.from - b.from)) {
      clearTimeout(older.timer);
      this.declareLost(older);
    }
    // skip over whatever is still missing up to the end of this gap
    let lost = 0;
    while (this.expected <= gap.to) {
      const msg = this.pending.get(this.expected);
      if (msg) {
        this.pending.delete(this.expected);
        this.release(msg);
      } else {
        lost += 1;
        this.expected += 1;
      }
    }
    gap.lost = lost;
    this.drain();
  }

  giveUpOldestGap() {
    const oldest = [...this.gaps.values()].sort((a, b) => a.from - b.from)[0];
    if (oldest) {
      clearTimeout(oldest.timer);
      this.declareLost(oldest);
    }
  }

  resolveClosedGaps() {
    for (const gap of this.gaps.values()) {
      if (this.expected <= gap.to) continue;
      clearTimeout(gap.timer);
      this.gaps.delete(gap.from);
      gap.resolvedAt = Date.now();
      gap.status = gap.lost ? (gap.lost === gap.size ? 'lost' : 'partial') : gap.requested ? 'recovered' : 'reordered';
      this.emit('gap', publicGap(gap));
    }
  }

  get pendingCount() {
    return this.pending.size;
  }

  get openGaps() {
    return this.gaps.size;
  }

  close() {
    this.reset(null);
  }
}

function publicGap({ timer, requested, ...rest }) {
  return { ...rest, durationMs: rest.resolvedAt ? rest.resolvedAt - rest.detectedAt : undefined, lost: rest.lost || 0 };
}
