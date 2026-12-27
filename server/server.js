const express = require('express');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const helmet = require('helmet');

const env = require('./config/env');
const { connectDB, disconnectDB } = require('./config/db');
const apiRoutes = require('./routes');
const ApiError = require('./utils/ApiError');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { createRateLimiter } = require('./middleware/rateLimiter');

const app = express();

app.disable('x-powered-by');
if (env.isProduction) {
  app.set('trust proxy', 1);
}

// Helmet security headers + Permissions-Policy (API-safe CSP, cross-origin resource access for Live Server)
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"],
      },
    },
  })
);
app.use((_req, res, next) => {
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  next();
});

// CORS configuration for the existing HTML/CSS/JS frontend (e.g. VS Code Live Server)
const corsOptions = {
  origin(origin, callback) {
    // Allow non-browser requests (curl, Postman, server-to-server) with no Origin header
    if (!origin) {
      return callback(null, true);
    }

    const normalizedOrigin = origin.replace(/\/+$/, '');
    if (env.corsOrigins.includes(normalizedOrigin)) {
      return callback(null, true);
    }

    return callback(new ApiError(403, `CORS policy blocked origin: ${origin}`));
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  credentials: true,
};

app.use(cors(corsOptions));
app.use(cookieParser());

// Body parsing middleware
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

// Root endpoint
app.get('/', (_req, res) => {
  res.status(200).json({
    success: true,
    message: 'MAA BETI API is running.',
    endpoints: {
      health: '/api/health',
      dbStatus: '/api/db-status',
      auth: '/api/auth',
      categories: '/api/categories',
      products: '/api/products',
      cart: '/api/cart',
      wishlist: '/api/wishlist',
      coupons: '/api/coupons',
      orders: '/api/orders',
      reviews: '/api/reviews',
      adminCustomers: '/api/admin/customers',
    },
  });
});

// Global API rate limiter (stricter limiters also apply on auth, coupon validate & order create)
const globalApiLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 600,
  message: 'Too many requests. Please slow down and try again shortly.',
});

// API routes
app.use('/api', globalApiLimiter, apiRoutes);

// 404 and centralized error handling
app.use(notFoundHandler);
app.use(errorHandler);

let server = null;

const shutdown = async (signal) => {
  console.log(`\n[SERVER] Received ${signal}. Shutting down gracefully...`);

  try {
    await disconnectDB();
  } catch (err) {
    console.error(`[DB] Error while closing MongoDB connection: ${err.message}`);
  }

  if (server) {
    server.close(() => {
      console.log('[SERVER] HTTP server closed.');
      process.exit(0);
    });
    // Force exit if connections hang
    setTimeout(() => process.exit(1), 5000).unref();
  } else {
    process.exit(0);
  }
};

const startServer = async () => {
  if (!env.jwtSecret || env.jwtSecret.length < 32) {
    const msg =
      '[SECURITY] JWT_SECRET is missing or shorter than 32 characters in server/.env.';
    if (env.isProduction) {
      console.error(`${msg} Refusing to start in production.`);
      process.exit(1);
    }
    console.warn(msg);
  }

  if (
    env.isProduction &&
    env.corsOrigins.some((o) => /localhost|127\.0\.0\.1/i.test(o))
  ) {
    console.warn(
      '[SECURITY] CORS_ORIGIN contains localhost/127.0.0.1 while NODE_ENV=production. Configure your production frontend origin.'
    );
  }

  const host = '0.0.0.0';
  server = app.listen(env.port, host, () => {
    console.log(
      `[SERVER] MAA BETI backend listening on http://${host}:${env.port} (${env.nodeEnv})`
    );
    console.log(`[SERVER] Allowed CORS origins: ${env.corsOrigins.join(', ')}`);
  });

  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`[SERVER] Port ${env.port} is already in use.`);
    } else {
      console.error(`[SERVER] HTTP server error: ${err.message}`);
    }
    process.exit(1);
  });

  await connectDB();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

process.on('unhandledRejection', (reason) => {
  const message = reason instanceof Error ? reason.message : String(reason);
  console.error(`[PROCESS] Unhandled promise rejection: ${message}`);
});

if (require.main === module) {
  startServer();
}

module.exports = { app, startServer };
