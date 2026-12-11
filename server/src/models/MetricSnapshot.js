import mongoose from 'mongoose';

// One document per second: throughput + per-hop percentiles. Used for the
// history charts; kept for 24h.
const metricSnapshotSchema = new mongoose.Schema(
  {
    t: { type: Date, required: true },
    rxRate: Number,
    dbRate: Number,
    hops: { type: mongoose.Schema.Types.Mixed },
    gapsOpen: Number,
    pending: Number,
    dbQueue: Number,
  },
  { versionKey: false }
);

metricSnapshotSchema.index({ t: 1 }, { expireAfterSeconds: 24 * 3600 });

export const MetricSnapshot = mongoose.model('MetricSnapshot', metricSnapshotSchema);
