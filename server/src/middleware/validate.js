import { ApiError } from '../utils/ApiError.js';

// Parses req[source] with a zod schema. Results land on req.valid[source]
// (Express 5 makes req.query read-only, so we don't overwrite it).
export const validate = (schema, source = 'body') => (req, _res, next) => {
  const result = schema.safeParse(req[source] ?? {});
  if (!result.success) {
    const details = result.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message }));
    throw ApiError.badRequest('Validation failed', details);
  }
  req.valid = { ...req.valid, [source]: result.data };
  next();
};
