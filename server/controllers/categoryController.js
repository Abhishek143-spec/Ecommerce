const mongoose = require('mongoose');
const Category = require('../models/Category');
const Product = require('../models/Product');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const { uploadImageBuffer, deleteImage } = require('../config/cloudinary');

const isSafeImageUrl = (raw) => {
  const url = String(raw || '').trim();
  if (!url) return true; // optional empty category image allowed
  if (/^https?:\/\//i.test(url)) return true;
  if (url.includes('..') || /^[a-z]+:/i.test(url) || url.startsWith('//')) return false;
  return /^images\/[a-z0-9/_.-]+$/i.test(url);
};

const parseBoolean = (value) => {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'string') {
    const v = value.trim().toLowerCase();
    if (v === 'true' || v === '1') return true;
    if (v === 'false' || v === '0') return false;
  }
  return undefined;
};

const findCategoryByIdOrSlug = async (idOrSlug) => {
  if (mongoose.isValidObjectId(idOrSlug)) {
    const byId = await Category.findById(idOrSlug);
    if (byId) return byId;
  }
  return Category.findOne({ slug: String(idOrSlug).trim().toLowerCase() });
};

/**
 * GET /api/categories
 * Public list of active categories (admins may pass ?includeInactive=true).
 */
const getCategories = asyncHandler(async (req, res) => {
  const isAdmin = req.user && req.user.role === 'admin';
  const includeInactive = isAdmin && req.query.includeInactive === 'true';
  const filter = includeInactive ? {} : { isActive: true };

  const categories = await Category.find(filter).sort({ name: 1 });

  res.status(200).json({
    success: true,
    count: categories.length,
    categories,
  });
});

/**
 * GET /api/categories/:id
 * Public category lookup by ObjectId or slug.
 */
const getCategoryById = asyncHandler(async (req, res) => {
  const category = await findCategoryByIdOrSlug(req.params.id);
  const isAdmin = req.user && req.user.role === 'admin';

  if (!category || (!category.isActive && !isAdmin)) {
    throw new ApiError(404, 'Category not found.');
  }

  res.status(200).json({
    success: true,
    category,
  });
});

/**
 * POST /api/categories (Admin only)
 */
const createCategory = asyncHandler(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const description = String(req.body?.description || '').trim();
  const isActive = parseBoolean(req.body?.isActive);

  if (!name || name.length < 2) {
    throw new ApiError(400, 'Category name is required and must be at least 2 characters.');
  }

  const existing = await Category.findOne({
    name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
  }).lean();
  if (existing) {
    throw new ApiError(409, 'A category with this name already exists.');
  }

  let image = String(req.body?.image || '').trim();
  let imagePublicId = '';

  if (image && !isSafeImageUrl(image)) {
    throw new ApiError(
      400,
      'Invalid category image URL. Only http(s):// URLs and safe relative images/ paths are allowed.'
    );
  }

  if (req.file) {
    const uploaded = await uploadImageBuffer(req.file.buffer, {
      folder: 'maa-beti/categories',
    });
    image = uploaded.url;
    imagePublicId = uploaded.publicId;
  }

  const category = await Category.create({
    name,
    description,
    image,
    imagePublicId,
    isActive: isActive !== undefined ? isActive : true,
  });

  res.status(201).json({
    success: true,
    message: 'Category created successfully.',
    category,
  });
});

/**
 * PATCH / PUT /api/categories/:id (Admin only)
 */
const updateCategory = asyncHandler(async (req, res) => {
  const category = await findCategoryByIdOrSlug(req.params.id);
  if (!category) {
    throw new ApiError(404, 'Category not found.');
  }

  if (req.body?.name !== undefined) {
    const name = String(req.body.name || '').trim();
    if (!name || name.length < 2) {
      throw new ApiError(400, 'Category name must be at least 2 characters.');
    }
    const duplicate = await Category.findOne({
      _id: { $ne: category._id },
      name: { $regex: `^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
    }).lean();
    if (duplicate) {
      throw new ApiError(409, 'Another category with this name already exists.');
    }
    category.name = name;
  }

  if (req.body?.description !== undefined) {
    category.description = String(req.body.description || '').trim();
  }

  if (req.body?.isActive !== undefined) {
    const parsed = parseBoolean(req.body.isActive);
    if (parsed !== undefined) category.isActive = parsed;
  }

  if (req.file) {
    const uploaded = await uploadImageBuffer(req.file.buffer, {
      folder: 'maa-beti/categories',
    });
    if (category.imagePublicId) {
      await deleteImage(category.imagePublicId);
    }
    category.image = uploaded.url;
    category.imagePublicId = uploaded.publicId;
  } else if (req.body?.image !== undefined) {
    const nextImg = String(req.body.image || '').trim();
    if (nextImg && !isSafeImageUrl(nextImg)) {
      throw new ApiError(
        400,
        'Invalid category image URL. Only http(s):// URLs and safe relative images/ paths are allowed.'
      );
    }
    category.image = nextImg;
  }

  await category.save();

  res.status(200).json({
    success: true,
    message: 'Category updated successfully.',
    category,
  });
});

/**
 * DELETE /api/categories/:id (Admin only)
 */
const deleteCategory = asyncHandler(async (req, res) => {
  const category = await findCategoryByIdOrSlug(req.params.id);
  if (!category) {
    throw new ApiError(404, 'Category not found.');
  }

  const productCount = await Product.countDocuments({ category: category._id });
  if (productCount > 0) {
    throw new ApiError(
      409,
      `Cannot delete category "${category.name}" because ${productCount} product(s) belong to it. Move or delete those products first.`
    );
  }

  if (category.imagePublicId) {
    await deleteImage(category.imagePublicId);
  }

  await Category.deleteOne({ _id: category._id });

  res.status(200).json({
    success: true,
    message: 'Category deleted successfully.',
  });
});

module.exports = {
  getCategories,
  getCategoryById,
  createCategory,
  updateCategory,
  deleteCategory,
};
