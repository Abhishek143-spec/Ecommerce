const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('../utils/ApiError');
const asyncHandler = require('../utils/asyncHandler');
const {
  signAccessToken,
  getCookieOptions,
  getClearCookieOptions,
  hashResetToken,
  generateResetToken,
} = require('../utils/jwt');
const { sendWelcomeEmail, sendPasswordResetEmail } = require('../services/emailService');

const EMAIL_REGEX = /^\S+@\S+\.\S+$/;
const PHONE_REGEX = /^[6-9]\d{9}$/;
const PINCODE_REGEX = /^[1-9]\d{5}$/;

const normalizeEmail = (email) => String(email || '').trim().toLowerCase();

const sendAuthResponse = (res, statusCode, message, user) => {
  const token = signAccessToken(user);
  res.cookie(env.cookieName, token, getCookieOptions());

  res.status(statusCode).json({
    success: true,
    message,
    token,
    user: user.toJSON(),
  });
};

const MAX_ADDRESSES = 10;

const validateAddresses = (addresses) => {
  if (!Array.isArray(addresses)) {
    throw new ApiError(400, 'Addresses must be an array.');
  }

  if (addresses.length > MAX_ADDRESSES) {
    throw new ApiError(400, `You can save at most ${MAX_ADDRESSES} addresses.`);
  }

  return addresses.map((entry, idx) => {
    if (!entry || typeof entry !== 'object') {
      throw new ApiError(400, `Address at index ${idx} must be an object.`);
    }

    const address = String(entry.address || '').trim();
    const city = String(entry.city || '').trim();
    const state = String(entry.state || '').trim();
    const pincode = String(entry.pincode || '').trim();
    const label = String(entry.label || 'Home').trim();
    const phone = entry.phone !== undefined ? String(entry.phone || '').trim() : undefined;

    if (!address || !city || !state || !pincode) {
      throw new ApiError(
        400,
        `Address at index ${idx} must include address, city, state, and pincode.`
      );
    }

    if (!PINCODE_REGEX.test(pincode)) {
      throw new ApiError(400, `Address at index ${idx} has an invalid 6-digit pincode.`);
    }

    if (phone && !PHONE_REGEX.test(phone)) {
      throw new ApiError(
        400,
        `Address at index ${idx} has an invalid 10-digit Indian mobile number.`
      );
    }

    const cleaned = {
      label: label || 'Home',
      address,
      city,
      state,
      pincode,
      isDefault: Boolean(entry.isDefault),
    };
    if (phone) cleaned.phone = phone;
    return cleaned;
  });
};

/**
 * POST /api/auth/register
 * Public customer registration. Never allows registering with the admin role.
 */
const register = asyncHandler(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const phone = req.body?.phone !== undefined ? String(req.body.phone || '').trim() : undefined;
  const confirmPassword =
    req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : undefined;

  if (!name || name.length < 2) {
    throw new ApiError(400, 'Name is required and must be at least 2 characters.');
  }

  if (!email || !EMAIL_REGEX.test(email)) {
    throw new ApiError(400, 'Please enter a valid email address.');
  }

  if (phone && !PHONE_REGEX.test(phone)) {
    throw new ApiError(400, 'Please enter a valid 10-digit Indian mobile number.');
  }

  if (!password || password.length < 6) {
    throw new ApiError(400, 'Password is required and must be at least 6 characters.');
  }

  if (confirmPassword !== undefined && password !== confirmPassword) {
    throw new ApiError(400, 'Passwords do not match.');
  }

  const existing = await User.findOne({ email }).lean();
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists.');
  }

  // Explicitly force role to 'customer' — ignore any role sent by client
  const userData = {
    name,
    email,
    password,
    role: 'customer',
    addresses: [],
  };
  if (phone) userData.phone = phone;

  const user = await User.create(userData);
  // Non-blocking welcome email (failures never interrupt registration)
  sendWelcomeEmail(user).catch(() => {});
  sendAuthResponse(res, 201, 'Account created successfully.', user);
});

/**
 * POST /api/auth/login
 * Customer and admin login using bcrypt password verification.
 */
const login = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const password = String(req.body?.password || '');

  if (!email || !EMAIL_REGEX.test(email) || !password) {
    throw new ApiError(400, 'Please provide a valid email and password.');
  }

  const user = await User.findOne({ email }).select('+password +tokenVersion');
  if (!user) {
    throw new ApiError(401, 'Invalid email or password.');
  }

  const isMatch = await user.comparePassword(password);
  if (!isMatch) {
    throw new ApiError(401, 'Invalid email or password.');
  }

  if (!user.isActive) {
    throw new ApiError(403, 'Your account has been deactivated. Please contact support.');
  }

  sendAuthResponse(res, 200, 'Logged in successfully.', user);
});

/**
 * POST /api/auth/logout
 * Clears auth cookie and increments tokenVersion to invalidate existing JWTs.
 */
const logout = asyncHandler(async (req, res) => {
  if (req.user) {
    await User.findByIdAndUpdate(req.user._id, { $inc: { tokenVersion: 1 } });
  }

  res.clearCookie(env.cookieName, getClearCookieOptions());
  res.status(200).json({
    success: true,
    message: 'Logged out successfully.',
  });
});

/**
 * GET /api/auth/me
 * Returns the currently logged-in user's profile (never includes password).
 */
const getProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  res.status(200).json({
    success: true,
    user: user.toJSON(),
  });
});

/**
 * PATCH /api/auth/me (also PUT /api/auth/me)
 * Updates whitelisted profile fields only (never allows role/password/email escalation).
 */
const updateProfile = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id);
  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  const updates = {};

  if (req.body?.name !== undefined) {
    const name = String(req.body.name || '').trim();
    if (!name || name.length < 2) {
      throw new ApiError(400, 'Name must be at least 2 characters.');
    }
    updates.name = name;
  }

  if (req.body?.phone !== undefined) {
    const phone = String(req.body.phone || '').trim();
    if (phone && !PHONE_REGEX.test(phone)) {
      throw new ApiError(400, 'Please enter a valid 10-digit Indian mobile number.');
    }
    updates.phone = phone || undefined;
  }

  if (req.body?.addresses !== undefined) {
    updates.addresses = validateAddresses(req.body.addresses);
  }

  if (Object.keys(updates).length === 0) {
    throw new ApiError(400, 'No valid profile fields provided for update.');
  }

  Object.assign(user, updates);
  await user.save();

  res.status(200).json({
    success: true,
    message: 'Profile updated successfully.',
    user: user.toJSON(),
  });
});

/**
 * PATCH /api/auth/change-password
 * Verifies current password, updates hash, invalidates old sessions, and issues fresh session.
 */
const changePassword = asyncHandler(async (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');
  const confirmPassword =
    req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : undefined;

  if (!currentPassword || !newPassword) {
    throw new ApiError(400, 'Current password and new password are required.');
  }

  if (newPassword.length < 6) {
    throw new ApiError(400, 'New password must be at least 6 characters.');
  }

  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    throw new ApiError(400, 'New passwords do not match.');
  }

  if (currentPassword === newPassword) {
    throw new ApiError(400, 'New password must be different from your current password.');
  }

  const user = await User.findById(req.user._id).select('+password +tokenVersion');
  if (!user) {
    throw new ApiError(404, 'User not found.');
  }

  const isMatch = await user.comparePassword(currentPassword);
  if (!isMatch) {
    throw new ApiError(401, 'Current password is incorrect.');
  }

  user.password = newPassword;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();

  sendAuthResponse(res, 200, 'Password changed successfully.', user);
});

/**
 * POST /api/auth/forgot-password
 * Generates a hashed, short-lived password reset token without revealing account existence.
 */
const forgotPassword = asyncHandler(async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  if (!email || !EMAIL_REGEX.test(email)) {
    throw new ApiError(400, 'Please enter a valid email address.');
  }

  const user = await User.findOne({ email }).select(
    '+passwordResetTokenHash +passwordResetExpires'
  );

  let devResetToken = null;
  let expiresAt = null;

  if (user && user.isActive) {
    const generated = generateResetToken();
    user.passwordResetTokenHash = generated.tokenHash;
    user.passwordResetExpires = generated.expiresAt;
    await user.save({ validateBeforeSave: false });

    // Non-blocking reset email to the stored DB email (never logs the raw token)
    sendPasswordResetEmail(user, generated.rawToken, 15).catch(() => {});

    if (!env.isProduction) {
      devResetToken = generated.rawToken;
      expiresAt = generated.expiresAt.toISOString();
      console.log(
        `[AUTH] Password reset request processed (development only) for ${email}. Expires: ${expiresAt}`
      );
    }
  }

  const payload = {
    success: true,
    message:
      'If an account with that email exists, password reset instructions have been generated.',
  };

  // Expose raw token ONLY in non-production environments (no email provider configured yet)
  if (devResetToken) {
    payload.resetToken = devResetToken;
    payload.expiresAt = expiresAt;
  }

  res.status(200).json(payload);
});

/**
 * POST /api/auth/reset-password/:token
 * Verifies SHA-256 reset token + expiry, updates password, clears reset token, revokes old JWTs.
 */
const resetPassword = asyncHandler(async (req, res) => {
  const rawToken = String(req.params.token || '').trim();
  const newPassword = String(req.body?.password || req.body?.newPassword || '');
  const confirmPassword =
    req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : undefined;

  if (!rawToken) {
    throw new ApiError(400, 'Password reset token is required.');
  }

  if (!newPassword || newPassword.length < 6) {
    throw new ApiError(400, 'New password must be at least 6 characters.');
  }

  if (confirmPassword !== undefined && newPassword !== confirmPassword) {
    throw new ApiError(400, 'Passwords do not match.');
  }

  const tokenHash = hashResetToken(rawToken);
  const user = await User.findOne({
    passwordResetTokenHash: tokenHash,
    passwordResetExpires: { $gt: new Date() },
  }).select('+password +tokenVersion +passwordResetTokenHash +passwordResetExpires');

  if (!user) {
    throw new ApiError(400, 'Password reset token is invalid or has expired.');
  }

  user.password = newPassword;
  user.passwordResetTokenHash = null;
  user.passwordResetExpires = null;
  user.tokenVersion = (user.tokenVersion ?? 0) + 1;
  await user.save();

  res.clearCookie(env.cookieName, getClearCookieOptions());

  res.status(200).json({
    success: true,
    message: 'Password has been reset successfully. Please log in with your new password.',
  });
});

/**
 * GET /api/auth/admin-check
 * Role-based authorization verification endpoint (admin only).
 */
const adminCheck = asyncHandler(async (req, res) => {
  res.status(200).json({
    success: true,
    message: 'Admin access verified.',
    user: {
      id: req.user._id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
    },
  });
});

module.exports = {
  register,
  login,
  logout,
  getProfile,
  updateProfile,
  changePassword,
  forgotPassword,
  resetPassword,
  adminCheck,
};
