const crypto = require('crypto');
const mongoose = require('mongoose');

const VALID_SIZES = Object.freeze(['XS', 'S', 'M', 'L', 'XL', 'XXL']);
const PAYMENT_STATUSES = Object.freeze(['Pending', 'Paid', 'Failed', 'Refunded']);
const ORDER_STATUSES = Object.freeze(['Placed', 'Processing', 'Shipped', 'Delivered', 'Cancelled']);
const PAYMENT_METHODS = Object.freeze(['COD', 'UPI', 'Card', 'NetBanking']);

const orderItemSchema = new mongoose.Schema(
  {
    productId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      required: [true, 'Product reference is required.'],
    },
    name: {
      type: String,
      required: [true, 'Product name snapshot is required.'],
      trim: true,
    },
    image: {
      type: String,
      trim: true,
      default: '',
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
    price: {
      type: Number,
      required: [true, 'Unit price snapshot is required.'],
      min: [0, 'Unit price cannot be negative.'],
    },
  },
  { _id: false }
);

const shippingAddressSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: [true, 'Recipient full name is required.'],
      trim: true,
      maxlength: [100, 'Full name must be at most 100 characters.'],
    },
    email: {
      type: String,
      trim: true,
      lowercase: true,
      match: [/^\S+@\S+\.\S+$/, 'Please enter a valid email address.'],
    },
    phone: {
      type: String,
      required: [true, 'Recipient phone number is required.'],
      trim: true,
      match: [/^[6-9]\d{9}$/, 'Please enter a valid 10-digit Indian mobile number.'],
    },
    address: {
      type: String,
      required: [true, 'Street address is required.'],
      trim: true,
      maxlength: [300, 'Address must be at most 300 characters.'],
    },
    city: {
      type: String,
      required: [true, 'City is required.'],
      trim: true,
      maxlength: [80, 'City must be at most 80 characters.'],
    },
    state: {
      type: String,
      required: [true, 'State is required.'],
      trim: true,
      maxlength: [80, 'State must be at most 80 characters.'],
    },
    pincode: {
      type: String,
      required: [true, 'Pincode is required.'],
      trim: true,
      match: [/^[1-9]\d{5}$/, 'Please enter a valid 6-digit Indian pincode.'],
    },
  },
  { _id: false }
);

const generateOrderNumber = () => {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `MB-${ts}-${rand}`;
};

const orderSchema = new mongoose.Schema(
  {
    orderNumber: {
      type: String,
      unique: true,
      trim: true,
      default: generateOrderNumber,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'User reference is required.'],
    },
    orderItems: {
      type: [orderItemSchema],
      required: [true, 'Order items are required.'],
      validate: {
        validator(items) {
          return Array.isArray(items) && items.length > 0;
        },
        message: 'An order must contain at least one item.',
      },
    },
    shippingAddress: {
      type: shippingAddressSchema,
      required: [true, 'Shipping address is required.'],
    },
    couponId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Coupon',
      default: null,
    },
    couponCode: {
      type: String,
      trim: true,
      uppercase: true,
      default: null,
    },
    idempotencyKey: {
      type: String,
      trim: true,
      maxlength: [100, 'Idempotency key must be at most 100 characters.'],
      default: null,
    },
    subtotal: {
      type: Number,
      min: [0, 'Subtotal cannot be negative.'],
      default: 0,
    },
    discountAmount: {
      type: Number,
      min: [0, 'Discount amount cannot be negative.'],
      default: 0,
    },
    shippingAmount: {
      type: Number,
      min: [0, 'Shipping amount cannot be negative.'],
      default: 0,
    },
    totalAmount: {
      type: Number,
      required: [true, 'Total amount is required.'],
      min: [0, 'Total amount cannot be negative.'],
    },
    paymentMethod: {
      type: String,
      enum: {
        values: PAYMENT_METHODS,
        message: 'Payment method must be one of: COD, UPI, Card, NetBanking.',
      },
      default: 'COD',
    },
    paymentStatus: {
      type: String,
      enum: {
        values: PAYMENT_STATUSES,
        message: 'Payment status must be one of: Pending, Paid, Failed, Refunded.',
      },
      default: 'Pending',
    },
    orderStatus: {
      type: String,
      enum: {
        values: ORDER_STATUSES,
        message: 'Order status must be one of: Placed, Processing, Shipped, Delivered, Cancelled.',
      },
      default: 'Placed',
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    cancellationReason: {
      type: String,
      trim: true,
      maxlength: [300, 'Cancellation reason must be at most 300 characters.'],
      default: '',
    },
    stockRestored: {
      type: Boolean,
      default: false,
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

orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ orderStatus: 1 });
orderSchema.index({ orderStatus: 1, createdAt: -1 });
orderSchema.index({ paymentStatus: 1 });
orderSchema.index(
  { userId: 1, idempotencyKey: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKey: { $type: 'string' } },
  }
);

module.exports = mongoose.model('Order', orderSchema);
