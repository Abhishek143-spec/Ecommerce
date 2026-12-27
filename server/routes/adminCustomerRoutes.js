const express = require('express');
const {
  getCustomers,
  getCustomerById,
  getCustomerOrders,
  updateCustomerStatus,
} = require('../controllers/adminCustomerController');
const { protect, authorize } = require('../middleware/auth');

const router = express.Router();

// Strictly admin-only for all routes
router.use(protect, authorize('admin'));

router.get('/', getCustomers);
router.get('/:id', getCustomerById);
router.get('/:id/orders', getCustomerOrders);
router.patch('/:id/status', updateCustomerStatus);

module.exports = router;
