import { Packet } from '../models/Packet.js';
import { Gap } from '../models/Gap.js';
import { MetricSnapshot } from '../models/MetricSnapshot.js';
import { HOPS } from '../feed/stages.js';

// µs bucket edges for the ingest latency histogram
export const LATENCY_BUCKETS = [0, 100, 250, 500, 1000, 2500, 5000, 10000, 25000, 50000, 100000];

// The aggregation scans every packet in the window (~360k for 15 min at
// 400 msg/s), so results are cached briefly; the dashboard polls every few seconds.
const CACHE_MS = 5000;
const cache = new Map();

export async function latencyAnalytics(req, res) {
  const { minutes } = req.valid.query;
  const hit = cache.get(minutes);
  if (hit && Date.now() - hit.at < CACHE_MS) return res.json({ ...hit.data, cached: true });

  const data = await computeLatencyAnalytics(minutes);
  cache.set(minutes, { at: Date.now(), data });
  res.json(data);
}

export const clearAnalyticsCache = () => cache.clear();

async function computeLatencyAnalytics(minutes) {
  const since = new Date(Date.now() - minutes * 60000);

  const avgHops = Object.fromEntries(HOPS.map((h) => [h.key, { $avg: `$lat.${h.key}` }]));

  const [result] = await Packet.aggregate([
    { $match: { createdAt: { $gte: since }, 'lat.ingest': { $exists: true } } },
    // drop raw bytes and timestamps early; $facet would otherwise copy whole docs
    { $project: { symbol: 1, type: 1, recovered: 1, qty: 1, lat: 1 } },
    {
      $facet: {
        histogram: [
          {
            $bucket: {
              groupBy: '$lat.ingest',
              boundaries: LATENCY_BUCKETS,
              default: 'overflow',
              output: { count: { $sum: 1 } },
            },
          },
        ],
        bySymbol: [
          {
            $group: {
              _id: '$symbol',
              packets: { $sum: 1 },
              trades: { $sum: { $cond: [{ $eq: ['$type', 'trade'] }, 1, 0] } },
              recovered: { $sum: { $cond: ['$recovered', 1, 0] } },
              avgIngest: { $avg: '$lat.ingest' },
              maxIngest: { $max: '$lat.ingest' },
              volume: { $sum: { $ifNull: ['$qty', 0] } },
            },
          },
          { $sort: { packets: -1 } },
          { $project: { _id: 0, symbol: '$_id', packets: 1, trades: 1, recovered: 1, avgIngest: { $round: ['$avgIngest', 0] }, maxIngest: 1, volume: 1 } },
        ],
        hopAverages: [{ $group: { _id: null, ...avgHops, count: { $sum: 1 } } }, { $project: { _id: 0 } }],
      },
    },
  ]);

  const histogram = LATENCY_BUCKETS.map((lo, i) => {
    const found = result.histogram.find((b) => b._id === lo);
    return { from: lo, to: LATENCY_BUCKETS[i + 1] ?? null, count: found?.count ?? 0 };
  });
  const overflow = result.histogram.find((b) => b._id === 'overflow');
  if (overflow) histogram[histogram.length - 1].count += overflow.count;

  return { minutes, histogram, bySymbol: result.bySymbol, hopAverages: result.hopAverages[0] ?? null };
}

export async function metricsHistory(req, res) {
  const { minutes } = req.valid.query;
  const points = await MetricSnapshot.find({ t: { $gte: new Date(Date.now() - minutes * 60000) } }, { _id: 0 })
    .sort({ t: 1 })
    .lean();
  // keep charts light: at most ~600 points
  const step = Math.max(1, Math.ceil(points.length / 600));
  res.json({ minutes, points: points.filter((_, i) => i % step === 0) });
}

export async function listGaps(req, res) {
  const { status, limit } = req.valid.query;
  const gaps = await Gap.find(status ? { status } : {}, { _id: 0, createdAt: 0 })
    .sort({ detectedAt: -1 })
    .limit(limit)
    .lean();
  res.json({ gaps });
}
