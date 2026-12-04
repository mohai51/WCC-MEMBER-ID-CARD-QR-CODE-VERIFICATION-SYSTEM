const express = require('express');
const rateLimit = require('express-rate-limit');
const Member = require('../models/Member');
const {
  getVerificationResult,
  getPhotoVersion,
  sendMemberPhoto,
} = require('../utils/memberHelpers');

const router = express.Router();

const verifyLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    verificationStatus: 'invalid',
    message: 'Too many verification requests. Please wait a moment and try again.',
    member: null,
  },
});

router.get('/:token/photo', verifyLimiter, async (req, res, next) => {
  try {
    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
    if (!token || !/^[A-Za-z0-9_-]{10,128}$/.test(token)) {
      return res.status(404).end();
    }

    const member = await Member.findOne({ verificationToken: token })
      .select('profilePhoto -_id')
      .lean();
    if (!member) {
      return res.status(404).end();
    }

    return sendMemberPhoto(req, res, member.profilePhoto, 'public, max-age=3600');
  } catch (err) {
    next(err);
  }
});

router.get('/:token', verifyLimiter, async (req, res, next) => {
  try {
    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';

    if (!token || !/^[A-Za-z0-9_-]{10,128}$/.test(token)) {
      return res.status(404).json({
        ...getVerificationResult(null),
        member: null,
      });
    }

    // Explicitly select ONLY non-sensitive public fields (exclude heavy raw base64 photo)
    const member = await Member.findOne({ verificationToken: token })
      .select('fullName memberId designation bloodGroup hasPhoto issueDate expiryDate status createdAt updatedAt -_id')
      .lean();

    const result = getVerificationResult(member);

    if (!member) {
      return res.status(404).json({
        ...result,
        member: null,
      });
    }

    let hasPhoto = member.hasPhoto;
    if (typeof hasPhoto !== 'boolean') {
      const probe = await Member.findOne({ verificationToken: token, profilePhoto: { $ne: null } })
        .select('memberId -_id')
        .lean();
      hasPhoto = Boolean(probe);
    }

    return res.json({
      ...result,
      member: {
        fullName: member.fullName,
        memberId: member.memberId,
        designation: member.designation,
        bloodGroup: member.bloodGroup,
        profilePhoto: hasPhoto
          ? `/api/verify/${encodeURIComponent(token)}/photo?v=${getPhotoVersion(member)}`
          : null,
        issueDate: member.issueDate,
        expiryDate: member.expiryDate || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
