const env = require('../config/env');
const { getDbStatus: fetchDbStatus } = require('../config/db');
const asyncHandler = require('../utils/asyncHandler');

const getHealth = (_req, res) => {
  res.status(200).json({
    success: true,
    status: 'ok',
    service: 'maa-beti-api',
    environment: env.nodeEnv,
    uptimeSeconds: Math.floor(process.uptime()),
    timestamp: new Date().toISOString(),
  });
};

const getDbStatus = asyncHandler(async (_req, res) => {
  const status = await fetchDbStatus();
  const httpStatus = status.connected ? 200 : 503;

  res.status(httpStatus).json({
    success: status.connected,
    status: status.connected ? 'ok' : 'unavailable',
    database: status,
    timestamp: new Date().toISOString(),
  });
});

module.exports = {
  getHealth,
  getDbStatus,
};
