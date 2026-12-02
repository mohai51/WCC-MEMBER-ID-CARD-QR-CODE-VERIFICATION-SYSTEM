const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB

const ALLOWED_MIME_TO_EXT = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'image/webp': ['.webp'],
};

function fileFilter(_req, file, cb) {
  const ext = path.extname(file.originalname).toLowerCase();
  const allowedExts = ALLOWED_MIME_TO_EXT[file.mimetype];

  if (!allowedExts || !allowedExts.includes(ext)) {
    const err = new Error('Only JPG, JPEG, PNG, and WebP images are allowed.');
    err.status = 400;
    return cb(err);
  }
  cb(null, true);
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter,
});

function hasValidImageSignature(buf) {
  if (!buf || buf.length < 4) return false;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  return false;
}

function handleProfilePhotoUpload(req, res, next) {
  upload.single('profilePhoto')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Profile photo must be 2 MB or smaller.' });
      }
      return res.status(err.status || 400).json({ error: err.message || 'Invalid file upload.' });
    }

    if (req.file && !hasValidImageSignature(req.file.buffer)) {
      return res.status(400).json({ error: 'Uploaded file is not a valid JPG, PNG, or WebP image.' });
    }

    next();
  });
}

function persistUploadedImage(file) {
  if (!file || !file.buffer) return null;

  // Vercel serverless filesystem is read-only; persist photo safely as Data URI in MongoDB
  if (process.env.VERCEL) {
    return `data:${file.mimetype};base64,${file.buffer.toString('base64')}`;
  }

  if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  }

  const ext = path.extname(file.originalname).toLowerCase();
  const safeExt = ['.jpg', '.jpeg', '.png', '.webp'].includes(ext) ? ext : '.img';
  const uniqueName = `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${safeExt}`;
  const destPath = path.join(UPLOAD_DIR, uniqueName);
  fs.writeFileSync(destPath, file.buffer);
  return `/uploads/${uniqueName}`;
}

function deleteUploadedFile(photoUrl) {
  if (!photoUrl || typeof photoUrl !== 'string') return;
  if (!photoUrl.startsWith('/uploads/') || process.env.VERCEL) return;

  const filename = path.basename(photoUrl);
  if (!filename || filename === '.' || filename === '..') return;
  const fullPath = path.join(UPLOAD_DIR, filename);
  if (fullPath.startsWith(UPLOAD_DIR + path.sep) && fs.existsSync(fullPath)) {
    fs.unlink(fullPath, () => {});
  }
}

module.exports = {
  UPLOAD_DIR,
  handleProfilePhotoUpload,
  persistUploadedImage,
  deleteUploadedFile,
};
