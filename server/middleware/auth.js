const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { verifyAccessToken } = require('../utils/jwt');

const extractToken = (req) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearerToken = authHeader.slice(7).trim();
    if (bearerToken) return bearerToken;
  }

  if (req.cookies && req.cookies[env.cookieName]) {
    return req.cookies[env.cookieName];
  }

  return null;
};

/**
 * Verifies JWT from Authorization Bearer header or HttpOnly cookie,
 * checks account status, tokenVersion (logout/reset revocation), and passwordChangedAt.
 */
const protect = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) {
    throw new ApiError(401, 'Authentication required. Please log in.');
  }

  let decoded;
  try {
    decoded = verifyAccessToken(token);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw new ApiError(401, 'Your session has expired. Please log in again.');
    }
    throw new ApiError(401, 'Invalid authentication token. Please log in again.');
  }

  const user = await User.findById(decoded.sub).select('+tokenVersion');
  if (!user) {
    throw new ApiError(401, 'Account associated with this token no longer exists.');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been deactivated. Please contact support.');
  }

  if (typeof decoded.tv !== 'number' || decoded.tv !== (user.tokenVersion ?? 0)) {
    throw new ApiError(401, 'Session has been invalidated. Please log in again.');
  }

  if (user.changedPasswordAfter(decoded.iat)) {
    throw new ApiError(401, 'Password was recently changed. Please log in again.');
  }

  req.user = user;
  next();
});

/**
 * Optionally resolves the logged-in user (used by logout so stale/expired tokens still clear cookies).
 */
const optionalAuth = asyncHandler(async (req, _res, next) => {
  const token = extractToken(req);
  if (!token) return next();

  try {
    const decoded = verifyAccessToken(token);
    const user = await User.findById(decoded.sub).select('+tokenVersion');
    if (user && user.isActive && decoded.tv === (user.tokenVersion ?? 0)) {
      req.user = user;
    }
  } catch {
    // Ignore invalid/expired token for optional auth
  }

  next();
});

/**
 * Role-based authorization middleware.
 * Must be placed after `protect`.
 */
const authorize = (...allowedRoles) => (req, _res, next) => {
  if (!req.user) {
    return next(new ApiError(401, 'Authentication required. Please log in.'));
  }

  if (!allowedRoles.includes(req.user.role)) {
    return next(
      new ApiError(403, 'Access denied. You do not have permission to perform this action.')
    );
  }

  return next();
};

module.exports = {
  protect,
  optionalAuth,
  authorize,
};
