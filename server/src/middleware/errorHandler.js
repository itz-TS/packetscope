import { ApiError } from '../utils/ApiError.js';

export function notFound(req, _res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`));
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  let status = err.status || 500;
  let message = err.message;
  if (err.type === 'entity.parse.failed') {
    status = 400;
    message = 'Malformed JSON body';
  } else if (err.name === 'MongoServerSelectionError' || err.name === 'MongoNotConnectedError') {
    status = 503;
    message = 'Database unavailable';
  }
  if (status >= 500 && !(err instanceof ApiError)) {
    console.error(err);
    message = status === 503 ? message : 'Internal server error';
  }
  res.status(status).json({ error: { message, ...(err.details && { details: err.details }) } });
}
