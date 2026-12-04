const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { BLOOD_GROUPS } = require('../models/Member');
const { UPLOAD_DIR } = require('../middleware/uploadMiddleware');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MOBILE_REGEX = /^(?:\+?880\s?-?1[3-9]\d{2}-?\d{6}|01[3-9]\d{2}-?\d{6}|\+?[\d\s\-()]{7,20})$/;
const MEMBER_ID_REGEX = /^[A-Za-z0-9\-_]{3,50}$/;

function generateVerificationToken() {
  return crypto.randomBytes(24).toString('base64url');
}

function buildVerificationUrl(req, token) {
  const configuredBase = (process.env.BASE_URL || '').trim().replace(/\/+$/, '');
  const reqHost = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  const reqProto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  const isConfiguredLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(configuredBase);
  const isRequestLocalhost = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(reqHost);

  const shouldIgnoreConfiguredLocalhost =
    isConfiguredLocalhost &&
    (Boolean(process.env.VERCEL) || process.env.NODE_ENV === 'production' || !isRequestLocalhost);

  const baseUrl =
    configuredBase && !shouldIgnoreConfiguredLocalhost
      ? configuredBase
      : `${reqProto}://${reqHost}`;

  return `${baseUrl}/verify/${encodeURIComponent(token)}`;
}

function getStartOfToday() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function parseDateInput(value) {
  if (!value || typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]) - 1;
    const day = Number(match[3]);
    const dt = new Date(Date.UTC(year, month, day));
    if (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month &&
      dt.getUTCDate() === day
    ) {
      return dt;
    }
    return null;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function isMemberExpired(member) {
  if (!member || !member.expiryDate) return false;
  const expiry = new Date(member.expiryDate);
  if (Number.isNaN(expiry.getTime())) return false;
  return expiry < getStartOfToday();
}

function getVerificationResult(member) {
  if (!member) {
    return {
      verificationStatus: 'invalid',
      message: 'This ID card could not be verified. Please contact the WCC authority.',
    };
  }

  if (member.status === 'inactive') {
    return {
      verificationStatus: 'inactive',
      message: 'This membership is currently inactive.',
    };
  }

  if (isMemberExpired(member)) {
    return {
      verificationStatus: 'expired',
      message: 'This membership has expired.',
    };
  }

  return {
    verificationStatus: 'active',
    message: 'This is a valid and active member ID issued by We Can Change (WCC).',
  };
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function validateMemberInput(body) {
  const errors = [];

  const fullName = typeof body.fullName === 'string' ? body.fullName.trim() : '';
  const mobileNumber = typeof body.mobileNumber === 'string' ? body.mobileNumber.trim() : '';
  const bloodGroup = typeof body.bloodGroup === 'string' ? body.bloodGroup.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const memberId = typeof body.memberId === 'string' ? body.memberId.trim().toUpperCase() : '';
  const designation =
    typeof body.designation === 'string' && body.designation.trim()
      ? body.designation.trim()
      : 'General Member';
  const status = typeof body.status === 'string' ? body.status.trim().toLowerCase() : 'active';
  const issueDateRaw = typeof body.issueDate === 'string' ? body.issueDate.trim() : '';
  const expiryDateRaw = typeof body.expiryDate === 'string' ? body.expiryDate.trim() : '';

  if (fullName.length < 2 || fullName.length > 120) {
    errors.push('Full name must be between 2 and 120 characters.');
  }

  const digitsOnly = mobileNumber.replace(/\D/g, '');
  if (!mobileNumber || !MOBILE_REGEX.test(mobileNumber) || digitsOnly.length < 7 || digitsOnly.length > 15) {
    errors.push('Please enter a valid mobile number (e.g., 01712345678 or +8801712345678).');
  }

  if (!BLOOD_GROUPS.includes(bloodGroup)) {
    errors.push('Please select a valid blood group.');
  }

  if (!email || !EMAIL_REGEX.test(email) || email.length > 160) {
    errors.push('Please enter a valid email address.');
  }

  if (!memberId || !MEMBER_ID_REGEX.test(memberId)) {
    errors.push('Member ID must be 3-50 characters (letters, numbers, hyphens, or underscores).');
  }

  if (!designation || designation.length > 100) {
    errors.push('Designation is required (max 100 characters).');
  }

  if (!['active', 'inactive'].includes(status)) {
    errors.push('Membership status must be active or inactive.');
  }

  const issueDate = parseDateInput(issueDateRaw);
  if (!issueDate) {
    errors.push('Please provide a valid issue date.');
  }

  let expiryDate = new Date(Date.UTC(2031, 11, 31));
  if (expiryDateRaw) {
    expiryDate = parseDateInput(expiryDateRaw);
    if (!expiryDate) {
      errors.push('Please provide a valid expiry date.');
    } else if (issueDate && expiryDate < issueDate) {
      errors.push('Expiry date cannot be earlier than the issue date.');
    }
  }

  return {
    errors,
    data: {
      fullName,
      mobileNumber,
      bloodGroup,
      email,
      memberId,
      designation,
      status,
      issueDate,
      expiryDate,
    },
  };
}

function withAllowDiskUse(query) {
  if (query && typeof query.allowDiskUse === 'function') {
    return query.allowDiskUse(true);
  }
  return query;
}

function getPhotoVersion(memberDoc) {
  const ts = memberDoc && (memberDoc.updatedAt || memberDoc.createdAt);
  const ms = ts ? new Date(ts).getTime() : 0;
  return Number.isNaN(ms) ? 0 : ms;
}

async function resolvePhotoPresenceMap(MemberModel, docs) {
  const unknownIds = docs.filter((d) => typeof d.hasPhoto !== 'boolean').map((d) => d._id);
  const photoSet = new Set();
  if (unknownIds.length === 0) return photoSet;

  const matches = await MemberModel.find({
    _id: { $in: unknownIds },
    profilePhoto: { $ne: null },
  })
    .select('_id')
    .lean();

  matches.forEach((m) => photoSet.add(String(m._id)));
  return photoSet;
}

function docHasPhoto(memberDoc, fallbackSet) {
  if (typeof memberDoc.hasPhoto === 'boolean') return memberDoc.hasPhoto;
  if (fallbackSet && fallbackSet.has(String(memberDoc._id))) return true;
  return Boolean(memberDoc.profilePhoto);
}

function sendMemberPhoto(req, res, profilePhoto, cacheControl = 'private, max-age=86400') {
  if (!profilePhoto || typeof profilePhoto !== 'string') {
    return res.status(404).end();
  }

  if (profilePhoto.startsWith('data:')) {
    const match = /^data:([^;,]+);base64,(.+)$/s.exec(profilePhoto);
    if (!match) return res.status(404).end();
    const mimetype = match[1];
    const buffer = Buffer.from(match[2], 'base64');
    const etag = `"photo-${crypto.createHash('sha1').update(buffer).digest('hex')}"`;

    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('ETag', etag);
    if (req.headers['if-none-match'] === etag) {
      return res.status(304).end();
    }
    res.setHeader('Content-Type', mimetype);
    res.setHeader('Content-Length', buffer.length);
    return res.send(buffer);
  }

  if (profilePhoto.startsWith('/uploads/')) {
    const filename = path.basename(profilePhoto);
    const fullPath = path.join(UPLOAD_DIR, filename);
    if (!filename || !fullPath.startsWith(UPLOAD_DIR + path.sep) || !fs.existsSync(fullPath)) {
      return res.status(404).end();
    }
    res.setHeader('Cache-Control', cacheControl);
    return res.sendFile(fullPath);
  }

  if (/^https?:\/\//i.test(profilePhoto)) {
    return res.redirect(profilePhoto);
  }

  return res.status(404).end();
}

module.exports = {
  generateVerificationToken,
  buildVerificationUrl,
  getStartOfToday,
  isMemberExpired,
  getVerificationResult,
  escapeRegex,
  validateMemberInput,
  withAllowDiskUse,
  getPhotoVersion,
  resolvePhotoPresenceMap,
  docHasPhoto,
  sendMemberPhoto,
};
