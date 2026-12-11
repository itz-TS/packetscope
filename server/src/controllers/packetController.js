import { Packet } from '../models/Packet.js';
import { HOPS } from '../feed/stages.js';
import { ApiError } from '../utils/ApiError.js';

const COUNT_CAP = 10000;

export async function listPackets(req, res) {
  const q = req.valid.query;
  const filter = {};
  if (q.session) filter.session = q.session;
  if (q.symbol) filter.symbol = q.symbol;
  if (q.type) filter.type = q.type;
  if (q.recovered !== undefined) filter.recovered = q.recovered;
  if (q.sampled !== undefined) filter.sampled = q.sampled;
  if (q.seqFrom !== undefined || q.seqTo !== undefined) {
    filter.seq = {};
    if (q.seqFrom !== undefined) filter.seq.$gte = q.seqFrom;
    if (q.seqTo !== undefined) filter.seq.$lte = q.seqTo;
  }
  if (q.minLatencyUs !== undefined) filter['lat.ingest'] = { $gte: q.minLatencyUs };
  if (q.minutes) filter.createdAt = { $gte: new Date(Date.now() - q.minutes * 60000) };

  const sort = q.sort === 'slowest' ? { 'lat.ingest': -1 } : { createdAt: -1, seq: -1 };
  const [packets, total] = await Promise.all([
    Packet.find(filter, { raw: 0 })
      .sort(sort)
      .skip((q.page - 1) * q.limit)
      .limit(q.limit)
      .lean(),
    // counting millions of docs to render "page 1 of N" isn't worth it
    Packet.countDocuments(filter, { limit: COUNT_CAP }),
  ]);

  res.json({ packets, total, totalCapped: total >= COUNT_CAP, page: q.page, limit: q.limit });
}

export async function getPacket(req, res) {
  const { session, seq } = req.valid.params;
  const packet = await Packet.findOne({ session, seq });
  if (!packet) throw ApiError.notFound(`Packet ${session}/${seq} not found (it may have expired)`);

  const json = packet.toJSON();
  const ts = json.ts || {};
  // spans for the waterfall: offset from the exchange timestamp + duration
  const spans = HOPS.filter((h) => ts[h.from] != null && ts[h.to] != null).map((h) => ({
    hop: h.key === 'exchange' && json.recovered ? 'retransmit' : h.key,
    label: h.key === 'exchange' && json.recovered ? 'Retransmit' : h.label,
    desc: h.key === 'exchange' && json.recovered ? 'gap detected → retransmit request → re-sent by exchange' : h.desc,
    start: ts[h.from] - ts.exch,
    duration: ts[h.to] - ts[h.from],
  }));
  res.json({ packet: json, spans });
}

export async function listSessions(_req, res) {
  const sessions = await Packet.aggregate([
    { $group: { _id: '$session', packets: { $sum: 1 }, firstSeq: { $min: '$seq' }, lastSeq: { $max: '$seq' }, firstAt: { $min: '$createdAt' }, lastAt: { $max: '$createdAt' } } },
    { $sort: { lastAt: -1 } },
    { $limit: 20 },
    { $project: { _id: 0, session: '$_id', packets: 1, firstSeq: 1, lastSeq: 1, firstAt: 1, lastAt: 1 } },
  ]);
  res.json({ sessions });
}
