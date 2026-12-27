const ApiError = require('../utils/ApiError');

/**
 * Lightweight in-memory rate limiter for auth endpoints (Phase 3).
 * Uses a fixed sliding window per IP + route key.
 */
const createRateLimiter = ({ windowMs = 15 * 60 * 1000, max = 20, message } = {}) => {
  const hits = new Map();

  // Periodically prune expired buckets so memory stays bounded
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (now >= entry.resetAt) hits.delete(key);
    }
  }, Math.min(windowMs, 5 * 60 * 1000));
  if (cleanupTimer.unref) cleanupTimer.unref();

  return (req, res, next) => {
    const now = Date.now();
    const key = `${req.ip || 'unknown'}:${req.baseUrl}${req.path}`;
    const current = hits.get(key);

    if (!current || now >= current.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }

    current.count += 1;
    if (current.count > max) {
      const retryAfterSec = Math.ceil((current.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      return next(
        new ApiError(
          429,
          message || `Too many requests. Please try again in ${retryAfterSec} seconds.`
        )
      );
    }

    return next();
  };
};

module.exports = { createRateLimiter };
