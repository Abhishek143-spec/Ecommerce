/**
 * Idempotent Seed Script: Default Store Coupons
 *
 * Usage: npm.cmd run seed-coupons
 */
const { connectDB, disconnectDB } = require('../config/db');
const Coupon = require('../models/Coupon');

const futureDate = (days) => {
  const d = new Date(Date.now() + days * 864e5);
  d.setUTCHours(23, 59, 59, 999);
  return d;
};

const DEFAULT_COUPONS = [
  {
    code: 'WELCOME10',
    description: '10% off your first order (up to ₹500).',
    discountType: 'percent',
    discount: 10,
    minOrderAmount: 0,
    maxDiscountAmount: 500,
    expiryDate: futureDate(365),
    usageLimit: null,
    perUserLimit: 1,
    isActive: true,
  },
  {
    code: 'BETI250',
    description: 'Flat ₹250 off on orders above ₹1,999.',
    discountType: 'flat',
    discount: 250,
    minOrderAmount: 1999,
    maxDiscountAmount: null,
    expiryDate: futureDate(180),
    usageLimit: null,
    perUserLimit: 1,
    isActive: true,
  },
];

const seedCoupons = async () => {
  const conn = await connectDB();
  if (!conn.connected) {
    throw new Error(`Could not connect to MongoDB Atlas: ${conn.message}`);
  }

  let created = 0;
  let skipped = 0;

  for (const data of DEFAULT_COUPONS) {
    const existing = await Coupon.findOne({ code: data.code }).lean();
    if (existing) {
      skipped += 1;
      continue;
    }
    await Coupon.create(data);
    created += 1;
  }

  console.log(`[SEED COUPONS] Done. Created: ${created}, skipped (existing): ${skipped}.`);
};

seedCoupons()
  .catch((err) => {
    console.error(`[SEED COUPONS] Failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB();
  });
