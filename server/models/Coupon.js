const mongoose = require('mongoose');

const couponUsageSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    count: {
      type: Number,
      default: 1,
      min: [1, 'Usage count must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'Usage count must be an integer.',
      },
    },
  },
  { _id: false }
);

const couponSchema = new mongoose.Schema(
  {
    code: {
      type: String,
      required: [true, 'Coupon code is required.'],
      unique: true,
      uppercase: true,
      trim: true,
      minlength: [3, 'Coupon code must be at least 3 characters.'],
      maxlength: [30, 'Coupon code must be at most 30 characters.'],
      match: [/^[A-Z0-9_-]+$/, 'Coupon code can only contain letters, numbers, hyphens, and underscores.'],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [200, 'Description must be at most 200 characters.'],
      default: '',
    },
    discountType: {
      type: String,
      enum: {
        values: ['percent', 'flat'],
        message: 'Discount type must be either percent or flat.',
      },
      default: 'percent',
    },
    discount: {
      type: Number,
      required: [true, 'Discount value is required.'],
      min: [0.01, 'Discount must be greater than 0.'],
      validate: {
        validator(value) {
          if (this.discountType === 'percent') {
            return value <= 100;
          }
          return true;
        },
        message: 'Percentage discount cannot exceed 100%.',
      },
    },
    minOrderAmount: {
      type: Number,
      min: [0, 'Minimum order amount cannot be negative.'],
      default: 0,
    },
    maxDiscountAmount: {
      type: Number,
      min: [0, 'Maximum discount amount cannot be negative.'],
      default: null,
    },
    expiryDate: {
      type: Date,
      required: [true, 'Expiry date is required.'],
    },
    usageLimit: {
      type: Number,
      min: [1, 'Usage limit must be at least 1.'],
      validate: {
        validator(value) {
          if (value === null || value === undefined) return true;
          return Number.isInteger(value);
        },
        message: 'Usage limit must be an integer.',
      },
      default: null,
    },
    usedCount: {
      type: Number,
      min: [0, 'Used count cannot be negative.'],
      validate: {
        validator: Number.isInteger,
        message: 'Used count must be an integer.',
      },
      default: 0,
    },
    perUserLimit: {
      type: Number,
      min: [1, 'Per-customer usage limit must be at least 1.'],
      validate: {
        validator(value) {
          if (value === null || value === undefined) return true;
          return Number.isInteger(value);
        },
        message: 'Per-customer usage limit must be an integer.',
      },
      default: 1,
    },
    usedBy: {
      type: [couponUsageSchema],
      default: [],
      select: false,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.usedBy;
        delete ret.__v;
        return ret;
      },
    },
  }
);

couponSchema.index({ isActive: 1, expiryDate: 1 });

module.exports = mongoose.model('Coupon', couponSchema);
