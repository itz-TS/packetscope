import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { ApiError } from '../utils/ApiError.js';
import { dbState } from '../config/db.js';
import * as packets from '../controllers/packetController.js';
import * as analytics from '../controllers/analyticsController.js';
import { packetQuery, packetParams, minutesQuery, gapQuery, exchangePatch } from '../validators/schemas.js';

export function createRouter({ hub, exchange }) {
  const r = Router();

  r.get('/health', (_req, res) => {
    const db = dbState();
    res.status(db === 'connected' ? 200 : 503).json({
      status: db === 'connected' ? 'ok' : 'degraded',
      db,
      exchange: exchange?.status ?? 'external',
      uptimeSec: Math.round(process.uptime()),
    });
  });

  r.get('/live', (_req, res) => {
    if (!hub?.latest) throw ApiError.unavailable('No metrics yet, the pipeline is starting');
    res.json(hub.latest);
  });

  r.get('/packets', validate(packetQuery, 'query'), packets.listPackets);
  r.get('/packets/:session/:seq', validate(packetParams, 'params'), packets.getPacket);
  r.get('/sessions', packets.listSessions);

  r.get('/gaps', validate(gapQuery, 'query'), analytics.listGaps);
  r.get('/analytics/latency', validate(minutesQuery(24 * 60, 5), 'query'), analytics.latencyAnalytics);
  r.get('/metrics/history', validate(minutesQuery(24 * 60, 15), 'query'), analytics.metricsHistory);

  const requireExchange = (_req, _res, next) => {
    if (!exchange) throw ApiError.unavailable('The exchange is running as a separate process (SPAWN_EXCHANGE=false) and cannot be controlled from here');
    next();
  };
  r.get('/exchange', requireExchange, (_req, res) => res.json(exchange.info()));
  r.patch('/exchange', requireExchange, validate(exchangePatch), (req, res) => {
    exchange.configure(req.valid.body);
    res.json(exchange.info());
  });
  r.post('/exchange/burst', requireExchange, (_req, res) => {
    exchange.configure({ burst: true });
    res.json({ ok: true, message: '8x message rate for 5 seconds' });
  });
  r.post('/exchange/restart', requireExchange, async (_req, res) => {
    await exchange.restart();
    res.json(exchange.info());
  });

  return r;
}
