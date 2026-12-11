import { encode, decode, DecodeError, MsgType, FRAME_SIZE, FLAG_RETRANSMIT, stampSendTs } from '../../shared/protocol.js';

const base = { session: 42, seq: 123456789, exchTs: 1797000000123456, sendTs: 1797000000123999 };

describe('protocol', () => {
  it('round-trips a quote', () => {
    const msg = { ...base, type: MsgType.QUOTE, symbolId: 3, bidPx: 172000, bidQty: 50, askPx: 172010, askQty: 75 };
    const buf = encode(msg);
    expect(buf.length).toBe(FRAME_SIZE);
    expect(decode(buf)).toMatchObject(msg);
  });

  it('round-trips a trade and a heartbeat', () => {
    const trade = { ...base, type: MsgType.TRADE, symbolId: 1, price: 412005, qty: 9, side: 'S' };
    expect(decode(encode(trade))).toMatchObject(trade);
    const hb = { ...base, type: MsgType.HEARTBEAT, nextSeq: 99 };
    expect(decode(encode(hb))).toMatchObject({ type: MsgType.HEARTBEAT, nextSeq: 99 });
  });

  it('keeps flags and lets the send timestamp be patched in place', () => {
    const buf = encode({ ...base, type: MsgType.TRADE, price: 1, qty: 1, side: 'B', flags: FLAG_RETRANSMIT });
    stampSendTs(buf, 1797000000999999);
    const out = decode(buf);
    expect(out.flags & FLAG_RETRANSMIT).toBeTruthy();
    expect(out.sendTs).toBe(1797000000999999);
  });

  it('rejects malformed frames', () => {
    expect(() => decode(Buffer.alloc(10))).toThrow(DecodeError);
    const bad = encode({ ...base, type: MsgType.QUOTE, bidPx: 1, bidQty: 1, askPx: 1, askQty: 1 });
    bad.writeUInt16LE(0xdead, 0);
    expect(() => decode(bad)).toThrow('bad magic');
    const unknown = encode({ ...base, type: MsgType.QUOTE, bidPx: 1, bidQty: 1, askPx: 1, askQty: 1 });
    unknown.writeUInt8(9, 3);
    expect(() => decode(unknown)).toThrow('unknown msgType');
  });
});
