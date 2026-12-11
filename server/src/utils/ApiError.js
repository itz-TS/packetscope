export class ApiError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;
  }
  static badRequest = (m, d) => new ApiError(400, m, d);
  static notFound = (m = 'Not found') => new ApiError(404, m);
  static unavailable = (m) => new ApiError(503, m);
}
