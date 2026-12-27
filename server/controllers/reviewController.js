const mongoose = require('mongoose');
const Review = require('../models/Review');
const Product = require('../models/Product');
const Order = require('../models/Order');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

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
 * Recalculates Product.rating (rounded to 1 decimal) and Product.numReviews
 * strictly from approved reviews in MongoDB.
 */
const recalculateProductRating = async (productId) => {
  const objectId = new mongoose.Types.ObjectId(productId);
  const stats = await Review.aggregate([
    { $match: { productId: objectId, isApproved: true } },
    {
      $group: {
        _id: '$productId',
        averageRating: { $avg: '$rating' },
        reviewCount: { $sum: 1 },
      },
    },
  ]);

  const rating = stats.length ? Math.round(stats[0].averageRating * 10) / 10 : 0;
  const numReviews = stats.length ? stats[0].reviewCount : 0;

  await Product.updateOne(
    { _id: objectId },
    { $set: { rating, numReviews } }
  );

  return { rating, numReviews };
};

const getRatingDistribution = async (productId) => {
  const objectId = new mongoose.Types.ObjectId(productId);
  const rows = await Review.aggregate([
    { $match: { productId: objectId, isApproved: true } },
    { $group: { _id: '$rating', count: { $sum: 1 } } },
  ]);

  const distribution = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const row of rows) {
    if (row._id >= 1 && row._id <= 5) {
      distribution[row._id] = row.count;
    }
  }
  return distribution;
};

/**
 * Finds all non-cancelled orders by this user containing the product,
 * excluding orders already reviewed for this product.
 */
const getEligibleOrdersForReview = async (userId, productId) => {
  const orders = await Order.find({
    userId,
    orderStatus: { $ne: 'Cancelled' },
    'orderItems.productId': productId,
  })
    .select('_id orderNumber orderStatus createdAt')
    .sort({ createdAt: -1 })
    .lean();

  if (!orders.length) return [];

  const existingReviews = await Review.find({
    userId,
    productId,
    orderId: { $in: orders.map((o) => o._id) },
  })
    .select('orderId')
    .lean();

  const reviewedOrderIds = new Set(existingReviews.map((r) => String(r.orderId)));
  return orders.filter((o) => !reviewedOrderIds.has(String(o._id)));
};

/**
 * GET /api/reviews/product/:productId (Public, optionalAuth for eligibility check)
 */
const getProductReviews = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, 'Invalid product ID.');
  }

  const product = await Product.findById(productId).select('rating numReviews isActive').lean();
  if (!product) {
    throw new ApiError(404, 'Product not found.');
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
  const skip = (page - 1) * limit;

  const filter = { productId, isApproved: true };
  const [total, reviews, distribution] = await Promise.all([
    Review.countDocuments(filter),
    Review.find(filter)
      .populate('userId', 'name') // public display name only (never email/phone)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    getRatingDistribution(productId),
  ]);

  let canReview = false;
  let eligibleOrders = [];
  let myReviews = [];

  if (req.user) {
    eligibleOrders = await getEligibleOrdersForReview(req.user._id, productId);
    canReview = eligibleOrders.length > 0;
    myReviews = await Review.find({ userId: req.user._id, productId })
      .populate('orderId', 'orderNumber')
      .sort({ createdAt: -1 })
      .lean();
  }

  const formatted = reviews.map((r) => ({
    _id: r._id,
    productId: r.productId,
    orderId: r.orderId,
    rating: r.rating,
    comment: r.comment,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
    reviewerName: r.userId?.name || 'Verified Customer',
    isOwner: Boolean(req.user && r.userId && String(r.userId._id) === String(req.user._id)),
    verifiedPurchase: true,
  }));

  res.status(200).json({
    success: true,
    summary: {
      averageRating: product.rating || 0,
      totalReviews: product.numReviews || 0,
      distribution,
    },
    pagination: {
      count: formatted.length,
      total,
      page,
      totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    },
    canReview,
    eligibleOrders,
    myReviews,
    reviews: formatted,
  });
});

/**
 * POST /api/reviews (Authenticated customer — verified purchase required)
 * Body: { productId, orderId (optional), rating, comment }
 */
const createReview = asyncHandler(async (req, res) => {
  const productId = String(req.body?.productId || '').trim();
  const orderIdInput = req.body?.orderId ? String(req.body.orderId).trim() : '';
  const rating = Number(req.body?.rating);
  const comment = String(req.body?.comment || '').trim();

  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, 'Please provide a valid productId.');
  }

  if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
    throw new ApiError(400, 'Rating must be a whole number between 1 and 5.');
  }

  if (comment.length > 1000) {
    throw new ApiError(400, 'Comment must be at most 1000 characters.');
  }

  const product = await Product.findById(productId).select('_id name isActive').lean();
  if (!product) {
    throw new ApiError(404, 'Product not found.');
  }

  let verifiedOrder = null;

  if (orderIdInput) {
    if (!mongoose.isValidObjectId(orderIdInput)) {
      throw new ApiError(400, 'Invalid orderId.');
    }

    const order = await Order.findById(orderIdInput)
      .select('userId orderStatus orderItems.productId')
      .lean();

    if (!order || String(order.userId) !== String(req.user._id)) {
      throw new ApiError(403, 'You can only review products from your own verified orders.');
    }
    if (order.orderStatus === 'Cancelled') {
      throw new ApiError(403, 'Cancelled orders are not eligible for product reviews.');
    }
    const containsProduct = (order.orderItems || []).some(
      (item) => String(item.productId) === String(productId)
    );
    if (!containsProduct) {
      throw new ApiError(403, 'This order does not contain the specified product.');
    }

    const duplicate = await Review.findOne({
      userId: req.user._id,
      productId,
      orderId: order._id,
    }).lean();
    if (duplicate) {
      throw new ApiError(409, 'You have already reviewed this product for this order.');
    }

    verifiedOrder = order;
  } else {
    const anyOrder = await Order.find({
      userId: req.user._id,
      orderStatus: { $ne: 'Cancelled' },
      'orderItems.productId': productId,
    })
      .select('_id')
      .sort({ createdAt: -1 })
      .lean();

    if (!anyOrder.length) {
      throw new ApiError(403, 'You can only review products you have purchased.');
    }

    const eligible = await getEligibleOrdersForReview(req.user._id, productId);
    if (!eligible.length) {
      throw new ApiError(409, 'You have already reviewed this product for all your orders.');
    }

    verifiedOrder = eligible[0];
  }

  const review = await Review.create({
    userId: req.user._id,
    productId,
    orderId: verifiedOrder._id,
    rating,
    comment,
    isApproved: true,
  });

  const stats = await recalculateProductRating(productId);
  await review.populate('userId', 'name');

  res.status(201).json({
    success: true,
    message: 'Review submitted successfully.',
    review: {
      ...review.toJSON(),
      reviewerName: review.userId?.name || 'Verified Customer',
      isOwner: true,
      verifiedPurchase: true,
    },
    productRating: stats,
  });
});

/**
 * PATCH / PUT /api/reviews/:id (Review owner only)
 */
const updateReview = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid review ID.');
  }

  const review = await Review.findById(id);
  if (!review) {
    throw new ApiError(404, 'Review not found.');
  }

  if (String(review.userId) !== String(req.user._id)) {
    throw new ApiError(403, 'Access denied. You can only edit your own reviews.');
  }

  let changed = false;

  if (req.body?.rating !== undefined) {
    const rating = Number(req.body.rating);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw new ApiError(400, 'Rating must be a whole number between 1 and 5.');
    }
    review.rating = rating;
    changed = true;
  }

  if (req.body?.comment !== undefined) {
    const comment = String(req.body.comment || '').trim();
    if (comment.length > 1000) {
      throw new ApiError(400, 'Comment must be at most 1000 characters.');
    }
    review.comment = comment;
    changed = true;
  }

  if (!changed) {
    throw new ApiError(400, 'Provide rating and/or comment to update.');
  }

  await review.save();
  const stats = await recalculateProductRating(review.productId);
  await review.populate('userId', 'name');

  res.status(200).json({
    success: true,
    message: 'Review updated successfully.',
    review: {
      ...review.toJSON(),
      reviewerName: review.userId?.name || 'Verified Customer',
      isOwner: true,
      verifiedPurchase: true,
    },
    productRating: stats,
  });
});

/**
 * DELETE /api/reviews/:id (Review owner OR Admin)
 */
const deleteReview = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid review ID.');
  }

  const review = await Review.findById(id);
  if (!review) {
    throw new ApiError(404, 'Review not found.');
  }

  const isOwner = String(review.userId) === String(req.user._id);
  const isAdmin = req.user.role === 'admin';
  if (!isOwner && !isAdmin) {
    throw new ApiError(403, 'Access denied. You do not have permission to delete this review.');
  }

  const productId = review.productId;
  await Review.deleteOne({ _id: review._id });
  const stats = await recalculateProductRating(productId);

  res.status(200).json({
    success: true,
    message: 'Review deleted successfully.',
    productRating: stats,
  });
});

/**
 * GET /api/reviews (Admin only — list & moderate all reviews)
 */
const getAllReviewsAdmin = asyncHandler(async (req, res) => {
  const filter = {};

  if (req.query.productId && mongoose.isValidObjectId(req.query.productId)) {
    filter.productId = req.query.productId;
  }

  if (req.query.isApproved !== undefined && req.query.isApproved !== '') {
    const approved = parseBoolean(req.query.isApproved);
    if (approved !== undefined) filter.isApproved = approved;
  }

  if (req.query.rating !== undefined && req.query.rating !== '') {
    const rating = Number(req.query.rating);
    if (Number.isInteger(rating) && rating >= 1 && rating <= 5) {
      filter.rating = rating;
    }
  }

  const q = String(req.query.q || '').trim();
  if (q) {
    filter.comment = { $regex: escapeRegex(q), $options: 'i' };
  }

  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const skip = (page - 1) * limit;

  const [total, reviews] = await Promise.all([
    Review.countDocuments(filter),
    Review.find(filter)
      .populate('userId', 'name email')
      .populate('productId', 'name')
      .populate('orderId', 'orderNumber')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit),
  ]);

  res.status(200).json({
    success: true,
    count: reviews.length,
    total,
    page,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    reviews,
  });
});

/**
 * PATCH /api/reviews/:id/moderate (Admin only — approve/hide review)
 */
const moderateReview = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid review ID.');
  }

  const isApproved = parseBoolean(req.body?.isApproved);
  if (isApproved === undefined) {
    throw new ApiError(400, 'isApproved must be a boolean.');
  }

  const review = await Review.findById(id);
  if (!review) {
    throw new ApiError(404, 'Review not found.');
  }

  review.isApproved = isApproved;
  if (req.body?.moderationNote !== undefined) {
    review.moderationNote = String(req.body.moderationNote || '').trim().slice(0, 300);
  }

  await review.save();
  const stats = await recalculateProductRating(review.productId);
  await review.populate('userId', 'name email');
  await review.populate('productId', 'name');
  await review.populate('orderId', 'orderNumber');

  res.status(200).json({
    success: true,
    message: isApproved ? 'Review approved and visible.' : 'Review hidden from storefront.',
    review,
    productRating: stats,
  });
});

module.exports = {
  recalculateProductRating,
  getProductReviews,
  createReview,
  updateReview,
  deleteReview,
  getAllReviewsAdmin,
  moderateReview,
};
