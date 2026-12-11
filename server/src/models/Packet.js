import mongoose from 'mongoose';
import { config } from '../config/env.js';

const tsSchema = new mongoose.Schema(
  {
    exch: Number, // all timestamps are µs since epoch
    send: Number,
    rx: Number,
    decode: Number,
    seq: Number,
    book: Number,
    db: Number,
    ws: Number,
    ui: Number,
  },
  { _id: false }
);

const packetSchema = new mongoose.Schema(
  {
    session: { type: Number, required: true },
    seq: { type: Number, required: true },
    type: { type: String, enum: ['quote', 'trade'], required: true },
    symbol: { type: String, required: true },
    recovered: { type: Boolean, default: false },
    // quote
    bidPx: Number,
    bidQty: Number,
    askPx: Number,
    askQty: Number,
    // trade
    price: Number,
    qty: Number,
    side: { type: String, enum: ['B', 'S'] },
    ts: tsSchema,
    lat: { type: Map, of: Number }, // per-hop µs, see feed/stages.js
    sampled: { type: Boolean, default: false }, // was pushed to browsers
    raw: Buffer, // the original 56-byte frame
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

packetSchema.index({ session: 1, seq: 1 }, { unique: true });
packetSchema.index({ createdAt: 1 }, { expireAfterSeconds: config.retentionMinutes * 60 });
packetSchema.index({ 'lat.ingest': -1 });
packetSchema.index({ symbol: 1, createdAt: -1 });

packetSchema.set('toJSON', {
  transform(_doc, ret) {
    if (ret.raw) ret.raw = Buffer.from(ret.raw.buffer ?? ret.raw).toString('hex');
    return ret;
  },
});

export const Packet = mongoose.model('Packet', packetSchema);
