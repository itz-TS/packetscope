import mongoose from 'mongoose';
import { config } from '../config/env.js';

const gapSchema = new mongoose.Schema(
  {
    session: Number,
    from: Number,
    to: Number,
    size: Number,
    status: { type: String, enum: ['recovered', 'reordered', 'lost', 'partial'] },
    lost: Number,
    detectedAt: Date,
    resolvedAt: Date,
    durationMs: Number,
    createdAt: { type: Date, default: Date.now },
  },
  { versionKey: false }
);

gapSchema.index({ createdAt: 1 }, { expireAfterSeconds: config.retentionMinutes * 60 * 24 });
gapSchema.index({ detectedAt: -1 });

export const Gap = mongoose.model('Gap', gapSchema);
