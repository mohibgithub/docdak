const multer = require('multer');

const MAX_SIZE_MB = 10;
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/jpg', 'application/pdf'];
const ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.pdf'];

// Store file in memory (we'll upload to Supabase Storage directly)
const storage = multer.memoryStorage();

function fileFilter(_req, file, cb) {
  const ext = '.' + file.originalname.split('.').pop().toLowerCase();

  if (!ALLOWED_TYPES.includes(file.mimetype) || !ALLOWED_EXTENSIONS.includes(ext)) {
    return cb(
      new multer.MulterError('LIMIT_UNEXPECTED_FILE', `Only JPG, PNG, PDF files allowed. Got: ${file.mimetype}`),
      false
    );
  }
  cb(null, true);
}

const upload = multer({
  storage,
  fileFilter,
  limits: {
    fileSize: MAX_SIZE_MB * 1024 * 1024, // 10 MB
    files: 1,
  },
});

// Error handler for multer
function handleUploadError(err, _req, res, next) {
  if (err instanceof multer.MulterError) {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ success: false, error: `File too large. Maximum size is ${MAX_SIZE_MB}MB.` });
    }
    return res.status(400).json({ success: false, error: err.message });
  }
  next(err);
}

module.exports = { upload, handleUploadError };
