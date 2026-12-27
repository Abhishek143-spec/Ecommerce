const express = require('express');
const {
  validateCoupon,
  getCoupons,
  getCouponById,
  createCoupon,
  updateCoupon,
  updateCouponStatus,
  deleteCoupon,
} = require('../controllers/couponController');
const { protect, authorize } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

const couponValidateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many coupon validation attempts. Please try again later.',
});

// Authenticated customer coupon validation (server computes cart subtotal & enforces limits)
router.post('/validate', protect, couponValidateLimiter, validateCoupon);

// Admin-only coupon management
router.get('/', protect, authorize('admin'), getCoupons);
router.get('/:id', protect, authorize('admin'), getCouponById);
router.post('/', protect, authorize('admin'), createCoupon);
router.patch('/:id/status', protect, authorize('admin'), updateCouponStatus);
router.patch('/:id', protect, authorize('admin'), updateCoupon);
router.put('/:id', protect, authorize('admin'), updateCoupon);
router.delete('/:id', protect, authorize('admin'), deleteCoupon);

module.exports = router;
