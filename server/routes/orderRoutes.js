const express = require('express');
const {
  createOrder,
  getMyOrders,
  getOrderById,
  cancelOrder,
  getAllOrders,
  getOrderStats,
  updateOrderStatus,
} = require('../controllers/orderController');
const { protect, authorize } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

const orderCreateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many order requests. Please wait a moment and try again.',
});

// All order routes require authentication
router.use(protect);

// Customer routes (static paths must come before /:id)
router.post('/', orderCreateLimiter, createOrder);
router.get('/my-orders', getMyOrders);

// Admin-only routes
router.get('/stats', authorize('admin'), getOrderStats);
router.get('/', authorize('admin'), getAllOrders);
router.patch('/:id/status', authorize('admin'), updateOrderStatus);
router.put('/:id/status', authorize('admin'), updateOrderStatus);

// Customer cancel & individual order detail (ownership checked inside controller)
router.post('/:id/cancel', cancelOrder);
router.patch('/:id/cancel', cancelOrder);
router.get('/:id', getOrderById);

module.exports = router;
