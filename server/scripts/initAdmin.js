/**
 * Secure Admin Initialization Script
 *
 * Usage (set credentials via environment variables — NEVER hardcode them):
 *   $env:ADMIN_NAME="Admin Name"
 *   $env:ADMIN_EMAIL="admin@yourdomain.com"
 *   $env:ADMIN_PASSWORD="StrongPassword#123"
 *   $env:ADMIN_PHONE="9876543210"   # optional
 *   npm.cmd run init-admin
 *
 * Pass --reset-password to rotate an existing admin's password.
 */
const env = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const User = require('../models/User');

const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const PHONE_REGEX = /^[6-9]\d{9}$/;

const initAdmin = async () => {
  const shouldResetPassword = process.argv.includes('--reset-password');
  const name = String(process.env.ADMIN_NAME || 'MAA BETI Admin').trim();
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');
  const phone = process.env.ADMIN_PHONE ? String(process.env.ADMIN_PHONE).trim() : undefined;

  if (!env.mongodbUri) {
    throw new Error('MONGODB_URI is not set in server/.env.');
  }

  if (!email || !EMAIL_REGEX.test(email)) {
    throw new Error('Please provide a valid ADMIN_EMAIL environment variable.');
  }

  if (!password || password.length < 8) {
    throw new Error('Please provide ADMIN_PASSWORD (minimum 8 characters).');
  }

  if (phone && !PHONE_REGEX.test(phone)) {
    throw new Error('ADMIN_PHONE must be a valid 10-digit Indian mobile number.');
  }

  const conn = await connectDB();
  if (!conn.connected) {
    throw new Error(`Could not connect to MongoDB Atlas: ${conn.message}`);
  }

  const existing = await User.findOne({ email }).select('+password +tokenVersion');

  if (existing) {
    if (existing.role !== 'admin') {
      throw new Error(
        `A non-admin account already exists for ${email}. Refusing to escalate role automatically.`
      );
    }

    if (!shouldResetPassword) {
      console.log(`[ADMIN] Admin account already exists for ${email}. No changes made.`);
      console.log('[ADMIN] Pass --reset-password if you want to rotate the admin password.');
      return;
    }

    existing.password = password;
    existing.tokenVersion = (existing.tokenVersion ?? 0) + 1;
    await existing.save();
    console.log(`[ADMIN] Password updated and old sessions revoked for admin: ${email}`);
    return;
  }

  const adminData = {
    name,
    email,
    password,
    role: 'admin',
    addresses: [],
    isActive: true,
  };
  if (phone) adminData.phone = phone;

  const admin = await User.create(adminData);
  console.log(`[ADMIN] Admin account created successfully: ${admin.email} (id: ${admin._id})`);
};

initAdmin()
  .catch((err) => {
    console.error(`[ADMIN] Initialization failed: ${err.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectDB();
  });
