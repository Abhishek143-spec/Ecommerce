const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const parsePort = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  if (Number.isNaN(parsed) || parsed <= 0 || parsed > 65535) {
    return fallback;
  }
  return parsed;
};

const parseOrigins = (value) => {
  const defaults = ['http://127.0.0.1:5500', 'http://localhost:5500'];
  if (!value || !value.trim()) {
    return defaults;
  }
  const origins = value
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  return origins.length > 0 ? origins : defaults;
};

const nodeEnv = (process.env.NODE_ENV || 'development').trim();

const env = Object.freeze({
  nodeEnv,
  isProduction: nodeEnv === 'production',
  port: parsePort(process.env.PORT, 5000),
  mongodbUri: (process.env.MONGODB_URI || '').trim(),
  corsOrigins: parseOrigins(process.env.CORS_ORIGIN),
  jwtSecret: (process.env.JWT_SECRET || '').trim(),
  jwtExpiresIn: (process.env.JWT_EXPIRES_IN || '7d').trim(),
  cookieName: (process.env.AUTH_COOKIE_NAME || 'mb_token').trim(),
  cloudinary: Object.freeze({
    cloudName: (process.env.CLOUDINARY_CLOUD_NAME || '').trim(),
    apiKey: (process.env.CLOUDINARY_API_KEY || '').trim(),
    apiSecret: (process.env.CLOUDINARY_API_SECRET || '').trim(),
    folder: (process.env.CLOUDINARY_FOLDER || 'maa-beti/products').trim(),
  }),
  email: Object.freeze({
    disabled: String(process.env.EMAIL_DISABLED || '').trim().toLowerCase() === 'true',
    host: (process.env.SMTP_HOST || '').trim(),
    port: parsePort(process.env.SMTP_PORT, 587),
    secure: String(process.env.SMTP_SECURE || '').trim().toLowerCase() === 'true',
    user: (process.env.SMTP_USER || '').trim(),
    pass: (process.env.SMTP_PASS || '').trim(),
    from: (process.env.EMAIL_FROM || '').trim(),
    replyTo: (process.env.EMAIL_REPLY_TO || '').trim(),
    connectionTimeoutMs: parsePort(process.env.SMTP_CONNECTION_TIMEOUT_MS, 5000),
    greetingTimeoutMs: parsePort(process.env.SMTP_GREETING_TIMEOUT_MS, 5000),
    socketTimeoutMs: parsePort(process.env.SMTP_SOCKET_TIMEOUT_MS, 8000),
    clientUrl: (process.env.CLIENT_URL || 'http://127.0.0.1:5500').trim().replace(/\/+$/, ''),
    logoUrl: (process.env.APP_LOGO_URL || '').trim(),
  }),
});

module.exports = env;
