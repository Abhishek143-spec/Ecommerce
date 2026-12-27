const mongoose = require('mongoose');

const VALID_SIZES = Object.freeze(['XS', 'S', 'M', 'L', 'XL', 'XXL']);

const cartItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required.'],
    },
    quantity: {
      type: Number,
      required: [true, 'Quantity is required.'],
      min: [1, 'Quantity must be at least 1.'],
      validate: {
        validator: Number.isInteger,
        message: 'Quantity must be an integer.',
      },
    },
    selectedSize: {
      type: String,
      required: [true, 'Selected size is required.'],
      enum: {
        values: VALID_SIZES,
        message: 'Selected size must be one of: XS, S, M, L, XL, XXL.',
      },
    },
    selectedColor: {
      type: String,
      required: [true, 'Selected color is required.'],
      trim: true,
      maxlength: [40, 'Selected color must be at most 40 characters.'],
    },
  },
  { _id: true }
);

const cartSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required.'],
      unique: true,
    },
    products: {
      type: [cartItemSchema],
      default: [],
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

module.exports = mongoose.model('Cart', cartSchema);
