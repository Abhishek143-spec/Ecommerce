const mongoose = require('mongoose');

const VALID_SIZES = Object.freeze(['XS', 'S', 'M', 'L', 'XL', 'XXL']);

const productImageSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: [true, 'Image URL is required.'],
      trim: true,
    },
    publicId: {
      type: String,
      trim: true,
      default: '',
    },
  },
  { _id: false }
);

const stockVariantSchema = new mongoose.Schema(
  {
    size: {
      type: String,
      required: [true, 'Variant size is required.'],
      enum: {
        values: VALID_SIZES,
        message: 'Size must be one of: XS, S, M, L, XL, XXL.',
      },
    },
    color: {
      type: String,
      required: [true, 'Variant color is required.'],
      trim: true,
      maxlength: [40, 'Color name must be at most 40 characters.'],
    },
    quantity: {
      type: Number,
      required: [true, 'Variant stock quantity is required.'],
      min: [0, 'Stock quantity cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'Stock quantity must be an integer.',
      },
      default: 0,
    },
  },
  { _id: false }
);

const normalizeImagesInput = (images) => {
  if (!Array.isArray(images)) return images;
  return images
    .map((item) => {
      if (typeof item === 'string') {
        const trimmed = item.trim();
        return trimmed ? { url: trimmed, publicId: '' } : null;
      }
      if (item && typeof item === 'object') {
        const url = String(item.url || '').trim();
        if (!url) return null;
        return {
          url,
          publicId: String(item.publicId || '').trim(),
        };
      }
      return null;
    })
    .filter(Boolean);
};

const productSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Product name is required.'],
      trim: true,
      minlength: [2, 'Product name must be at least 2 characters.'],
      maxlength: [150, 'Product name must be at most 150 characters.'],
    },
    description: {
      type: String,
      required: [true, 'Product description is required.'],
      trim: true,
      maxlength: [2000, 'Product description must be at most 2000 characters.'],
    },
    category: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Category',
      required: [true, 'Product category is required.'],
    },
    price: {
      type: Number,
      required: [true, 'Product price is required.'],
      min: [0, 'Price cannot be negative.'],
    },
    discountPrice: {
      type: Number,
      default: null,
      min: [0, 'Discount price cannot be negative.'],
      validate: {
        validator(value) {
          if (value === null || value === undefined) return true;
          return value <= this.price;
        },
        message: 'Discount price cannot exceed the regular price.',
      },
    },
    images: {
      type: [productImageSchema],
      default: [],
      set: normalizeImagesInput,
    },
    sizes: {
      type: [String],
      enum: {
        values: VALID_SIZES,
        message: 'Each size must be one of: XS, S, M, L, XL, XXL.',
      },
      default: [],
    },
    colors: {
      type: [String],
      default: [],
      set(colors) {
        if (!Array.isArray(colors)) return colors;
        return [...new Set(colors.map((c) => String(c).trim()).filter(Boolean))];
      },
    },
    // Size-wise and color-wise inventory matrix
    stock: {
      type: [stockVariantSchema],
      default: [],
      validate: {
        validator(entries) {
          const seen = new Set();
          for (const entry of entries) {
            const key = `${entry.size}:${String(entry.color || '').toLowerCase()}`;
            if (seen.has(key)) return false;
            seen.add(key);
          }
          return true;
        },
        message: 'Duplicate size and color combinations are not allowed in stock.',
      },
    },
    rating: {
      type: Number,
      default: 0,
      min: [0, 'Rating cannot be below 0.'],
      max: [5, 'Rating cannot exceed 5.'],
    },
    numReviews: {
      type: Number,
      default: 0,
      min: [0, 'Review count cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'Review count must be an integer.',
      },
    },
    popularity: {
      type: Number,
      default: 0,
      min: [0, 'Popularity cannot be negative.'],
    },
    featured: {
      type: Boolean,
      default: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      virtuals: true,
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
    toObject: {
      virtuals: true,
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

productSchema.virtual('totalStock').get(function getTotalStock() {
  if (!Array.isArray(this.stock)) return 0;
  return this.stock.reduce((sum, entry) => sum + (entry.quantity || 0), 0);
});

productSchema.index({ name: 'text', description: 'text' });
productSchema.index({ category: 1, isActive: 1 });
productSchema.index({ featured: 1, isActive: 1 });
productSchema.index({ price: 1 });
productSchema.index({ discountPrice: 1 });
productSchema.index({ popularity: -1 });
productSchema.index({ rating: -1 });
productSchema.index({ createdAt: -1 });

module.exports = mongoose.model('Product', productSchema);
