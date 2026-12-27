const multer = require('multer');
const ApiError = require('../utils/ApiError');

const ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB per image
const MAX_PRODUCT_IMAGES = 10;

const hasValidImageSignature = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return false;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return true;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return true;
  }

  // GIF: GIF87a or GIF89a
  const gifHeader = buffer.subarray(0, 6).toString('ascii');
  if (gifHeader === 'GIF87a' || gifHeader === 'GIF89a') return true;

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }

  // AVIF: ....ftypavif / ....ftypavis / ....ftypmif1
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.subarray(8, 12).toString('ascii');
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') return true;
  }

  return false;
};

const verifyImageMagicBytes = (req, _res, next) => {
  const files = req.file ? [req.file] : Array.isArray(req.files) ? req.files : [];
  for (const file of files) {
    if (!hasValidImageSignature(file.buffer)) {
      return next(
        new ApiError(
          400,
          `File "${file.originalname}" is not a valid image or its content does not match a supported image format.`
        )
      );
    }
  }
  return next();
};

const storage = multer.memoryStorage();

const fileFilter = (_req, file, cb) => {
  if (ALLOWED_MIME_TYPES.has(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new ApiError(400, `Unsupported image type: ${file.mimetype}. Allowed: JPG, PNG, WEBP, AVIF, GIF.`));
  }
};

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_PRODUCT_IMAGES,
  },
});

const handleUploadErrors = (middleware) => (req, res, next) => {
  middleware(req, res, (err) => {
    if (!err) return verifyImageMagicBytes(req, res, next);
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return next(new ApiError(400, 'Each image must be 5 MB or smaller.'));
      }
      if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(new ApiError(400, `You can upload at most ${MAX_PRODUCT_IMAGES} images at once.`));
      }
      return next(new ApiError(400, err.message));
    }
    return next(err);
  });
};

const uploadProductImages = handleUploadErrors(upload.array('images', MAX_PRODUCT_IMAGES));
const uploadCategoryImage = handleUploadErrors(upload.single('image'));

module.exports = {
  uploadProductImages,
  uploadCategoryImage,
  hasValidImageSignature,
  MAX_PRODUCT_IMAGES,
};
