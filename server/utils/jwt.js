const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const env = require('../config/env');
const ApiError = require('./ApiError');

const DURATION_TO_MS = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

const parseDurationMs = (expiresIn) => {
  const match = /^(\d+)([smhd])$/.exec(String(expiresIn || '7d').trim());
  if (!match) return 7 * 24 * 60 * 60 * 1000;
  return Number(match[1]) * DURATION_TO_MS[match[2]];
};

const ensureJwtSecret = () => {
  if (!env.jwtSecret || env.jwtSecret.length < 32) {
    throw new ApiError(
      500,
      'JWT_SECRET is missing or too short (minimum 32 characters) in server/.env.'
    );
  }
  return env.jwtSecret;
};

const signAccessToken = (user) => {
  const secret = ensureJwtSecret();
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      tv: user.tokenVersion ?? 0,
    },
    secret,
    { expiresIn: env.jwtExpiresIn }
  );
};

const verifyAccessToken = (token) => {
  const secret = ensureJwtSecret();
  return jwt.verify(token, secret);
};

const getCookieOptions = () => ({
  httpOnly: true,
  sameSite: env.isProduction ? 'none' : 'lax',
  secure: env.isProduction,
  path: '/',
  maxAge: parseDurationMs(env.jwtExpiresIn),
});

const getClearCookieOptions = () => ({
  httpOnly: true,
  sameSite: env.isProduction ? 'none' : 'lax',
  secure: env.isProduction,
  path: '/',
});

const hashResetToken = (rawToken) =>
  crypto.createHash('sha256').update(String(rawToken)).digest('hex');

const generateResetToken = () => {
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashResetToken(rawToken);
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000); // 15 minutes
  return { rawToken, tokenHash, expiresAt };
};

module.exports = {
  signAccessToken,
  verifyAccessToken,
  getCookieOptions,
  getClearCookieOptions,
  hashResetToken,
  generateResetToken,
};
