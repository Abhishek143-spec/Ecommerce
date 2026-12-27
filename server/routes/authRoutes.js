const express = require('express');
const {
  register,
  login,
  logout,
  getProfile,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  adminCheck,
} = require('../controllers/authController');
const { protect, optionalAuth, authorize } = require('../middleware/auth');
const { createRateLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 25,
  message: 'Too many authentication attempts. Please try again later.',
});

const resetLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: 'Too many password reset requests. Please try again later.',
});

// Public routes
router.post('/register', authLimiter, register);
router.post('/login', authLimiter, login);
router.post('/forgot-password', resetLimiter, forgotPassword);
router.post('/reset-password/:token', resetLimiter, resetPassword);

// Logout clears cookie and revokes current user's tokenVersion if present
router.post('/logout', optionalAuth, logout);

// Authenticated user routes
router.get('/me', protect, getProfile);
router.patch('/me', protect, updateProfile);
router.put('/me', protect, updateProfile);
router.patch('/change-password', protect, changePassword);

// Admin-only authorization check route
router.get('/admin-check', protect, authorize('admin'), adminCheck);

module.exports = router;
