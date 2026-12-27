const express = require('express');
const {
  getProducts,
  getFeaturedProducts,
  getNewArrivals,
  getProductById,
  createProduct,
  updateProduct,
  updateProductStock,
  updateProductStatus,
  deleteProduct,
} = require('../controllers/productController');
const { protect, optionalAuth, authorize } = require('../middleware/auth');
const { uploadProductImages } = require('../middleware/upload');

const router = express.Router();

// Static customer routes must come before /:id
router.get('/featured', getFeaturedProducts);
router.get('/new-arrivals', getNewArrivals);

// Public catalog & detail routes (optionalAuth lets admins view inactive products)
router.get('/', optionalAuth, getProducts);
router.get('/:id', optionalAuth, getProductById);

// Admin-only management routes
router.post('/', protect, authorize('admin'), uploadProductImages, createProduct);
router.patch('/:id/stock', protect, authorize('admin'), updateProductStock);
router.patch('/:id/status', protect, authorize('admin'), updateProductStatus);
router.patch('/:id', protect, authorize('admin'), uploadProductImages, updateProduct);
router.put('/:id', protect, authorize('admin'), uploadProductImages, updateProduct);
router.delete('/:id', protect, authorize('admin'), deleteProduct);

module.exports = router;
