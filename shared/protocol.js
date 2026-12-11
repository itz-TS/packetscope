// Wire format shared by the exchange simulator and the gateway.
// Every message is a fixed 56-byte little-endian frame:
//
//  off size field
//   0   2   magic      0x5053 ("PS")
//   2   1   version
//   3   1   msgType    1=quote 2=trade 3=heartbeat
//   4   1   flags      bit0 = retransmission
//   5   1   (reserved)
//   6   2   symbolId
//   8   4   session    changes every time the exchange restarts
//  12   4   (reserved)
//  16   8   seq
//  24   8   exchTs     µs since epoch, when the matching engine produced the event
//  32   8   sendTs     µs since epoch, when it left the exchange
//  40  16   body       quote: bidPx bidQty askPx askQty (u32 each, prices in paise)
//                      trade: price qty side(u8)
//                      heartbeat: nextSeq (u64)

export const FRAME_SIZE = 56;
export const MAGIC = 0x5053;
export const VERSION = 1;

export const MsgType = Object.freeze({ QUOTE: 1, TRADE: 2, HEARTBEAT: 3 });
export const MSG_TYPE_NAMES = { 1: 'quote', 2: 'trade', 3: 'heartbeat' };
export const FLAG_RETRANSMIT = 0x01;

export const SYMBOLS = ['RELIANCE', 'TCS', 'INFY', 'HDFCBANK', 'ICICIBANK', 'SBIN', 'ITC', 'LT'];

// Wall-clock time with microsecond resolution. performance.timeOrigin is
// high-resolution, so two processes on the same host agree to within a few µs.
export const nowMicros = () => Math.round((performance.timeOrigin + performance.now()) * 1000);

export function encode(msg, buf = Buffer.alloc(FRAME_SIZE)) {
  buf.fill(0);
  buf.writeUInt16LE(MAGIC, 0);
  buf.writeUInt8(VERSION, 2);
  buf.writeUInt8(msg.type, 3);
  buf.writeUInt8(msg.flags || 0, 4);
  buf.writeUInt16LE(msg.symbolId || 0, 6);
  buf.writeUInt32LE(msg.session, 8);
  buf.writeBigUInt64LE(BigInt(msg.seq), 16);
  buf.writeBigUInt64LE(BigInt(msg.exchTs), 24);
  buf.writeBigUInt64LE(BigInt(msg.sendTs || 0), 32);

  if (msg.type === MsgType.QUOTE) {
    buf.writeUInt32LE(msg.bidPx, 40);
    buf.writeUInt32LE(msg.bidQty, 44);
    buf.writeUInt32LE(msg.askPx, 48);
    buf.writeUInt32LE(msg.askQty, 52);
  } else if (msg.type === MsgType.TRADE) {
    buf.writeUInt32LE(msg.price, 40);
    buf.writeUInt32LE(msg.qty, 44);
    buf.writeUInt8(msg.side === 'S' ? 1 : 0, 48);
  } else if (msg.type === MsgType.HEARTBEAT) {
    buf.writeBigUInt64LE(BigInt(msg.nextSeq), 40);
  }
  return buf;
}

// Only patches the send timestamp, so a frame can be encoded once and stamped on the way out.
export const stampSendTs = (buf, ts) => buf.writeBigUInt64LE(BigInt(ts), 32);
export const setFlags = (buf, flags) => buf.writeUInt8(flags, 4);

export class DecodeError extends Error {}

export function decode(buf) {
  if (buf.length !== FRAME_SIZE) throw new DecodeError(`bad frame length ${buf.length}`);
  if (buf.readUInt16LE(0) !== MAGIC) throw new DecodeError('bad magic');
  if (buf.readUInt8(2) !== VERSION) throw new DecodeError(`unsupported version ${buf.readUInt8(2)}`);

  const type = buf.readUInt8(3);
  const msg = {
    type,
    flags: buf.readUInt8(4),
    symbolId: buf.readUInt16LE(6),
    session: buf.readUInt32LE(8),
    seq: Number(buf.readBigUInt64LE(16)),
    exchTs: Number(buf.readBigUInt64LE(24)),
    sendTs: Number(buf.readBigUInt64LE(32)),
  };

  if (type === MsgType.QUOTE) {
    msg.bidPx = buf.readUInt32LE(40);
    msg.bidQty = buf.readUInt32LE(44);
    msg.askPx = buf.readUInt32LE(48);
    msg.askQty = buf.readUInt32LE(52);
  } else if (type === MsgType.TRADE) {
    msg.price = buf.readUInt32LE(40);
    msg.qty = buf.readUInt32LE(44);
    msg.side = buf.readUInt8(48) === 1 ? 'S' : 'B';
  } else if (type === MsgType.HEARTBEAT) {
    msg.nextSeq = Number(buf.readBigUInt64LE(40));
  } else {
    throw new DecodeError(`unknown msgType ${type}`);
  }
  return msg;
}

// Retransmission requests (gateway -> exchange) are tiny JSON datagrams;
// they are rare, so readability wins over compactness here.
export const encodeRetransmitRequest = (session, from, to) =>
  Buffer.from(JSON.stringify({ op: 'retransmit', session, from, to }));
