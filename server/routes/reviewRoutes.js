const express = require('express');
const {
  getProductReviews,
  createReview,
  updateReview,
  deleteReview,
  getAllReviewsAdmin,
  moderateReview,
} = require('../controllers/reviewController');
const { protect, optionalAuth, authorize } = require('../middleware/auth');

const router = express.Router();

// Public product reviews (optionalAuth surfaces review eligibility & owner flags)
router.get('/product/:productId', optionalAuth, getProductReviews);

// Admin-only listing & moderation
router.get('/', protect, authorize('admin'), getAllReviewsAdmin);
router.patch('/:id/moderate', protect, authorize('admin'), moderateReview);

// Customer review CRUD (ownership & verified purchase checked in controller)
router.post('/', protect, createReview);
router.patch('/:id', protect, updateReview);
router.put('/:id', protect, updateReview);
router.delete('/:id', protect, deleteReview);

module.exports = router;
