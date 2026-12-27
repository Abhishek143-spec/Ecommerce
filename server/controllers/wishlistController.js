const mongoose = require('mongoose');
const Wishlist = require('../models/Wishlist');
const Product = require('../models/Product');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const buildWishlistResponse = async (wishlistDoc) => {
  if (!wishlistDoc) {
    return {
      products: [],
      count: 0,
    };
  }

  const rawCount = Array.isArray(wishlistDoc.products) ? wishlistDoc.products.length : 0;

  await wishlistDoc.populate({
    path: 'products',
    select:
      'name description images price discountPrice sizes colors stock rating numReviews featured isActive category',
    populate: { path: 'category', select: 'name slug image' },
  });

  const existingIds = [];
  const products = [];

  for (const product of wishlistDoc.products) {
    if (!product) {
      continue;
    }
    existingIds.push(product._id);
    if (product.isActive) {
      products.push(product);
    }
  }

  // Mongoose 9 populate() drops missing refs and does not mark the field dirty
  // on doc.save() when reassigning [], so persist directly via updateOne().
  if (existingIds.length !== rawCount) {
    await Wishlist.updateOne({ _id: wishlistDoc._id }, { $set: { products: existingIds } });
    wishlistDoc.products = existingIds;
  }

  return {
    products,
    count: products.length,
  };
};

/**
 * GET /api/wishlist (Customer / authenticated)
 */
const getWishlist = asyncHandler(async (req, res) => {
  const wishlist = await Wishlist.findOne({ userId: req.user._id });
  const payload = await buildWishlistResponse(wishlist);

  res.status(200).json({
    success: true,
    wishlist: payload,
  });
});

/**
 * POST /api/wishlist/items (Customer / authenticated)
 * Body: { productId }
 * Uses atomic $addToSet to prevent duplicate entries even under concurrent requests.
 */
const addToWishlist = asyncHandler(async (req, res) => {
  const productId = String(req.body?.productId || '').trim();
  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, 'Please provide a valid productId.');
  }

  const product = await Product.findById(productId).select('_id isActive').lean();
  if (!product) {
    throw new ApiError(404, 'Product not found.');
  }
  if (!product.isActive) {
    throw new ApiError(400, 'This product is currently unavailable.');
  }

  const existing = await Wishlist.findOne({
    userId: req.user._id,
    products: product._id,
  }).lean();

  const wishlist = await Wishlist.findOneAndUpdate(
    { userId: req.user._id },
    { $addToSet: { products: product._id } },
    { returnDocument: 'after', upsert: true }
  );

  const payload = await buildWishlistResponse(wishlist);

  res.status(existing ? 200 : 201).json({
    success: true,
    alreadyInWishlist: Boolean(existing),
    message: existing ? 'Product is already in your wishlist.' : 'Product added to wishlist.',
    wishlist: payload,
  });
});

/**
 * DELETE /api/wishlist/items/:productId (Customer / authenticated)
 */
const removeFromWishlist = asyncHandler(async (req, res) => {
  const { productId } = req.params;
  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, 'Invalid productId.');
  }

  const wishlist = await Wishlist.findOne({ userId: req.user._id });
  if (!wishlist) {
    return res.status(200).json({
      success: true,
      message: 'Product removed from wishlist.',
      wishlist: { products: [], count: 0 },
    });
  }

  const wasPresent = wishlist.products.some((id) => String(id) === String(productId));
  if (!wasPresent) {
    throw new ApiError(404, 'Product not found in wishlist.');
  }

  const updated = await Wishlist.findOneAndUpdate(
    { userId: req.user._id },
    { $pull: { products: new mongoose.Types.ObjectId(productId) } },
    { returnDocument: 'after' }
  );

  const payload = await buildWishlistResponse(updated);

  res.status(200).json({
    success: true,
    message: 'Product removed from wishlist.',
    wishlist: payload,
  });
});

/**
 * DELETE /api/wishlist (Customer / authenticated)
 */
const clearWishlist = asyncHandler(async (req, res) => {
  await Wishlist.findOneAndUpdate(
    { userId: req.user._id },
    { $set: { products: [] } },
    { returnDocument: 'after' }
  );

  res.status(200).json({
    success: true,
    message: 'Wishlist cleared.',
    wishlist: { products: [], count: 0 },
  });
});

module.exports = {
  getWishlist,
  addToWishlist,
  removeFromWishlist,
  clearWishlist,
};
