const cloudinary = require('cloudinary').v2;
const env = require('./env');
const ApiError = require('../utils/ApiError');

const isCloudinaryConfigured = () =>
  Boolean(env.cloudinary.cloudName && env.cloudinary.apiKey && env.cloudinary.apiSecret);

const configureCloudinary = () => {
  if (!isCloudinaryConfigured()) {
    return false;
  }

  cloudinary.config({
    cloud_name: env.cloudinary.cloudName,
    api_key: env.cloudinary.apiKey,
    api_secret: env.cloudinary.apiSecret,
    secure: true,
  });

  return true;
};

const ensureConfigured = () => {
  if (!configureCloudinary()) {
    throw new ApiError(
      503,
      'Cloudinary is not configured. Please add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET to server/.env.'
    );
  }
};

const uploadImageBuffer = (buffer, options = {}) => {
  ensureConfigured();

  const folder = options.folder || env.cloudinary.folder;

  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder,
        resource_type: 'image',
        transformation: [{ quality: 'auto', fetch_format: 'auto' }],
      },
      (error, result) => {
        if (error) {
          return reject(new ApiError(502, `Image upload failed: ${error.message}`));
        }
        resolve({
          url: result.secure_url,
          publicId: result.public_id,
        });
      }
    );

    stream.end(buffer);
  });
};

const deleteImage = async (publicId) => {
  if (!publicId || !configureCloudinary()) return null;

  try {
    return await cloudinary.uploader.destroy(publicId, { resource_type: 'image' });
  } catch (err) {
    console.error(`[CLOUDINARY] Failed to delete image (${publicId}): ${err.message}`);
    return null;
  }
};

module.exports = {
  cloudinary,
  isCloudinaryConfigured,
  uploadImageBuffer,
  deleteImage,
};
