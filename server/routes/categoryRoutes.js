const express = require('express');
const {
  getCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
} = require('../controllers/categoryController');
const { protect, optionalAuth, authorize } = require('../middleware/auth');
const { uploadCategoryImage } = require('../middleware/upload');

const router = express.Router();

// Public (optionalAuth lets admins request ?includeInactive=true)
router.get('/', optionalAuth, getCategories);
router.get('/:id', optionalAuth, getCategoryById);

// Admin only
router.post('/', protect, authorize('admin'), uploadCategoryImage, createCategory);
router.patch('/:id', protect, authorize('admin'), uploadCategoryImage, updateCategory);
router.put('/:id', protect, authorize('admin'), uploadCategoryImage, updateCategory);
router.delete('/:id', protect, authorize('admin'), deleteCategory);

module.exports = router;
