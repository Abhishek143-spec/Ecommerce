const express = require('express');
const { getHealth, getDbStatus } = require('../controllers/healthController');

const router = express.Router();

router.get('/health', getHealth);
router.get('/db-status', getDbStatus);

module.exports = router;
