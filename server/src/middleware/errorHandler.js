import { env } from '../config/env.js';

export const asyncHandler = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next);

export const notFound = (req, res, next) => {
  const error = new Error(`Route not found - ${req.path}`);
  error.status = 404;
  next(error);
};

export const errorHandler = (err, req, res, _next) => {
  let statusCode = err.status || err.statusCode || 500;
  let message = err.message || 'Internal Server Error';

  if (err.name === 'ValidationError') {
    statusCode = 400;
    message = Object.values(err.errors).map((val) => val.message).join('. ');
  } else if (err.code === 11000) {
    statusCode = 409;
    const field = Object.keys(err.keyPattern || {})[0] || 'value';
    message = `An account with that ${field} already exists.`;
  } else if (err.name === 'CastError') {
    statusCode = 400;
    message = 'Invalid resource identifier.';
  } else if (err.name === 'MulterError') {
    statusCode = 400;
    message = err.code === 'LIMIT_FILE_SIZE' ? 'Each file must be 8 MB or smaller.' : 'Too many files or an unexpected upload field.';
  } else if (err.name === 'VersionError') {
    statusCode = 409;
    message = 'This record changed while you were editing it. Refresh and try again.';
  }

  if (statusCode >= 500) {
    console.error(`[API] ${req.method} ${req.path}:`, err);
    if (env.isProd && !err.expose) message = 'Something went wrong on our side. Please try again.';
  }

  res.status(statusCode).json({ success: false, message });
};
