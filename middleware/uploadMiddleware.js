const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');

const UPLOAD_DIR = path.join(__dirname, '..', 'uploads');
const MAX_FILE_SIZE = 2 * 1024 * 1024; // 2 MB for direct file upload
const MAX_REMOTE_IMAGE_SIZE = 5 * 1024 * 1024; // 5 MB for Google Drive / URL fetch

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

function detectImageFormat(buf) {
  if (!buf || buf.length < 4) return null;

  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mimetype: 'image/jpeg', ext: '.jpg' };
  }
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
    return { mimetype: 'image/png', ext: '.png' };
  }
  // WebP: RIFF....WEBP
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimetype: 'image/webp', ext: '.webp' };
  }
  return null;
}

function isBlockedHostname(hostname) {
  const host = (hostname || '').toLowerCase();
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '::1' ||
    host === '[::1]' ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  if (/^(127\.|10\.|192\.168\.|169\.254\.|0\.)/.test(host)) return true;
  const match172 = /^172\.(\d+)\./.exec(host);
  if (match172 && Number(match172[1]) >= 16 && Number(match172[1]) <= 31) return true;
  return false;
}

function extractGoogleDriveFileId(urlObj) {
  const host = urlObj.hostname.toLowerCase();
  const isDriveHost =
    host === 'drive.google.com' ||
    host === 'docs.google.com' ||
    host === 'drive.usercontent.google.com' ||
    host.endsWith('.googleusercontent.com');

  if (!isDriveHost) return null;

  // Matches /file/d/<ID>, /file/u/0/d/<ID>, /d/<ID>=w1000
  const dPathMatch = /\/d\/([A-Za-z0-9_-]{10,})/.exec(urlObj.pathname);
  if (dPathMatch) return dPathMatch[1];

  const idParam = urlObj.searchParams.get('id');
  if (idParam && /^[A-Za-z0-9_-]{10,}$/.test(idParam)) return idParam;

  return null;
}

async function downloadAndValidateImage(targetUrl) {
  const res = await fetch(targetUrl, {
    redirect: 'follow',
    signal: AbortSignal.timeout(10000),
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Accept: 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
    },
  });

  if (!res.ok) {
    return { error: `HTTP ${res.status}` };
  }

  const contentLength = Number(res.headers.get('content-length') || 0);
  if (contentLength > MAX_REMOTE_IMAGE_SIZE) {
    return { error: 'Image exceeds 5 MB limit' };
  }

  const arrayBuffer = await res.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  if (buffer.length > MAX_REMOTE_IMAGE_SIZE) {
    return { error: 'Image exceeds 5 MB limit' };
  }

  const detected = detectImageFormat(buffer);
  if (!detected) {
    const contentType = res.headers.get('content-type') || 'unknown';
    return { error: `Not a JPG/PNG/WebP image (${contentType})` };
  }

  return {
    file: {
      buffer,
      mimetype: detected.mimetype,
      originalname: `drive-photo${detected.ext}`,
    },
  };
}

async function fetchImageFromUrl(rawUrl) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    const err = new Error('Please provide a valid image or Google Drive URL.');
    err.status = 400;
    throw err;
  }

  const trimmed = rawUrl.trim();
  const normalizedUrl = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed;
  try {
    parsed = new URL(normalizedUrl);
  } catch (_err) {
    const err = new Error('Invalid photo URL format.');
    err.status = 400;
    throw err;
  }

  if (!['http:', 'https:'].includes(parsed.protocol)) {
    const err = new Error('Photo URL must start with http:// or https://');
    err.status = 400;
    throw err;
  }

  if (isBlockedHostname(parsed.hostname)) {
    const err = new Error('Local or private network URLs are not allowed.');
    err.status = 400;
    throw err;
  }

  const driveFileId = extractGoogleDriveFileId(parsed);
  const candidates = driveFileId
    ? [
        `https://lh3.googleusercontent.com/d/${encodeURIComponent(driveFileId)}=w1000`,
        `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveFileId)}&sz=w1000`,
        `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveFileId)}&export=download&confirm=t`,
        `https://drive.google.com/uc?export=download&id=${encodeURIComponent(driveFileId)}`,
        `https://drive.google.com/uc?export=view&id=${encodeURIComponent(driveFileId)}`,
      ]
    : [parsed.toString()];

  let lastReason = '';
  for (const candidateUrl of candidates) {
    try {
      const outcome = await downloadAndValidateImage(candidateUrl);
      if (outcome && outcome.file) {
        return outcome.file;
      }
      if (outcome && outcome.error) {
        lastReason = outcome.error;
      }
    } catch (candidateErr) {
      lastReason = candidateErr.message || 'Fetch error';
    }
  }

  const err = new Error(
    driveFileId
      ? `Could not fetch an image from this Google Drive link (${lastReason || 'access denied'}). Make sure you pasted a direct image file link (not a folder) and sharing is "Anyone with the link".`
      : `Could not fetch a valid JPG, PNG, or WebP image from that URL (${lastReason || 'invalid response'}).`
  );
  err.status = 400;
  throw err;
}

function handleProfilePhotoUpload(req, res, next) {
  upload.single('profilePhoto')(req, res, (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: 'Profile photo must be 2 MB or smaller.' });
      }
      return res.status(err.status || 400).json({ error: err.message || 'Invalid file upload.' });
    }

    if (req.file && !detectImageFormat(req.file.buffer)) {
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
  fetchImageFromUrl,
  persistUploadedImage,
  deleteUploadedFile,
};
