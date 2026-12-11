import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import { createRouter } from './routes/index.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';

export function createApp({ hub = null, exchange = null, clientOrigin = '*', logging = true } = {}) {
  const app = express();
  app.use(helmet());
  app.use(cors({ origin: clientOrigin }));
  app.use(express.json({ limit: '50kb' }));
  if (logging) app.use(morgan('dev', { skip: (req) => req.originalUrl === '/api/health' }));

  app.use('/api', createRouter({ hub, exchange }));
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
