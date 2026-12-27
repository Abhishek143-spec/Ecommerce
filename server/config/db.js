const dns = require('dns');
const mongoose = require('mongoose');
const env = require('./env');

const FALLBACK_DNS_SERVERS = ['8.8.8.8', '1.1.1.1'];

const READY_STATE_LABELS = Object.freeze({
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
});

let listenersRegistered = false;

const registerListeners = () => {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('connected', () => {
    const { host, name } = mongoose.connection;
    console.log(`[DB] MongoDB connected: ${host}/${name}`);
  });

  mongoose.connection.on('error', (err) => {
    console.error(`[DB] MongoDB connection error: ${err.message}`);
  });

  mongoose.connection.on('disconnected', () => {
    console.warn('[DB] MongoDB disconnected.');
  });
};

const connectDB = async () => {
  registerListeners();

  if (!env.mongodbUri) {
    console.warn(
      '[DB] MONGODB_URI is not set in server/.env. Skipping database connection until configured.'
    );
    return {
      configured: false,
      connected: false,
      message: 'MONGODB_URI is not set in server/.env.',
    };
  }

  try {
    await mongoose.connect(env.mongodbUri, {
      serverSelectionTimeoutMS: 10000,
    });

    return {
      configured: true,
      connected: mongoose.connection.readyState === 1,
      host: mongoose.connection.host,
      database: mongoose.connection.name,
    };
  } catch (err) {
    const isSrvRefused =
      env.mongodbUri.startsWith('mongodb+srv://') &&
      err.message &&
      err.message.includes('querySrv ECONNREFUSED');

    if (isSrvRefused) {
      console.warn(
        `[DB] System DNS (${dns.getServers().join(', ')}) refused SRV lookup for MongoDB Atlas. Retrying with public DNS (${FALLBACK_DNS_SERVERS.join(', ')})...`
      );
      try {
        dns.setServers(FALLBACK_DNS_SERVERS);
        await mongoose.connect(env.mongodbUri, {
          serverSelectionTimeoutMS: 10000,
        });

        return {
          configured: true,
          connected: mongoose.connection.readyState === 1,
          host: mongoose.connection.host,
          database: mongoose.connection.name,
        };
      } catch (retryErr) {
        console.error(`[DB] Failed to connect to MongoDB Atlas: ${retryErr.message}`);
        return {
          configured: true,
          connected: false,
          message: retryErr.message,
        };
      }
    }

    console.error(`[DB] Failed to connect to MongoDB Atlas: ${err.message}`);
    return {
      configured: true,
      connected: false,
      message: err.message,
    };
  }
};

const disconnectDB = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }
};

const getDbStatus = async () => {
  const readyState = mongoose.connection.readyState;
  const state = READY_STATE_LABELS[readyState] || 'unknown';
  const configured = Boolean(env.mongodbUri);

  if (readyState !== 1) {
    return {
      configured,
      connected: false,
      state,
      readyState,
      ping: 'skipped',
      message: configured
        ? 'Database is not currently connected.'
        : 'MONGODB_URI is not configured in server/.env.',
    };
  }

  try {
    await mongoose.connection.db.admin().ping();
    return {
      configured,
      connected: true,
      state,
      readyState,
      ping: 'ok',
      host: mongoose.connection.host,
      database: mongoose.connection.name,
    };
  } catch (err) {
    return {
      configured,
      connected: false,
      state,
      readyState,
      ping: 'failed',
      message: err.message,
    };
  }
};

module.exports = {
  connectDB,
  disconnectDB,
  getDbStatus,
};
