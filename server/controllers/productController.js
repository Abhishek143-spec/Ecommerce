const mongoose = require('mongoose');
const Product = require('../models/Product');
const Category = require('../models/Category');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { uploadImageBuffer, deleteImage } = require('../config/cloudinary');

const VALID_SIZES = new Set(['XS', 'S', 'M', 'L', 'XL', 'XXL']);

const escapeRegex = (str) => String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const parseJsonIfString = (value, fallback) => {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};

const parseBoolean = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true' || v === '1' || v === 'on') return true;
    if (v === 'false' || v === '0' || v === 'off') return false;
  }
  return undefined;
};

const parseStringArray = (value) => {
  const parsed = parseJsonIfString(value, undefined);
  if (parsed === undefined) return undefined;
  if (Array.isArray(parsed)) {
    return [...new Set(parsed.map((item) => String(item).trim()).filter(Boolean))];
  }
  if (typeof parsed === 'string') {
    return [...new Set(parsed.split(',').map((item) => item.trim()).filter(Boolean))];
  }
  throw new ApiError(400, 'Expected an array or comma-separated list of values.');
};

const parseStockArray = (value) => {
  const parsed = parseJsonIfString(value, undefined);
  if (parsed === undefined) return undefined;
  if (!Array.isArray(parsed)) {
    throw new ApiError(400, 'Stock must be an array of { size, color, quantity } objects.');
  }
  return parsed.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      throw new ApiError(400, `Stock entry at index ${idx} must be an object.`);
    }
    const size = String(entry.size || '').trim().toUpperCase();
    const color = String(entry.color || '').trim();
    const quantity = Number(entry.quantity);

    if (!VALID_SIZES.has(size)) {
      throw new ApiError(400, `Invalid size "${size}" in stock entry ${idx}.`);
    }
    if (!color) {
      throw new ApiError(400, `Color is required in stock entry ${idx}.`);
    }
    if (!Number.isInteger(quantity) || quantity < 0) {
      throw new ApiError(400, `Stock quantity in entry ${idx} must be a non-negative integer.`);
    }
    return { size, color, quantity };
  });
};

const isSafeImageUrl = (raw) => {
  const url = String(raw || '').trim();
  if (!url) return false;
  if (/^https?:\/\//i.test(url)) return true;
  if (url.includes('..') || /^[a-z]+:/i.test(url) || url.startsWith('//')) return false;
  return /^images\/[a-z0-9/_.-]+$/i.test(url);
};

const parseImageList = (value) => {
  const parsed = parseJsonIfString(value, undefined);
  if (parsed === undefined) return undefined;
  if (!Array.isArray(parsed)) {
    throw new ApiError(400, 'Images must be an array of URLs or { url, publicId } objects.');
  }
  return parsed.map((item) => {
    const url = typeof item === 'string'
      ? item.trim()
      : item && typeof item === 'object'
        ? String(item.url || '').trim()
        : '';
    if (!url || !isSafeImageUrl(url)) {
      throw new ApiError(
        400,
        'Invalid image URL. Only http(s):// URLs and safe relative images/ paths are allowed.'
      );
    }
    return {
      url,
      publicId: item && typeof item === 'object' ? String(item.publicId || '').trim() : '',
    };
  });
};

const resolveCategoryId = async (categoryInput) => {
  const value = String(categoryInput || '').trim();
  if (!value) {
    throw new ApiError(400, 'Product category is required.');
  }

  if (mongoose.isValidObjectId(value)) {
    const byId = await Category.findById(value).lean();
    if (!byId) {
      throw new ApiError(400, 'Selected category does not exist.');
    }
    return byId._id;
  }

  const bySlugOrName = await Category.findOne({
    $or: [
      { slug: value.toLowerCase() },
      { name: { $regex: `^${escapeRegex(value)}$`, $options: 'i' } },
    ],
  }).lean();

  if (!bySlugOrName) {
    throw new ApiError(400, `Category "${value}" does not exist.`);
  }
  return bySlugOrName._id;
};

const resolveCategoryIdsForFilter = async (categoryParam) => {
  const values = String(categoryParam)
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);

  if (!values.length) return [];

  const objectIds = [];
  const namesOrSlugs = [];

  for (const val of values) {
    if (mongoose.isValidObjectId(val)) {
      objectIds.push(new mongoose.Types.ObjectId(val));
    } else {
      namesOrSlugs.push(val);
    }
  }

  if (namesOrSlugs.length > 0) {
    const matching = await Category.find({
      $or: [
        { slug: { $in: namesOrSlugs.map((n) => n.toLowerCase()) } },
        ...namesOrSlugs.map((n) => ({ name: { $regex: `^${escapeRegex(n)}$`, $options: 'i' } })),
      ],
    })
      .select('_id')
      .lean();
    for (const c of matching) {
      objectIds.push(c._id);
    }
  }

  return objectIds;
};

const uploadFilesToCloudinary = async (files) => {
  if (!Array.isArray(files) || files.length === 0) return [];
  const uploaded = [];
  try {
    for (const file of files) {
      const img = await uploadImageBuffer(file.buffer);
      uploaded.push(img);
    }
    return uploaded;
  } catch (err) {
    // Roll back any already-uploaded images if a later upload fails
    await Promise.all(uploaded.map((img) => deleteImage(img.publicId)));
    throw err;
  }
};

const SORT_MAP = {
  new: { createdAt: -1 },
  newest: { createdAt: -1 },
  popular: { popularity: -1, createdAt: -1 },
  rating: { rating: -1, numReviews: -1 },
  low: { price: 1 },
  price_asc: { price: 1 },
  high: { price: -1 },
  price_desc: { price: -1 },
};

/**
 * GET /api/products
 * Public catalog endpoint with search, category, price, size, color, featured, inStock, sort & pagination.
 */
const getProducts = asyncHandler(async (req, res) => {
  const isAdmin = req.user && req.user.role === 'admin';
  const includeInactive = isAdmin && req.query.includeInactive === 'true';

  const andConditions = [];
  if (!includeInactive) {
    andConditions.push({ isActive: true });
  }

  // Search query
  const search = String(req.query.q || req.query.search || '').trim();
  if (search) {
    const regex = new RegExp(escapeRegex(search), 'i');
    andConditions.push({
      $or: [{ name: regex }, { description: regex }, { colors: regex }],
    });
  }

  // Category filter (ObjectId, slug, or name; supports comma-separated multi-select)
  if (req.query.category) {
    const catIds = await resolveCategoryIdsForFilter(req.query.category);
    if (catIds.length === 0) {
      return res.status(200).json({
        success: true,
        count: 0,
        total: 0,
        page: 1,
        totalPages: 0,
        products: [],
      });
    }
    andConditions.push({ category: { $in: catIds } });
  }

  // Price filter (checks effective price = discountPrice when set, else price)
  const minPrice =
    req.query.minPrice !== undefined && req.query.minPrice !== ''
      ? Number(req.query.minPrice)
      : undefined;
  const maxPrice =
    req.query.maxPrice !== undefined && req.query.maxPrice !== ''
      ? Number(req.query.maxPrice)
      : undefined;

  if (minPrice !== undefined && (Number.isNaN(minPrice) || minPrice < 0)) {
    throw new ApiError(400, 'minPrice must be a valid non-negative number.');
  }
  if (maxPrice !== undefined && (Number.isNaN(maxPrice) || maxPrice < 0)) {
    throw new ApiError(400, 'maxPrice must be a valid non-negative number.');
  }
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    throw new ApiError(400, 'minPrice cannot exceed maxPrice.');
  }

  if (minPrice !== undefined || maxPrice !== undefined) {
    const range = {};
    if (minPrice !== undefined) range.$gte = minPrice;
    if (maxPrice !== undefined) range.$lte = maxPrice;

    andConditions.push({
      $or: [
        { discountPrice: { $ne: null, ...range } },
        { discountPrice: null, price: range },
      ],
    });
  }

  // Size filter (matches available stock > 0 when stock matrix exists, or sizes array)
  if (req.query.size) {
    const sizes = String(req.query.size)
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => VALID_SIZES.has(s));
    if (sizes.length > 0) {
      andConditions.push({
        $or: [
          { stock: { $elemMatch: { size: { $in: sizes }, quantity: { $gt: 0 } } } },
          { sizes: { $in: sizes }, stock: { $size: 0 } },
        ],
      });
    }
  }

  // Color filter (case-insensitive)
  if (req.query.color) {
    const colors = String(req.query.color)
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
    if (colors.length > 0) {
      andConditions.push({
        colors: { $in: colors.map((c) => new RegExp(`^${escapeRegex(c)}$`, 'i')) },
      });
    }
  }

  // Featured filter
  if (req.query.featured !== undefined && req.query.featured !== '') {
    const featured = parseBoolean(req.query.featured);
    if (featured !== undefined) {
      andConditions.push({ featured });
    }
  }

  // In-stock filter
  if (req.query.inStock === 'true') {
    andConditions.push({ 'stock.quantity': { $gt: 0 } });
  }

  const filter = andConditions.length > 0 ? { $and: andConditions } : {};

  // Pagination
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
  const skip = (page - 1) * limit;

  // Sorting
  const sortKey = String(req.query.sort || 'newest').trim().toLowerCase();
  const sort = SORT_MAP[sortKey] || SORT_MAP.newest;

  // For effective price sorting, use aggregation if low/high requested; otherwise standard query
  let products;
  let total;

  if (sortKey === 'low' || sortKey === 'price_asc' || sortKey === 'high' || sortKey === 'price_desc') {
    const dir = sortKey === 'low' || sortKey === 'price_asc' ? 1 : -1;
    const [result] = await Product.aggregate([
      { $match: filter },
      {
        $addFields: {
          effectivePrice: { $ifNull: ['$discountPrice', '$price'] },
        },
      },
      {
        $facet: {
          total: [{ $count: 'count' }],
          items: [
            { $sort: { effectivePrice: dir, createdAt: -1 } },
            { $skip: skip },
            { $limit: limit },
            {
              $lookup: {
                from: 'categories',
                localField: 'category',
                foreignField: '_id',
                as: 'category',
              },
            },
            { $unwind: { path: '$category', preserveNullAndEmptyArrays: true } },
            {
              $project: {
                effectivePrice: 0,
                __v: 0,
                'category.__v': 0,
              },
            },
          ],
        },
      },
    ]);

    total = result.total[0]?.count || 0;
    products = result.items.map((doc) => ({
      ...doc,
      totalStock: Array.isArray(doc.stock)
        ? doc.stock.reduce((sum, entry) => sum + (entry.quantity || 0), 0)
        : 0,
    }));
  } else {
    [total, products] = await Promise.all([
      Product.countDocuments(filter),
      Product.find(filter)
        .populate('category', 'name slug image')
        .sort(sort)
        .skip(skip)
        .limit(limit),
    ]);
  }

  res.status(200).json({
    success: true,
    count: products.length,
    total,
    page,
    totalPages: total === 0 ? 0 : Math.ceil(total / limit),
    products,
  });
});

/**
 * GET /api/products/featured
 */
const getFeaturedProducts = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 8));
  const products = await Product.find({ isActive: true, featured: true })
    .populate('category', 'name slug image')
    .sort({ popularity: -1, createdAt: -1 })
    .limit(limit);

  res.status(200).json({
    success: true,
    count: products.length,
    products,
  });
});

/**
 * GET /api/products/new-arrivals
 */
const getNewArrivals = asyncHandler(async (req, res) => {
  const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 8));
  const products = await Product.find({ isActive: true })
    .populate('category', 'name slug image')
    .sort({ createdAt: -1 })
    .limit(limit);

  res.status(200).json({
    success: true,
    count: products.length,
    products,
  });
});

/**
 * GET /api/products/:id
 */
const getProductById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid product ID.');
  }

  const product = await Product.findById(id).populate('category', 'name slug image');
  const isAdmin = req.user && req.user.role === 'admin';

  if (!product || (!product.isActive && !isAdmin)) {
    throw new ApiError(404, 'Product not found.');
  }

  res.status(200).json({
    success: true,
    product,
  });
});

/**
 * POST /api/products (Admin only)
 */
const createProduct = asyncHandler(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim();
  const price = Number(req.body?.price);
  const rawDiscount = req.body?.discountPrice;
  const discountPrice =
    rawDiscount === undefined || rawDiscount === null || rawDiscount === ''
      ? null
      : Number(rawDiscount);

  if (!name || name.length < 2) {
    throw new ApiError(400, 'Product name is required and must be at least 2 characters.');
  }
  if (!description) {
    throw new ApiError(400, 'Product description is required.');
  }
  if (Number.isNaN(price) || price < 0) {
    throw new ApiError(400, 'Price must be a valid non-negative number.');
  }
  if (discountPrice !== null && (Number.isNaN(discountPrice) || discountPrice < 0)) {
    throw new ApiError(400, 'Discount price must be a valid non-negative number.');
  }
  if (discountPrice !== null && discountPrice > price) {
    throw new ApiError(400, 'Discount price cannot exceed the regular price.');
  }

  const categoryId = await resolveCategoryId(req.body?.category);
  const sizes = parseStringArray(req.body?.sizes) || [];
  const colors = parseStringArray(req.body?.colors) || [];
  const stock = parseStockArray(req.body?.stock) || [];
  const featured = parseBoolean(req.body?.featured) ?? false;
  const isActive = parseBoolean(req.body?.isActive) ?? true;
  const popularity =
    req.body?.popularity !== undefined && req.body?.popularity !== ''
      ? Math.max(0, Number(req.body.popularity) || 0)
      : 0;

  // Derive sizes/colors automatically from stock entries if omitted
  const finalSizes = [...new Set([...sizes, ...stock.map((s) => s.size)])];
  const finalColors = [...new Set([...colors, ...stock.map((s) => s.color)])];

  const bodyImages = parseImageList(req.body?.images) || [];
  const uploadedImages = await uploadFilesToCloudinary(req.files);
  const images = [...bodyImages, ...uploadedImages];

  const product = await Product.create({
    name,
    description,
    category: categoryId,
    price,
    discountPrice,
    images,
    sizes: finalSizes,
    colors: finalColors,
    stock,
    popularity,
    featured,
    isActive,
  });

  await product.populate('category', 'name slug image');

  res.status(201).json({
    success: true,
    message: 'Product created successfully.',
    product,
  });
});

/**
 * PATCH / PUT /api/products/:id (Admin only)
 */
const updateProduct = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid product ID.');
  }

  const product = await Product.findById(id);
  if (!product) {
    throw new ApiError(404, 'Product not found.');
  }

  if (req.body?.name !== undefined) {
    const name = String(req.body.name || '').trim();
    if (!name || name.length < 2) {
      throw new ApiError(400, 'Product name must be at least 2 characters.');
    }
    product.name = name;
  }

  if (req.body?.description !== undefined) {
    const description = String(req.body.description || '').trim();
    if (!description) {
      throw new ApiError(400, 'Product description cannot be empty.');
    }
    product.description = description;
  }

  if (req.body?.category !== undefined) {
    product.category = await resolveCategoryId(req.body.category);
  }

  if (req.body?.price !== undefined) {
    const price = Number(req.body.price);
    if (Number.isNaN(price) || price < 0) {
      throw new ApiError(400, 'Price must be a valid non-negative number.');
    }
    product.price = price;
  }

  if (req.body?.discountPrice !== undefined) {
    if (req.body.discountPrice === null || req.body.discountPrice === '') {
      product.discountPrice = null;
    } else {
      const discountPrice = Number(req.body.discountPrice);
      if (Number.isNaN(discountPrice) || discountPrice < 0) {
        throw new ApiError(400, 'Discount price must be a valid non-negative number.');
      }
      product.discountPrice = discountPrice;
    }
  }

  if (product.discountPrice !== null && product.discountPrice > product.price) {
    throw new ApiError(400, 'Discount price cannot exceed the regular price.');
  }

  const sizes = parseStringArray(req.body?.sizes);
  if (sizes !== undefined) product.sizes = sizes;

  const colors = parseStringArray(req.body?.colors);
  if (colors !== undefined) product.colors = colors;

  const stock = parseStockArray(req.body?.stock);
  if (stock !== undefined) {
    product.stock = stock;
    if (sizes === undefined) {
      product.sizes = [...new Set([...product.sizes, ...stock.map((s) => s.size)])];
    }
    if (colors === undefined) {
      product.colors = [...new Set([...product.colors, ...stock.map((s) => s.color)])];
    }
  }

  if (req.body?.featured !== undefined) {
    const featured = parseBoolean(req.body.featured);
    if (featured !== undefined) product.featured = featured;
  }

  if (req.body?.isActive !== undefined) {
    const isActive = parseBoolean(req.body.isActive);
    if (isActive !== undefined) product.isActive = isActive;
  }

  if (req.body?.popularity !== undefined && req.body?.popularity !== '') {
    product.popularity = Math.max(0, Number(req.body.popularity) || 0);
  }

  // Handle image removals + keeping existing images + newly uploaded Cloudinary files
  const removePublicIds = parseStringArray(req.body?.removePublicIds) || [];
  const removeUrls = parseStringArray(req.body?.removeImageUrls) || [];
  const explicitKeepImages = parseImageList(req.body?.images);

  let currentImages = explicitKeepImages !== undefined ? explicitKeepImages : [...product.images];

  const publicIdsToDelete = new Set(removePublicIds);
  if (removePublicIds.length > 0 || removeUrls.length > 0) {
    currentImages = currentImages.filter((img) => {
      if (img.publicId && publicIdsToDelete.has(img.publicId)) return false;
      if (removeUrls.includes(img.url)) {
        if (img.publicId) publicIdsToDelete.add(img.publicId);
        return false;
      }
      return true;
    });
  }

  // Also clean up any previously saved Cloudinary images dropped when `images` was replaced
  const keptPublicIds = new Set(currentImages.map((img) => img.publicId).filter(Boolean));
  for (const prevImg of product.images || []) {
    if (prevImg.publicId && !keptPublicIds.has(prevImg.publicId)) {
      publicIdsToDelete.add(prevImg.publicId);
    }
  }

  const uploadedImages = await uploadFilesToCloudinary(req.files);
  product.images = [...currentImages, ...uploadedImages];

  await product.save();

  // Delete removed Cloudinary assets only after DB update succeeds
  if (publicIdsToDelete.size > 0) {
    await Promise.all([...publicIdsToDelete].map((pid) => deleteImage(pid)));
  }

  await product.populate('category', 'name slug image');

  res.status(200).json({
    success: true,
    message: 'Product updated successfully.',
    product,
  });
});

/**
 * PATCH /api/products/:id/stock (Admin only)
 * Replaces the full size-wise/color-wise stock array OR updates a single { size, color, quantity } entry.
 */
const updateProductStock = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid product ID.');
  }

  const product = await Product.findById(id);
  if (!product) {
    throw new ApiError(404, 'Product not found.');
  }

  if (req.body?.stock !== undefined) {
    const newStock = parseStockArray(req.body.stock);
    product.stock = newStock;
    product.sizes = [...new Set([...product.sizes, ...newStock.map((s) => s.size)])];
    product.colors = [...new Set([...product.colors, ...newStock.map((s) => s.color)])];
  } else if (
    req.body?.size !== undefined &&
    req.body?.color !== undefined &&
    req.body?.quantity !== undefined
  ) {
    const size = String(req.body.size).trim().toUpperCase();
    const color = String(req.body.color).trim();
    const quantity = Number(req.body.quantity);

    if (!VALID_SIZES.has(size)) {
      throw new ApiError(400, 'Size must be one of: XS, S, M, L, XL, XXL.');
    }
    if (!color) {
      throw new ApiError(400, 'Color is required.');
    }
    if (!Number.isInteger(quantity) || quantity < 0) {
      throw new ApiError(400, 'Quantity must be a non-negative integer.');
    }

    const idx = product.stock.findIndex(
      (entry) => entry.size === size && entry.color.toLowerCase() === color.toLowerCase()
    );

    if (idx >= 0) {
      product.stock[idx].quantity = quantity;
    } else {
      product.stock.push({ size, color, quantity });
    }

    if (!product.sizes.includes(size)) product.sizes.push(size);
    if (!product.colors.some((c) => c.toLowerCase() === color.toLowerCase())) {
      product.colors.push(color);
    }
  } else {
    throw new ApiError(
      400,
      'Provide either a full "stock" array or { size, color, quantity } to update.'
    );
  }

  await product.save();
  await product.populate('category', 'name slug image');

  res.status(200).json({
    success: true,
    message: 'Product stock updated successfully.',
    product,
  });
});

/**
 * PATCH /api/products/:id/status (Admin only)
 * Toggles featured and/or isActive flags.
 */
const updateProductStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid product ID.');
  }

  const product = await Product.findById(id);
  if (!product) {
    throw new ApiError(404, 'Product not found.');
  }

  let updated = false;

  if (req.body?.featured !== undefined) {
    const featured = parseBoolean(req.body.featured);
    if (featured === undefined) {
      throw new ApiError(400, 'featured must be a boolean.');
    }
    product.featured = featured;
    updated = true;
  }

  if (req.body?.isActive !== undefined) {
    const isActive = parseBoolean(req.body.isActive);
    if (isActive === undefined) {
      throw new ApiError(400, 'isActive must be a boolean.');
    }
    product.isActive = isActive;
    updated = true;
  }

  if (!updated) {
    throw new ApiError(400, 'Provide featured and/or isActive to update.');
  }

  await product.save();
  await product.populate('category', 'name slug image');

  res.status(200).json({
    success: true,
    message: 'Product status updated successfully.',
    product,
  });
});

/**
 * DELETE /api/products/:id (Admin only)
 */
const deleteProduct = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.isValidObjectId(id)) {
    throw new ApiError(400, 'Invalid product ID.');
  }

  const product = await Product.findById(id);
  if (!product) {
    throw new ApiError(404, 'Product not found.');
  }

  const publicIds = (product.images || []).map((img) => img.publicId).filter(Boolean);
  await Product.deleteOne({ _id: product._id });

  if (publicIds.length > 0) {
    await Promise.all(publicIds.map((pid) => deleteImage(pid)));
  }

  res.status(200).json({
    success: true,
    message: 'Product deleted successfully.',
  });
});

module.exports = {
  getProducts,
  getFeaturedProducts,
  getNewArrivals,
  getProductById,
  createProduct,
  updateProduct,
  updateProductStock,
  updateProductStatus,
  deleteProduct,
};
