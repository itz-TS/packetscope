import { jest } from '@jest/globals';
import { Sequencer } from '../src/feed/sequencer.js';
import { MsgType, FLAG_RETRANSMIT } from '../../shared/protocol.js';

const pkt = (seq, extra = {}) => ({ type: MsgType.QUOTE, session: 1, seq, flags: 0, ts: {}, ...extra });

function setup(opts = {}) {
  const requests = [];
  const seq = new Sequencer({
    reorderWindowMs: 20,
    recoveryTimeoutMs: 100,
    requestRetransmit: (session, from, to) => requests.push({ session, from, to }),
    ...opts,
  });
  const released = [];
  const gaps = [];
  seq.on('packet', (m) => released.push(m.seq));
  seq.on('gap', (g) => gaps.push(g));
  return { seq, released, gaps, requests };
}

describe('Sequencer', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('releases in-order packets immediately', () => {
    const { seq, released, gaps } = setup();
    [1, 2, 3].forEach((n) => seq.handle(pkt(n)));
    expect(released).toEqual([1, 2, 3]);
    expect(gaps).toHaveLength(0);
  });

  it('starts from the first seq it sees (late join is not a gap)', () => {
    const { seq, released, gaps } = setup();
    seq.handle(pkt(500));
    seq.handle(pkt(501));
    expect(released).toEqual([500, 501]);
    expect(gaps).toHaveLength(0);
  });

  it('holds packets behind a hole and releases them in order once it fills (reorder)', () => {
    const { seq, released, gaps, requests } = setup();
    seq.handle(pkt(1));
    seq.handle(pkt(3));
    seq.handle(pkt(4));
    expect(released).toEqual([1]);
    expect(seq.pendingCount).toBe(2);

    seq.handle(pkt(2)); // arrives late, inside the reorder window
    expect(released).toEqual([1, 2, 3, 4]);
    expect(gaps.map((g) => g.status)).toEqual(['open', 'reordered']);
    jest.advanceTimersByTime(500);
    expect(requests).toHaveLength(0);
  });

  it('requests retransmission after the reorder window and marks the gap recovered', () => {
    const { seq, released, gaps, requests } = setup();
    seq.handle(pkt(1));
    seq.handle(pkt(4));
    jest.advanceTimersByTime(25);
    expect(requests).toEqual([{ session: 1, from: 2, to: 3 }]);

    seq.handle(pkt(2, { flags: FLAG_RETRANSMIT }));
    seq.handle(pkt(3, { flags: FLAG_RETRANSMIT }));
    expect(released).toEqual([1, 2, 3, 4]);
    expect(gaps.at(-1)).toMatchObject({ from: 2, to: 3, status: 'recovered', lost: 0 });
  });

  it('marks retransmitted packets as recovered', () => {
    const { seq } = setup();
    const out = [];
    seq.on('packet', (m) => out.push(m.recovered));
    seq.handle(pkt(1));
    seq.handle(pkt(2, { flags: FLAG_RETRANSMIT }));
    expect(out).toEqual([false, true]);
  });

  it('declares the gap lost after the recovery timeout and moves on', () => {
    const { seq, released, gaps } = setup();
    seq.handle(pkt(1));
    seq.handle(pkt(5));
    seq.handle(pkt(6));
    jest.advanceTimersByTime(20 + 100 + 5);
    expect(released).toEqual([1, 5, 6]);
    expect(gaps.at(-1)).toMatchObject({ from: 2, to: 4, status: 'lost', lost: 3 });

    seq.handle(pkt(7));
    expect(released.at(-1)).toBe(7);
  });

  it('reports a partially recovered gap', () => {
    const { seq, gaps } = setup();
    seq.handle(pkt(1));
    seq.handle(pkt(5));
    jest.advanceTimersByTime(25);
    seq.handle(pkt(3, { flags: FLAG_RETRANSMIT }));
    jest.advanceTimersByTime(110);
    expect(gaps.at(-1)).toMatchObject({ status: 'partial', lost: 2 });
  });

  it('settles older gaps before a newer one when giving up', () => {
    const { seq, released, gaps } = setup();
    seq.handle(pkt(1));
    seq.handle(pkt(3)); // gap 2
    seq.handle(pkt(5)); // gap 4
    jest.advanceTimersByTime(200);
    expect(released).toEqual([1, 3, 5]);
    const resolved = gaps.filter((g) => g.resolvedAt);
    expect(resolved.map((g) => [g.from, g.status, g.lost])).toEqual([
      [2, 'lost', 1],
      [4, 'lost', 1],
    ]);
  });

  it('drops duplicates', () => {
    const { seq, released } = setup();
    const dups = [];
    seq.on('duplicate', (m) => dups.push(m.seq));
    seq.handle(pkt(1));
    seq.handle(pkt(3));
    seq.handle(pkt(1));
    seq.handle(pkt(3));
    expect(dups).toEqual([1, 3]);
    expect(released).toEqual([1]);
  });

  it('detects a gap at the tail of the stream from a heartbeat', () => {
    const { seq, gaps, requests } = setup();
    seq.handle(pkt(1));
    seq.handle({ type: MsgType.HEARTBEAT, session: 1, seq: 0, nextSeq: 4 });
    expect(gaps[0]).toMatchObject({ from: 2, to: 3, status: 'open' });
    jest.advanceTimersByTime(25);
    expect(requests).toEqual([{ session: 1, from: 2, to: 3 }]);
  });

  it('resets when the exchange restarts with a new session', () => {
    const { seq, released } = setup();
    const resets = [];
    seq.on('reset', (r) => resets.push(r));
    seq.handle(pkt(1));
    seq.handle(pkt(2));
    seq.handle(pkt(1, { session: 2 }));
    expect(resets).toEqual([{ previous: 1, session: 2 }]);
    expect(released).toEqual([1, 2, 1]);
  });
});
