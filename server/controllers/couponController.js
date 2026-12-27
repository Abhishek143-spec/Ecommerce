const mongoose = require('mongoose');
const Coupon = require('../models/Coupon');
const Cart = require('../models/Cart');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const CODE_REGEX = /^[A-Z0-9_-]{3,30}$/;
const FREE_SHIPPING_THRESHOLD = 999;
const SHIPPING_FEE = 79;

const parseBoolean = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true' || v === '1' || v === 'on') return true;
    if (v === 'false' || v === '0' || v === 'off') return false;
  }
  return undefined;
};

const parseNullablePositiveInt = (value, fieldName) => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const num = Number(value);
  if (!Number.isInteger(num) || num < 1) {
    throw new ApiError(400, `${fieldName} must be a positive integer or empty for unlimited.`);
  }
  return num;
};

const parseNullableNonNegativeNumber = (value, fieldName) => {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const num = Number(value);
  if (Number.isNaN(num) || num < 0) {
    throw new ApiError(400, `${fieldName} must be a non-negative number.`);
  }
  return num;
};

const parseExpiryDate = (value) => {
  const raw = String(value || '').trim();
  if (!raw) {
    throw new ApiError(400, 'Expiry date is required.');
  }
  // If admin submits a date-only string (YYYY-MM-DD), treat it as valid through end of that day UTC
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T23:59:59.999Z` : raw;
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiError(400, 'Please provide a valid expiry date.');
  }
  return parsed;
};

const findCouponByIdOrCode = async (idOrCode, includeUsedBy = false) => {
  let query;
  if (mongoose.isValidObjectId(idOrCode)) {
    query = Coupon.findById(idOrCode);
  } else {
    query = Coupon.findOne({ code: String(idOrCode).trim().toUpperCase() });
  }
  if (includeUsedBy) query = query.select('+usedBy');
  return query;
};

/**
 * Reusable server-side coupon evaluation & discount math helper.
 * Used by POST /api/coupons/validate and ready for Phase 7 Orders checkout.
 */
const evaluateCoupon = (coupon, subtotal, userId = null) => {
  if (!coupon) {
    throw new ApiError(404, 'That coupon code does not exist.');
  }

  if (!coupon.isActive) {
    throw new ApiError(400, 'This coupon is currently inactive.');
  }

  if (new Date(coupon.expiryDate).getTime() < Date.now()) {
    throw new ApiError(400, 'This coupon has expired.');
  }

  if (coupon.usageLimit !== null && coupon.usageLimit !== undefined && coupon.usedCount >= coupon.usageLimit) {
    throw new ApiError(400, 'This coupon has reached its maximum usage limit.');
  }

  if (userId && coupon.perUserLimit !== null && coupon.perUserLimit !== undefined) {
    const usedEntry = (coupon.usedBy || []).find((entry) => String(entry.userId) === String(userId));
    if (usedEntry && usedEntry.count >= coupon.perUserLimit) {
      throw new ApiError(400, 'You have already used this coupon the maximum number of times.');
    }
  }

  const safeSubtotal = Number(subtotal) || 0;
  if (safeSubtotal <= 0) {
    throw new ApiError(400, 'Your cart is empty. Add items before applying a coupon.');
  }

  if (safeSubtotal < (coupon.minOrderAmount || 0)) {
    throw new ApiError(
      400,
      `Add items worth at least ₹${coupon.minOrderAmount} to use this coupon.`
    );
  }

  let discountAmount =
    coupon.discountType === 'percent'
      ? Math.round((safeSubtotal * coupon.discount) / 100)
      : Math.round(coupon.discount);

  if (
    coupon.maxDiscountAmount !== null &&
    coupon.maxDiscountAmount !== undefined &&
    discountAmount > coupon.maxDiscountAmount
  ) {
    discountAmount = Math.round(coupon.maxDiscountAmount);
  }

  discountAmount = Math.max(0, Math.min(discountAmount, safeSubtotal));

  const shipping =
    safeSubtotal === 0 || safeSubtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  const total = Math.max(0, safeSubtotal - discountAmount + shipping);

  return {
    coupon: {
      id: String(coupon._id),
      code: coupon.code,
      description: coupon.description || '',
      discountType: coupon.discountType,
      discount: coupon.discount,
      minOrderAmount: coupon.minOrderAmount,
      maxDiscountAmount: coupon.maxDiscountAmount,
      expiryDate: coupon.expiryDate,
    },
    subtotal: safeSubtotal,
    discountAmount,
    shipping,
    total,
  };
};

/**
 * Computes the logged-in customer's live cart subtotal directly from MongoDB Product prices.
 * Never trusts client-provided subtotal or discount values.
 */
const computeCustomerCartSubtotal = async (userId) => {
  const cart = await Cart.findOne({ userId }).populate({
    path: 'products.productId',
    select: 'price discountPrice stock isActive',
  });

  if (!cart || !Array.isArray(cart.products) || cart.products.length === 0) {
    return 0;
  }

  let subtotal = 0;

  for (const item of cart.products) {
    const product = item.productId;
    if (!product || !product.isActive) continue;

    const variant = (product.stock || []).find(
      (entry) =>
        entry.size === item.selectedSize &&
        String(entry.color || '').trim().toLowerCase() ===
          String(item.selectedColor || '').trim().toLowerCase()
    );

    const availableStock = variant ? variant.quantity : 0;
    const effectiveQty = availableStock > 0 ? Math.min(item.quantity, availableStock) : 0;
    if (effectiveQty <= 0) continue;

    const unitPrice =
      product.discountPrice !== null && product.discountPrice !== undefined
        ? product.discountPrice
        : product.price;
    subtotal += unitPrice * effectiveQty;
  }

  return subtotal;
};

/**
 * POST /api/coupons/validate (Customer / authenticated)
 * Body: { code }
 * Always computes subtotal from the logged-in customer's live MongoDB cart.
 */
const validateCoupon = asyncHandler(async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  if (!code) {
    throw new ApiError(400, 'Please enter a coupon code.');
  }

  const subtotal = await computeCustomerCartSubtotal(req.user._id);
  if (subtotal <= 0) {
    throw new ApiError(400, 'Your cart is empty. Add items before applying a coupon.');
  }

  const coupon = await Coupon.findOne({ code }).select('+usedBy');
  const result = evaluateCoupon(coupon, subtotal, req.user._id);

  res.status(200).json({
    success: true,
    message: `Coupon ${result.coupon.code} applied successfully.`,
    ...result,
  });
});

/**
 * GET /api/coupons (Admin only)
 */
const getCoupons = asyncHandler(async (req, res) => {
  const filter = {};
  const q = String(req.query.q || '').trim().toUpperCase();
  if (q) {
    filter.code = { $regex: q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  }

  if (req.query.isActive !== undefined && req.query.isActive !== '') {
    const parsed = parseBoolean(req.query.isActive);
    if (parsed !== undefined) filter.isActive = parsed;
  }

  const coupons = await Coupon.find(filter).sort({ createdAt: -1 });
  const now = Date.now();

  const formatted = coupons.map((c) => {
    const obj = c.toJSON();
    obj.isExpired = new Date(c.expiryDate).getTime() < now;
    obj.isExhausted = c.usageLimit !== null && c.usedCount >= c.usageLimit;
    return obj;
  });

  res.status(200).json({
    success: true,
    count: formatted.length,
    coupons: formatted,
  });
});

/**
 * GET /api/coupons/:id (Admin only)
 */
const getCouponById = asyncHandler(async (req, res) => {
  const coupon = await findCouponByIdOrCode(req.params.id, false);
  if (!coupon) {
    throw new ApiError(404, 'Coupon not found.');
  }

  const obj = coupon.toJSON();
  obj.isExpired = new Date(coupon.expiryDate).getTime() < Date.now();
  obj.isExhausted = coupon.usageLimit !== null && coupon.usedCount >= coupon.usageLimit;

  res.status(200).json({
    success: true,
    coupon: obj,
  });
});

/**
 * POST /api/coupons (Admin only)
 */
const createCoupon = asyncHandler(async (req, res) => {
  const code = String(req.body?.code || '').trim().toUpperCase();
  const description = String(req.body?.description || '').trim();
  const discountType = String(req.body?.discountType || 'percent').trim().toLowerCase();
  const discount = Number(req.body?.discount);

  if (!code || !CODE_REGEX.test(code)) {
    throw new ApiError(
      400,
      'Coupon code must be 3–30 characters using only letters, numbers, hyphens, or underscores.'
    );
  }

  if (!['percent', 'flat'].includes(discountType)) {
    throw new ApiError(400, 'discountType must be either "percent" or "flat".');
  }

  if (Number.isNaN(discount) || discount <= 0) {
    throw new ApiError(400, 'Discount value must be greater than 0.');
  }

  if (discountType === 'percent' && discount > 100) {
    throw new ApiError(400, 'Percentage discount cannot exceed 100%.');
  }

  const minOrderAmount = parseNullableNonNegativeNumber(req.body?.minOrderAmount, 'minOrderAmount');
  const maxDiscountAmount = parseNullableNonNegativeNumber(
    req.body?.maxDiscountAmount,
    'maxDiscountAmount'
  );
  const expiryDate = parseExpiryDate(req.body?.expiryDate);
  const usageLimit = parseNullablePositiveInt(req.body?.usageLimit, 'usageLimit');
  const perUserLimit = parseNullablePositiveInt(req.body?.perUserLimit, 'perUserLimit');
  const isActive = parseBoolean(req.body?.isActive);

  const existing = await Coupon.findOne({ code }).lean();
  if (existing) {
    throw new ApiError(409, `Coupon code "${code}" already exists.`);
  }

  const coupon = await Coupon.create({
    code,
    description,
    discountType,
    discount,
    minOrderAmount: minOrderAmount ?? 0,
    maxDiscountAmount: maxDiscountAmount ?? null,
    expiryDate,
    usageLimit: usageLimit ?? null,
    perUserLimit: perUserLimit !== undefined ? perUserLimit : 1,
    isActive: isActive !== undefined ? isActive : true,
  });

  res.status(201).json({
    success: true,
    message: 'Coupon created successfully.',
    coupon: coupon.toJSON(),
  });
});

/**
 * PATCH / PUT /api/coupons/:id (Admin only)
 */
const updateCoupon = asyncHandler(async (req, res) => {
  const coupon = await findCouponByIdOrCode(req.params.id, false);
  if (!coupon) {
    throw new ApiError(404, 'Coupon not found.');
  }

  if (req.body?.code !== undefined) {
    const code = String(req.body.code || '').trim().toUpperCase();
    if (!CODE_REGEX.test(code)) {
      throw new ApiError(
        400,
        'Coupon code must be 3–30 characters using only letters, numbers, hyphens, or underscores.'
      );
    }
    const duplicate = await Coupon.findOne({ code, _id: { $ne: coupon._id } }).lean();
    if (duplicate) {
      throw new ApiError(409, `Coupon code "${code}" already exists.`);
    }
    coupon.code = code;
  }

  if (req.body?.description !== undefined) {
    coupon.description = String(req.body.description || '').trim();
  }

  if (req.body?.discountType !== undefined) {
    const discountType = String(req.body.discountType || '').trim().toLowerCase();
    if (!['percent', 'flat'].includes(discountType)) {
      throw new ApiError(400, 'discountType must be either "percent" or "flat".');
    }
    coupon.discountType = discountType;
  }

  if (req.body?.discount !== undefined) {
    const discount = Number(req.body.discount);
    if (Number.isNaN(discount) || discount <= 0) {
      throw new ApiError(400, 'Discount value must be greater than 0.');
    }
    coupon.discount = discount;
  }

  if (coupon.discountType === 'percent' && coupon.discount > 100) {
    throw new ApiError(400, 'Percentage discount cannot exceed 100%.');
  }

  if (req.body?.minOrderAmount !== undefined) {
    const min = parseNullableNonNegativeNumber(req.body.minOrderAmount, 'minOrderAmount');
    coupon.minOrderAmount = min ?? 0;
  }

  if (req.body?.maxDiscountAmount !== undefined) {
    coupon.maxDiscountAmount = parseNullableNonNegativeNumber(
      req.body.maxDiscountAmount,
      'maxDiscountAmount'
    );
  }

  if (req.body?.expiryDate !== undefined) {
    coupon.expiryDate = parseExpiryDate(req.body.expiryDate);
  }

  if (req.body?.usageLimit !== undefined) {
    coupon.usageLimit = parseNullablePositiveInt(req.body.usageLimit, 'usageLimit');
  }

  if (req.body?.perUserLimit !== undefined) {
    coupon.perUserLimit = parseNullablePositiveInt(req.body.perUserLimit, 'perUserLimit');
  }

  if (req.body?.isActive !== undefined) {
    const isActive = parseBoolean(req.body.isActive);
    if (isActive === undefined) {
      throw new ApiError(400, 'isActive must be a boolean.');
    }
    coupon.isActive = isActive;
  }

  await coupon.save();

  res.status(200).json({
    success: true,
    message: 'Coupon updated successfully.',
    coupon: coupon.toJSON(),
  });
});

/**
 * PATCH /api/coupons/:id/status (Admin only)
 */
const updateCouponStatus = asyncHandler(async (req, res) => {
  const coupon = await findCouponByIdOrCode(req.params.id, false);
  if (!coupon) {
    throw new ApiError(404, 'Coupon not found.');
  }

  const isActive = parseBoolean(req.body?.isActive);
  if (isActive === undefined) {
    throw new ApiError(400, 'isActive must be a boolean.');
  }

  coupon.isActive = isActive;
  await coupon.save();

  res.status(200).json({
    success: true,
    message: `Coupon ${isActive ? 'activated' : 'deactivated'} successfully.`,
    coupon: coupon.toJSON(),
  });
});

/**
 * DELETE /api/coupons/:id (Admin only)
 */
const deleteCoupon = asyncHandler(async (req, res) => {
  const coupon = await findCouponByIdOrCode(req.params.id, false);
  if (!coupon) {
    throw new ApiError(404, 'Coupon not found.');
  }

  await Coupon.deleteOne({ _id: coupon._id });

  res.status(200).json({
    success: true,
    message: 'Coupon deleted successfully.',
  });
});

module.exports = {
  evaluateCoupon,
  computeCustomerCartSubtotal,
  validateCoupon,
  getCoupons,
  getCouponById,
  createCoupon,
  updateCoupon,
  updateCouponStatus,
  deleteCoupon,
};
