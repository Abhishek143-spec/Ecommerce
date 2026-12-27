const mongoose = require('mongoose');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');

const VALID_SIZES = new Set(['XS', 'S', 'M', 'L', 'XL', 'XXL']);
const FREE_SHIPPING_THRESHOLD = 999;
const SHIPPING_FEE = 79;

const findVariant = (product, size, color) => {
  const normalizedSize = String(size || '').trim().toUpperCase();
  const normalizedColor = String(color || '').trim().toLowerCase();

  if (!Array.isArray(product.stock) || product.stock.length === 0) {
    return null;
  }

  return (
    product.stock.find(
      (entry) =>
        entry.size === normalizedSize &&
        String(entry.color || '').trim().toLowerCase() === normalizedColor
    ) || null
  );
};

const getOrCreateCart = async (userId) => {
  let cart = await Cart.findOne({ userId });
  if (!cart) {
    cart = await Cart.create({ userId, products: [] });
  }
  return cart;
};

/**
 * Populates a cart document and computes all pricing/totals strictly from live MongoDB product data.
 * Prunes items whose referenced Product document has been deleted.
 */
const buildCartResponse = async (cartDoc) => {
  if (!cartDoc) {
    return {
      items: [],
      itemCount: 0,
      subtotal: 0,
      shipping: 0,
      total: 0,
    };
  }

  const rawCount = Array.isArray(cartDoc.products) ? cartDoc.products.length : 0;

  await cartDoc.populate({
    path: 'products.productId',
    select: 'name images price discountPrice sizes colors stock isActive category',
    populate: { path: 'category', select: 'name slug' },
  });

  const validSubdocs = [];
  const items = [];
  let itemCount = 0;
  let subtotal = 0;

  for (const item of cartDoc.products) {
    const product = item.productId;
    if (!product) {
      // Referenced product was permanently deleted — skip so it gets pruned below
      continue;
    }

    validSubdocs.push(item);

    const variant = findVariant(product, item.selectedSize, item.selectedColor);
    const availableStock = product.isActive && variant ? variant.quantity : 0;
    const inStock = product.isActive && availableStock > 0;
    const effectiveQty = inStock ? Math.min(item.quantity, availableStock) : 0;

    const unitPrice =
      product.discountPrice !== null && product.discountPrice !== undefined
        ? product.discountPrice
        : product.price;
    const mrp = product.price;
    const lineTotal = unitPrice * effectiveQty;

    const firstImage =
      Array.isArray(product.images) && product.images.length > 0
        ? product.images[0].url || ''
        : '';

    let warning = null;
    if (!product.isActive) {
      warning = 'This product is currently unavailable.';
    } else if (availableStock === 0) {
      warning = `Out of stock for ${item.selectedSize} / ${item.selectedColor}.`;
    } else if (item.quantity > availableStock) {
      warning = `Only ${availableStock} left in stock for ${item.selectedSize} / ${item.selectedColor}.`;
    }

    itemCount += effectiveQty;
    subtotal += lineTotal;

    items.push({
      itemId: String(item._id),
      productId: String(product._id),
      name: product.name,
      category: product.category ? product.category.name : '',
      image: firstImage,
      selectedSize: item.selectedSize,
      selectedColor: variant ? variant.color : item.selectedColor,
      quantity: item.quantity,
      effectiveQuantity: effectiveQty,
      availableStock,
      inStock,
      isActive: product.isActive,
      price: unitPrice,
      mrp,
      lineTotal,
      warning,
    });
  }

  if (validSubdocs.length !== rawCount) {
    const rawSubdocs = validSubdocs.map((item) => ({
      _id: item._id,
      productId: item.productId._id || item.productId,
      quantity: item.quantity,
      selectedSize: item.selectedSize,
      selectedColor: item.selectedColor,
    }));
    await Cart.updateOne({ _id: cartDoc._id }, { $set: { products: rawSubdocs } });
  }

  const shipping = subtotal === 0 || subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
  const total = subtotal + shipping;

  return {
    items,
    itemCount,
    subtotal,
    shipping,
    total,
  };
};

/**
 * GET /api/cart (Customer / authenticated)
 */
const getCart = asyncHandler(async (req, res) => {
  const cart = await Cart.findOne({ userId: req.user._id });
  const payload = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    cart: payload,
  });
});

/**
 * POST /api/cart/items (Customer / authenticated)
 * Body: { productId, selectedSize (or size), selectedColor (or color), quantity }
 */
const addToCart = asyncHandler(async (req, res) => {
  const productId = String(req.body?.productId || '').trim();
  const selectedSize = String(req.body?.selectedSize ?? req.body?.size ?? '')
    .trim()
    .toUpperCase();
  const selectedColor = String(req.body?.selectedColor ?? req.body?.color ?? '').trim();
  const rawQty = req.body?.quantity === undefined ? 1 : Number(req.body.quantity);

  if (!mongoose.isValidObjectId(productId)) {
    throw new ApiError(400, 'Please provide a valid productId.');
  }

  if (!VALID_SIZES.has(selectedSize)) {
    throw new ApiError(400, 'selectedSize must be one of: XS, S, M, L, XL, XXL.');
  }

  if (!selectedColor) {
    throw new ApiError(400, 'selectedColor is required.');
  }

  if (!Number.isInteger(rawQty) || rawQty < 1) {
    throw new ApiError(400, 'Quantity must be an integer of at least 1.');
  }

  // Always fetch authoritative product data & stock from MongoDB (never trust client price/stock)
  const product = await Product.findById(productId);
  if (!product) {
    throw new ApiError(404, 'Product not found.');
  }

  if (!product.isActive) {
    throw new ApiError(400, 'This product is currently unavailable.');
  }

  const variant = findVariant(product, selectedSize, selectedColor);
  if (!variant) {
    throw new ApiError(
      400,
      `Variant ${selectedSize} / ${selectedColor} is not available for this product.`
    );
  }

  if (variant.quantity <= 0) {
    throw new ApiError(
      400,
      `Sorry, ${product.name} (${selectedSize} / ${variant.color}) is out of stock.`
    );
  }

  const cart = await getOrCreateCart(req.user._id);
  const existingIndex = cart.products.findIndex(
    (entry) =>
      String(entry.productId) === String(product._id) &&
      entry.selectedSize === selectedSize &&
      entry.selectedColor.toLowerCase() === variant.color.toLowerCase()
  );

  const currentQty = existingIndex >= 0 ? cart.products[existingIndex].quantity : 0;
  const nextQty = currentQty + rawQty;

  if (nextQty > variant.quantity) {
    throw new ApiError(
      400,
      `Only ${variant.quantity} item(s) available in stock for ${selectedSize} / ${variant.color}.`
    );
  }

  if (existingIndex >= 0) {
    cart.products[existingIndex].quantity = nextQty;
  } else {
    cart.products.push({
      productId: product._id,
      quantity: nextQty,
      selectedSize,
      selectedColor: variant.color, // canonical casing from DB
    });
  }

  await cart.save();
  const payload = await buildCartResponse(cart);

  res.status(existingIndex >= 0 ? 200 : 201).json({
    success: true,
    message: existingIndex >= 0 ? 'Cart item quantity updated.' : 'Item added to cart.',
    cart: payload,
  });
});

/**
 * PATCH / PUT /api/cart/items/:itemId (Customer / authenticated)
 * Body: { quantity }
 */
const updateCartItem = asyncHandler(async (req, res) => {
  const { itemId } = req.params;
  if (!mongoose.isValidObjectId(itemId)) {
    throw new ApiError(400, 'Invalid cart item ID.');
  }

  const quantity = Number(req.body?.quantity);
  if (!Number.isInteger(quantity) || quantity < 1) {
    throw new ApiError(400, 'Quantity must be an integer of at least 1.');
  }

  const cart = await Cart.findOne({ userId: req.user._id });
  if (!cart) {
    throw new ApiError(404, 'Cart not found.');
  }

  const item = cart.products.id(itemId);
  if (!item) {
    throw new ApiError(404, 'Cart item not found.');
  }

  const product = await Product.findById(item.productId);
  if (!product || !product.isActive) {
    throw new ApiError(400, 'This product is no longer available.');
  }

  const variant = findVariant(product, item.selectedSize, item.selectedColor);
  if (!variant || variant.quantity <= 0) {
    throw new ApiError(
      400,
      `Sorry, ${product.name} (${item.selectedSize} / ${item.selectedColor}) is out of stock.`
    );
  }

  if (quantity > variant.quantity) {
    throw new ApiError(
      400,
      `Only ${variant.quantity} item(s) available in stock for ${item.selectedSize} / ${variant.color}.`
    );
  }

  item.quantity = quantity;
  await cart.save();
  const payload = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    message: 'Cart item updated.',
    cart: payload,
  });
});

/**
 * DELETE /api/cart/items/:itemId (Customer / authenticated)
 */
const removeCartItem = asyncHandler(async (req, res) => {
  const { itemId } = req.params;
  if (!mongoose.isValidObjectId(itemId)) {
    throw new ApiError(400, 'Invalid cart item ID.');
  }

  const cart = await Cart.findOne({ userId: req.user._id });
  if (!cart) {
    throw new ApiError(404, 'Cart not found.');
  }

  const item = cart.products.id(itemId);
  if (!item) {
    throw new ApiError(404, 'Cart item not found.');
  }

  item.deleteOne();
  await cart.save();
  const payload = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    message: 'Item removed from cart.',
    cart: payload,
  });
});

/**
 * DELETE /api/cart (Customer / authenticated)
 */
const clearCart = asyncHandler(async (req, res) => {
  const cart = await Cart.findOneAndUpdate(
    { userId: req.user._id },
    { $set: { products: [] } },
    { returnDocument: 'after' }
  );

  const payload = await buildCartResponse(cart);

  res.status(200).json({
    success: true,
    message: 'Cart cleared.',
    cart: payload,
  });
});

module.exports = {
  getCart,
  addToCart,
  updateCartItem,
  removeCartItem,
  clearCart,
};
