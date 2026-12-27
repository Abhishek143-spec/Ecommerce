const mongoose = require('mongoose');
const Order = require('../models/Order');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const Coupon = require('../models/Coupon');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { evaluateCoupon } = require('./couponController');
const {
  sendOrderConfirmationEmail,
  sendOrderStatusEmail,
} = require('../services/emailService');
const User = require('../models/User');

const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const PHONE_REGEX = /^[6-9]\d{9}$/;
const PINCODE_REGEX = /^[1-9]\d{5}$/;

const PAYMENT_METHODS = new Set(['COD', 'UPI', 'Card', 'NetBanking']);
const PAYMENT_STATUSES = new Set(['Pending', 'Paid', 'Failed', 'Refunded']);
const ORDER_STATUSES = new Set(['Placed', 'Processing', 'Shipped', 'Delivered', 'Cancelled']);
const CUSTOMER_CANCELLABLE_STATUSES = ['Placed', 'Processing'];
const ADMIN_CANCELLABLE_STATUSES = ['Placed', 'Processing', 'Shipped'];

const FREE_SHIPPING_THRESHOLD = 999;
const SHIPPING_FEE = 79;

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const normalizeShippingAddress = (input, fallbackUser) => {
  if (!input || typeof input !== 'object') {
    throw new ApiError(400, 'Shipping address is required.');
  }

  const fullName = String(input.fullName || input.name || fallbackUser?.name || '').trim();
  const email = String(input.email || fallbackUser?.email || '').trim().toLowerCase();
  const phone = String(input.phone || fallbackUser?.phone || '').trim();
  const address = String(input.address || '').trim();
  const city = String(input.city || '').trim();
  const state = String(input.state || '').trim();
  const pincode = String(input.pincode || '').trim();

  if (!fullName || fullName.length < 2) {
    throw new ApiError(400, 'Recipient full name is required (minimum 2 characters).');
  }
  if (email && !EMAIL_REGEX.test(email)) {
    throw new ApiError(400, 'Please enter a valid email address.');
  }
  if (!phone || !PHONE_REGEX.test(phone)) {
    throw new ApiError(400, 'Please enter a valid 10-digit Indian mobile number.');
  }
  if (!address || address.length < 4) {
    throw new ApiError(400, 'Please enter a complete street address.');
  }
  if (!city) {
    throw new ApiError(400, 'City is required.');
  }
  if (!state) {
    throw new ApiError(400, 'State is required.');
  }
  if (!pincode || !PINCODE_REGEX.test(pincode)) {
    throw new ApiError(400, 'Please enter a valid 6-digit Indian pincode.');
  }

  return { fullName, email, phone, address, city, state, pincode };
};

const normalizePaymentMethod = (raw) => {
  const value = String(raw || 'COD').trim();
  if (/^cash on delivery$/i.test(value) || value.toUpperCase() === 'COD') return 'COD';
  if (/^upi/i.test(value)) return 'UPI';
  if (/^card/i.test(value)) return 'Card';
  if (/^netbanking$/i.test(value)) return 'NetBanking';
  if (PAYMENT_METHODS.has(value)) return value;
  throw new ApiError(400, 'paymentMethod must be one of: COD, UPI, Card, NetBanking.');
};

const restoreOrderStockAndCoupon = async (order, session) => {
  for (const item of order.orderItems) {
    await Product.updateOne(
      {
        _id: item.productId,
        stock: {
          $elemMatch: {
            size: item.selectedSize,
            color: new RegExp(`^${escapeRegex(item.selectedColor)}$`, 'i'),
          },
        },
      },
      { $inc: { 'stock.$.quantity': item.quantity } },
      { session }
    );
  }

  if (order.couponId) {
    await Coupon.updateOne(
      { _id: order.couponId, usedCount: { $gt: 0 } },
      { $inc: { usedCount: -1 } },
      { session }
    );

    const decRes = await Coupon.updateOne(
      {
        _id: order.couponId,
        usedBy: { $elemMatch: { userId: order.userId, count: { $gt: 0 } } },
      },
      { $inc: { 'usedBy.$.count': -1 } },
      { session }
    );

    if (decRes.modifiedCount > 0) {
      await Coupon.updateOne(
        { _id: order.couponId },
        { $pull: { usedBy: { userId: order.userId, count: { $lte: 0 } } } },
        { session }
      );
    }
  }
};

/**
 * POST /api/orders (Customer / authenticated)
 * Creates an order atomically from the logged-in customer's MongoDB cart.
 * Uses a MongoDB transaction so stock deduction, coupon usage increment, order creation,
 * and cart clearing all succeed or roll back together.
 */
const createOrder = asyncHandler(async (req, res) => {
  const shippingAddress = normalizeShippingAddress(
    req.body?.shippingAddress || req.body?.address,
    req.user
  );
  const paymentMethod = normalizePaymentMethod(req.body?.paymentMethod || req.body?.payment);
  const couponCode = req.body?.couponCode ? String(req.body.couponCode).trim().toUpperCase() : '';
  const rawKey = req.headers['idempotency-key'] || req.body?.idempotencyKey;
  const idempotencyKey = rawKey ? String(rawKey).trim().slice(0, 100) : null;

  // Fast duplicate-order prevention before opening transaction
  if (idempotencyKey) {
    const existingOrder = await Order.findOne({
      userId: req.user._id,
      idempotencyKey,
    });
    if (existingOrder) {
      return res.status(200).json({
        success: true,
        duplicate: true,
        message: 'Order was already placed.',
        order: existingOrder,
      });
    }
  }

  const session = await mongoose.startSession();
  let createdOrder = null;

  try {
    await session.withTransaction(async () => {
      // 1. Load customer's cart inside transaction
      const cart = await Cart.findOne({ userId: req.user._id }).session(session);
      if (!cart || !Array.isArray(cart.products) || cart.products.length === 0) {
        throw new ApiError(400, 'Your cart is empty. Add items before placing an order.');
      }

      // 2. Atomically validate & deduct stock for every cart item from MongoDB
      const orderItems = [];
      let subtotal = 0;

      for (const item of cart.products) {
        const updatedProduct = await Product.findOneAndUpdate(
          {
            _id: item.productId,
            isActive: true,
            stock: {
              $elemMatch: {
                size: item.selectedSize,
                color: new RegExp(`^${escapeRegex(item.selectedColor)}$`, 'i'),
                quantity: { $gte: item.quantity },
              },
            },
          },
          { $inc: { 'stock.$.quantity': -item.quantity } },
          { returnDocument: 'after', session }
        );

        if (!updatedProduct) {
          const checkProduct = await Product.findById(item.productId)
            .select('name isActive stock')
            .session(session)
            .lean();

          if (!checkProduct) {
            throw new ApiError(400, 'One or more products in your cart no longer exist.');
          }
          if (!checkProduct.isActive) {
            throw new ApiError(400, `"${checkProduct.name}" is currently unavailable.`);
          }

          const variant = (checkProduct.stock || []).find(
            (s) =>
              s.size === item.selectedSize &&
              String(s.color || '').trim().toLowerCase() ===
                String(item.selectedColor || '').trim().toLowerCase()
          );
          const avail = variant ? variant.quantity : 0;
          throw new ApiError(
            400,
            avail > 0
              ? `Insufficient stock for "${checkProduct.name}" (${item.selectedSize} / ${item.selectedColor}). Only ${avail} left.`
              : `"${checkProduct.name}" (${item.selectedSize} / ${item.selectedColor}) is out of stock.`
          );
        }

        const matchedVariant = (updatedProduct.stock || []).find(
          (s) =>
            s.size === item.selectedSize &&
            String(s.color || '').trim().toLowerCase() ===
              String(item.selectedColor || '').trim().toLowerCase()
        );

        // Always compute unit price from authoritative MongoDB product document
        const unitPrice =
          updatedProduct.discountPrice !== null && updatedProduct.discountPrice !== undefined
            ? updatedProduct.discountPrice
            : updatedProduct.price;

        const firstImage =
          Array.isArray(updatedProduct.images) && updatedProduct.images.length > 0
            ? updatedProduct.images[0].url || ''
            : '';

        subtotal += unitPrice * item.quantity;

        orderItems.push({
          productId: updatedProduct._id,
          name: updatedProduct.name,
          image: firstImage,
          selectedSize: item.selectedSize,
          selectedColor: matchedVariant ? matchedVariant.color : item.selectedColor,
          quantity: item.quantity,
          price: unitPrice,
        });
      }

      // 3. Revalidate coupon & atomically increment usage counters inside transaction
      let appliedCouponId = null;
      let appliedCouponCode = null;
      let discountAmount = 0;

      if (couponCode) {
        const coupon = await Coupon.findOne({ code: couponCode })
          .select('+usedBy')
          .session(session);

        const evaluated = evaluateCoupon(coupon, subtotal, req.user._id);
        appliedCouponId = coupon._id;
        appliedCouponCode = evaluated.coupon.code;
        discountAmount = evaluated.discountAmount;

        const existingUserEntry = (coupon.usedBy || []).find(
          (entry) => String(entry.userId) === String(req.user._id)
        );

        const globalLimitCond =
          coupon.usageLimit !== null && coupon.usageLimit !== undefined
            ? { usedCount: { $lt: coupon.usageLimit } }
            : {};

        let couponUpdate;
        if (existingUserEntry) {
          const perUserCond =
            coupon.perUserLimit !== null && coupon.perUserLimit !== undefined
              ? { userId: req.user._id, count: { $lt: coupon.perUserLimit } }
              : { userId: req.user._id };

          couponUpdate = await Coupon.findOneAndUpdate(
            {
              _id: coupon._id,
              isActive: true,
              expiryDate: { $gte: new Date() },
              ...globalLimitCond,
              usedBy: { $elemMatch: perUserCond },
            },
            {
              $inc: {
                usedCount: 1,
                'usedBy.$.count': 1,
              },
            },
            { returnDocument: 'after', session }
          );
        } else {
          couponUpdate = await Coupon.findOneAndUpdate(
            {
              _id: coupon._id,
              isActive: true,
              expiryDate: { $gte: new Date() },
              ...globalLimitCond,
              'usedBy.userId': { $ne: req.user._id },
            },
            {
              $inc: { usedCount: 1 },
              $push: { usedBy: { userId: req.user._id, count: 1 } },
            },
            { returnDocument: 'after', session }
          );
        }

        if (!couponUpdate) {
          throw new ApiError(
            400,
            'This coupon is no longer available or has reached its usage limit.'
          );
        }
      }

      // 4. Recalculate authoritative final totals (never trust frontend amounts)
      const shippingAmount = subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
      const totalAmount = Math.max(0, subtotal - discountAmount + shippingAmount);

      // 5. Create Order (paymentStatus is always 'Pending' until a real payment gateway phase)
      const [orderDoc] = await Order.create(
        [
          {
            userId: req.user._id,
            orderItems,
            shippingAddress,
            couponId: appliedCouponId,
            couponCode: appliedCouponCode,
            idempotencyKey,
            subtotal,
            discountAmount,
            shippingAmount,
            totalAmount,
            paymentMethod,
            paymentStatus: 'Pending',
            orderStatus: 'Placed',
          },
        ],
        { session }
      );

      // 6. Clear customer's cart atomically inside the same transaction
      await Cart.updateOne(
        { _id: cart._id },
        { $set: { products: [] } },
        { session }
      );

      createdOrder = orderDoc;
    });
  } catch (err) {
    // Handle simultaneous duplicate idempotencyKey race gracefully
    if (err.code === 11000 && idempotencyKey) {
      const existingOrder = await Order.findOne({
        userId: req.user._id,
        idempotencyKey,
      });
      if (existingOrder) {
        return res.status(200).json({
          success: true,
          duplicate: true,
          message: 'Order was already placed.',
          order: existingOrder,
        });
      }
    }
    throw err;
  } finally {
    await session.endSession();
  }

  // Send order confirmation strictly after transaction commits, to the verified DB user email
  sendOrderConfirmationEmail(createdOrder, req.user.email).catch(() => {});

  res.status(201).json({
    success: true,
    duplicate: false,
    message: 'Order placed successfully.',
    order: createdOrder,
  });
});

/**
 * GET /api/orders/my-orders (Customer / authenticated)
 */
const getMyOrders = asyncHandler(async (req, res) => {
  const filter = { userId: req.user._id };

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
    count: orders.length,
    total,
    page,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    orders,
  });
});

/**
 * GET /api/orders/:id (Owner customer OR Admin)
 */
const getOrderById = asyncHandler(async (req, res) => {
  const { id } = req.params;

  let order;
  if (mongoose.isValidObjectId(id)) {
    order = await Order.findById(id).populate('userId', 'name email phone');
  } else {
    order = await Order.findOne({ orderNumber: String(id).trim().toUpperCase() }).populate(
      'userId',
      'name email phone'
    );
  }

  if (!order) {
    throw new ApiError(404, 'Order not found.');
  }

  const ownerId = order.userId && order.userId._id ? order.userId._id : order.userId;
  const isOwner = String(ownerId) === String(req.user._id);
  const isAdmin = req.user.role === 'admin';

  if (!isOwner && !isAdmin) {
    throw new ApiError(403, 'Access denied. You can only view your own orders.');
  }

  res.status(200).json({
    success: true,
    order,
  });
});

/**
 * POST / PATCH /api/orders/:id/cancel (Owner customer)
 * Restores stock and rolls back coupon usage atomically.
 */
const cancelOrder = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid order ID.');
  }

  const existing = await Order.findById(id);
  if (!existing) {
    throw new ApiError(404, 'Order not found.');
  }

  const isOwner = String(existing.userId) === String(req.user._id);
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin) {
    throw new ApiError(403, 'Access denied. You can only cancel your own orders.');
  }

  const allowedStatuses = isAdmin ? ADMIN_CANCELLABLE_STATUSES : CUSTOMER_CANCELLABLE_STATUSES;
  if (existing.orderStatus === 'Cancelled') {
    throw new ApiError(400, 'This order is already cancelled.');
  }
  if (!allowedStatuses.includes(existing.orderStatus)) {
    throw new ApiError(
      400,
      `Orders with status "${existing.orderStatus}" cannot be cancelled.`
    );
  }

  const previousStatus = existing.orderStatus;
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  const session = await mongoose.startSession();
  let updatedOrder = null;

  try {
    await session.withTransaction(async () => {
      updatedOrder = await Order.findOneAndUpdate(
        {
          _id: id,
          orderStatus: { $in: allowedStatuses },
          stockRestored: false,
        },
        {
          $set: {
            orderStatus: 'Cancelled',
            cancelledAt: new Date(),
            cancellationReason: reason,
            stockRestored: true,
          },
        },
        { returnDocument: 'after', session }
      );

      if (!updatedOrder) {
        throw new ApiError(400, 'This order can no longer be cancelled.');
      }

      await restoreOrderStockAndCoupon(updatedOrder, session);
    });
  } finally {
    await session.endSession();
  }

  // Send cancellation notification to the order owner's stored DB email
  const ownerEmail = isOwner
    ? req.user.email
    : (await User.findById(updatedOrder.userId).select('email').lean())?.email;
  if (ownerEmail) {
    sendOrderStatusEmail(updatedOrder, ownerEmail, previousStatus).catch(() => {});
  }

  res.status(200).json({
    success: true,
    message: 'Order cancelled and stock restored.',
    order: updatedOrder,
  });
});

/**
 * GET /api/orders (Admin only)
 */
const getAllOrders = asyncHandler(async (req, res) => {
  const filter = {};

  if (req.query.status && ORDER_STATUSES.has(req.query.status)) {
    filter.orderStatus = req.query.status;
  }

  if (req.query.paymentStatus && PAYMENT_STATUSES.has(req.query.paymentStatus)) {
    filter.paymentStatus = req.query.paymentStatus;
  }

  const q = String(req.query.q || '').trim();
  if (q) {
    const regex = new RegExp(escapeRegex(q), 'i');
    filter.$or = [
      { orderNumber: regex },
      { 'shippingAddress.fullName': regex },
      { 'shippingAddress.email': regex },
      { 'shippingAddress.phone': regex },
    ];
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const skip = (page - 1) * limit;

  const [total, orders] = await Promise.all([
    Order.countDocuments(filter),
    Order.find(filter)
      .populate('userId', 'name email phone')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
  ]);

  res.status(200).json({
    success: true,
    count: orders.length,
    total,
    page,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    orders,
  });
});

/**
 * PATCH / PUT /api/orders/:id/status (Admin only)
 * Restores stock & coupon usage atomically when transitioning into Cancelled.
 */
const updateOrderStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid order ID.');
  }

  const nextStatus = req.body?.orderStatus ?? req.body?.status;
  const nextPaymentStatus = req.body?.paymentStatus;

  if (nextStatus !== undefined && !ORDER_STATUSES.has(nextStatus)) {
    throw new ApiError(
      400,
      'orderStatus must be one of: Placed, Processing, Shipped, Delivered, Cancelled.'
    );
  }
  if (nextPaymentStatus !== undefined && !PAYMENT_STATUSES.has(nextPaymentStatus)) {
    throw new ApiError(
      400,
      'paymentStatus must be one of: Pending, Paid, Failed, Refunded.'
    );
  }
  if (nextStatus === undefined && nextPaymentStatus === undefined) {
    throw new ApiError(400, 'Provide orderStatus and/or paymentStatus to update.');
  }

  const existing = await Order.findById(id);
  if (!existing) {
    throw new ApiError(404, 'Order not found.');
  }

  const previousStatus = existing.orderStatus;

  if (nextStatus === 'Cancelled') {
    if (existing.orderStatus === 'Cancelled') {
      throw new ApiError(400, 'This order is already cancelled.');
    }
    if (existing.orderStatus === 'Delivered') {
      throw new ApiError(400, 'Delivered orders cannot be cancelled.');
    }

    const reason = String(req.body?.reason || '').trim().slice(0, 300);
    const session = await mongoose.startSession();
    let updatedOrder = null;

    try {
      await session.withTransaction(async () => {
        const updateSet = {
          orderStatus: 'Cancelled',
          cancelledAt: new Date(),
          cancellationReason: reason,
          stockRestored: true,
        };
        if (nextPaymentStatus !== undefined) {
          updateSet.paymentStatus = nextPaymentStatus;
        }

        updatedOrder = await Order.findOneAndUpdate(
          {
            _id: id,
            orderStatus: { $nin: ['Cancelled', 'Delivered'] },
            stockRestored: false,
          },
          { $set: updateSet },
          { returnDocument: 'after', session }
        );

        if (!updatedOrder) {
          throw new ApiError(400, 'This order can no longer be cancelled.');
        }

        await restoreOrderStockAndCoupon(updatedOrder, session);
      });
    } finally {
      await session.endSession();
    }

    await updatedOrder.populate('userId', 'name email phone');
    if (updatedOrder.userId?.email) {
      sendOrderStatusEmail(updatedOrder, updatedOrder.userId.email, previousStatus).catch(() => {});
    }

    return res.status(200).json({
      success: true,
      message: 'Order cancelled and stock restored.',
      order: updatedOrder,
    });
  }

  if (nextStatus !== undefined) {
    if (existing.orderStatus === 'Cancelled') {
      throw new ApiError(400, 'Cannot change status of a cancelled order.');
    }
    if (existing.orderStatus === 'Delivered' && nextStatus !== 'Delivered') {
      throw new ApiError(400, 'Cannot revert a delivered order.');
    }
    existing.orderStatus = nextStatus;
  }

  if (nextPaymentStatus !== undefined) {
    existing.paymentStatus = nextPaymentStatus;
  }

  await existing.save();
  await existing.populate('userId', 'name email phone');

  // Notify ONLY when orderStatus actually changed (prevents duplicate emails)
  if (nextStatus !== undefined && previousStatus !== existing.orderStatus && existing.userId?.email) {
    sendOrderStatusEmail(existing, existing.userId.email, previousStatus).catch(() => {});
  }

  res.status(200).json({
    success: true,
    message: 'Order updated successfully.',
    order: existing,
  });
});

/**
 * GET /api/orders/stats (Admin only)
 * Computes total sales, order counts, last-6-month revenue & 6 recent orders directly in MongoDB.
 */
const getOrderStats = asyncHandler(async (_req, res) => {
  const now = new Date();
  const sixMonthsAgo = new Date(now.getFullYear(), now.getMonth() - 5, 1);

  const [summaryRows, monthlyRows, recentOrders] = await Promise.all([
    Order.aggregate([
      {
        $group: {
          _id: null,
          totalOrders: { $sum: 1 },
          cancelledOrders: {
            $sum: { $cond: [{ $eq: ['$orderStatus', 'Cancelled'] }, 1, 0] },
          },
          totalSales: {
            $sum: {
              $cond: [{ $ne: ['$orderStatus', 'Cancelled'] }, '$totalAmount', 0],
            },
          },
        },
      },
    ]),
    Order.aggregate([
      {
        $match: {
          createdAt: { $gte: sixMonthsAgo },
          orderStatus: { $ne: 'Cancelled' },
        },
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' },
          },
          total: { $sum: '$totalAmount' },
        },
      },
    ]),
    Order.find({})
      .populate('userId', 'name email')
      .sort({ createdAt: -1 })
      .limit(6)
      .lean(),
  ]);

  const summary = summaryRows[0] || { totalOrders: 0, cancelledOrders: 0, totalSales: 0 };
  const monthMap = new Map();
  for (const row of monthlyRows) {
    const key = `${row._id.year}-${String(row._id.month).padStart(2, '0')}`;
    monthMap.set(key, row.total || 0);
  }

  const monthlyRevenue = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    return {
      key,
      label: d.toLocaleString('en-IN', { month: 'short' }),
      total: monthMap.get(key) || 0,
    };
  });

  res.status(200).json({
    success: true,
    stats: {
      totalOrders: summary.totalOrders,
      cancelledOrders: summary.cancelledOrders,
      totalSales: summary.totalSales,
      monthlyRevenue,
      recentOrders,
    },
  });
});

module.exports = {
  createOrder,
  getMyOrders,
  getOrderById,
  cancelOrder,
  getAllOrders,
  getOrderStats,
  updateOrderStatus,
};
