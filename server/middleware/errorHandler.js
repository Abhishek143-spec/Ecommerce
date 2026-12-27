const env = require('../config/env');
const ApiError = require('../utils/ApiError');

const notFoundHandler = (req, _res, next) => {
  next(new ApiError(404, `Route not found: ${req.method} ${req.originalUrl}`));
};

const errorHandler = (err, _req, res, _next) => {
  let statusCode = err.statusCode || err.status || 500;
  let message = err.message || 'Internal Server Error';
  let details = err.details;

  // Handle malformed JSON request bodies
  if (err instanceof SyntaxError && statusCode === 400 && 'body' in err) {
    message = 'Invalid JSON payload in request body.';
  }

  // Handle Mongoose validation errors
  if (err.name === 'ValidationError' && err.errors) {
    statusCode = 400;
    message = 'Validation failed.';
    details = Object.values(err.errors).map((e) => e.message);
  }

  // Handle Mongoose invalid ObjectId / cast errors (avoid echoing raw input)
  if (err.name === 'CastError') {
    statusCode = 400;
    message = `Invalid ${err.path} format.`;
  }

  // Handle MongoDB duplicate key errors
  if (err.code === 11000 && err.keyValue) {
    statusCode = 409;
    const field = Object.keys(err.keyValue)[0];
    message = `An account or record with this ${field} already exists.`;
  }

  if (statusCode >= 500) {
    console.error(`[ERROR] ${statusCode} ${message}`);
    if (!env.isProduction && err.stack) {
      console.error(err.stack);
    }
  }

  const payload = {
    success: false,
    message: env.isProduction && statusCode >= 500 ? 'Internal Server Error' : message,
  };

  if (details !== undefined) {
    payload.details = details;
  }

  if (!env.isProduction && err.stack) {
    payload.stack = err.stack;
  }

  res.status(statusCode).json(payload);
};

module.exports = {
  notFoundHandler,
  errorHandler,
};
