const mongoose = require('mongoose');
const User = require('../models/User');
const Order = require('../models/Order');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const ORDER_STATUSES = new Set(['Placed', 'Processing', 'Shipped', 'Delivered', 'Cancelled']);
const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const parseBoolean = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true' || v === '1') return true;
    if (v === 'false' || v === '0') return false;
  }
  return undefined;
};

/**
 * Computes order count & total spending (excluding Cancelled orders) for a list of userIds.
 */
const getOrderStatsMap = async (userIds) => {
  if (!Array.isArray(userIds) || userIds.length === 0) {
    return new Map();
  }

  const rows = await Order.aggregate([
    { $match: { userId: { $in: userIds } } },
    {
      $group: {
        _id: '$userId',
        orderCount: { $sum: 1 },
        eligibleOrderCount: {
          $sum: { $cond: [{ $ne: ['$orderStatus', 'Cancelled'] }, 1, 0] },
        },
        cancelledOrderCount: {
          $sum: { $cond: [{ $eq: ['$orderStatus', 'Cancelled'] }, 1, 0] },
        },
        totalSpent: {
          $sum: {
            $cond: [{ $ne: ['$orderStatus', 'Cancelled'] }, '$totalAmount', 0],
          },
        },
        lastOrderAt: { $max: '$createdAt' },
      },
    },
  ]);

  const map = new Map();
  for (const row of rows) {
    map.set(String(row._id), {
      orderCount: row.orderCount || 0,
      eligibleOrderCount: row.eligibleOrderCount || 0,
      cancelledOrderCount: row.cancelledOrderCount || 0,
      totalSpent: row.totalSpent || 0,
      lastOrderAt: row.lastOrderAt || null,
    });
  }
  return map;
};

const formatCustomer = (userDoc, stats) => ({
  _id: userDoc._id,
  name: userDoc.name,
  email: userDoc.email,
  phone: userDoc.phone || '',
  role: userDoc.role,
  isActive: Boolean(userDoc.isActive),
  addresses: Array.isArray(userDoc.addresses) ? userDoc.addresses : [],
  createdAt: userDoc.createdAt,
  updatedAt: userDoc.updatedAt,
  orderCount: stats?.orderCount || 0,
  eligibleOrderCount: stats?.eligibleOrderCount || 0,
  cancelledOrderCount: stats?.cancelledOrderCount || 0,
  totalSpent: stats?.totalSpent || 0,
  lastOrderAt: stats?.lastOrderAt || null,
});

/**
 * GET /api/admin/customers (Admin only)
 * Supports ?q= (name/email/phone), ?isActive=true|false, ?page=, ?limit=
 */
const getCustomers = asyncHandler(async (req, res) => {
  const filter = { role: 'customer' };

  const q = String(req.query.q || req.query.search || '').trim();
  if (q) {
    const regex = new RegExp(escapeRegex(q), 'i');
    filter.$or = [{ name: regex }, { email: regex }, { phone: regex }];
  }

  if (req.query.isActive !== undefined && req.query.isActive !== '') {
    const active = parseBoolean(req.query.isActive);
    if (active === undefined) {
      throw new ApiError(400, 'isActive filter must be true or false.');
    }
    filter.isActive = active;
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const [total, users] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter)
      .select('name email phone role isActive addresses createdAt updatedAt')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ]);

  const statsMap = await getOrderStatsMap(users.map((u) => u._id));
  const customers = users.map((u) => formatCustomer(u, statsMap.get(String(u._id))));

  res.status(200).json({
    success: true,
    count: customers.length,
    total,
    page,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    customers,
  });
});

/**
 * GET /api/admin/customers/:id (Admin only)
 */
const getCustomerById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid customer ID.');
  }

  const user = await User.findById(id)
    .select('name email phone role isActive addresses createdAt updatedAt')
    .lean();

  if (!user || user.role !== 'customer') {
    throw new ApiError(404, 'Customer not found.');
  }

  const statsMap = await getOrderStatsMap([user._id]);
  const customer = formatCustomer(user, statsMap.get(String(user._id)));

  res.status(200).json({
    success: true,
    customer,
  });
});

/**
 * GET /api/admin/customers/:id/orders (Admin only)
 */
const getCustomerOrders = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid customer ID.');
  }

  const user = await User.findById(id).select('_id name email role').lean();
  if (!user || user.role !== 'customer') {
    throw new ApiError(404, 'Customer not found.');
  }

  const filter = { userId: user._id };
  if (req.query.status && ORDER_STATUSES.has(req.query.status)) {
    filter.orderStatus = req.query.status;
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const [total, orders] = await Promise.all([
    Order.countDocuments(filter),
    Order.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit),
  ]);

  res.status(200).json({
    success: true,
    customer: {
      _id: user._id,
      name: user.name,
      email: user.email,
    },
    count: orders.length,
    total,
    page,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    orders,
  });
});

/**
 * PATCH /api/admin/customers/:id/status (Admin only)
 * Body: { isActive: boolean }
 * Prevents admins from deactivating their own account.
 * Increments tokenVersion when deactivating so active sessions are immediately revoked.
 */
const updateCustomerStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid customer ID.');
  }

  if (String(req.user._id) === String(id)) {
    throw new ApiError(400, 'You cannot change the status of your own administrator account.');
  }

  const isActive = parseBoolean(req.body?.isActive);
  if (isActive === undefined) {
    throw new ApiError(400, 'isActive must be a boolean (true or false).');
  }

  const user = await User.findById(id).select('+tokenVersion');
  if (!user || user.role !== 'customer') {
    throw new ApiError(404, 'Customer not found.');
  }

  user.isActive = isActive;
  if (!isActive) {
    // Immediately revoke any active JWT sessions when deactivating a customer
    user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  }

  await user.save();

  const statsMap = await getOrderStatsMap([user._id]);
  const customer = formatCustomer(user.toJSON(), statsMap.get(String(user._id)));

  res.status(200).json({
    success: true,
    message: isActive
      ? 'Customer account activated successfully.'
      : 'Customer account deactivated successfully.',
    customer,
  });
});

module.exports = {
  getCustomers,
  getCustomerById,
  getCustomerOrders,
  updateCustomerStatus,
};
