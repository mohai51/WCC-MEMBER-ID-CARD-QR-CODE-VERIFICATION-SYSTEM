const express = require('express');
const rateLimit = require('express-rate-limit');
const Member = require('../models/Member');
const { getVerificationResult } = require('../utils/memberHelpers');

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

router.get('/:token', verifyLimiter, async (req, res, next) => {
  try {
    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';

    if (!token || !/^[A-Za-z0-9_-]{10,128}$/.test(token)) {
      return res.status(404).json({
        ...getVerificationResult(null),
        member: null,
      });
    }

    // Explicitly select ONLY non-sensitive public fields
    const member = await Member.findOne({ verificationToken: token })
      .select('fullName memberId designation bloodGroup profilePhoto issueDate expiryDate status -_id')
      .lean();

    const result = getVerificationResult(member);

    if (!member) {
      return res.status(404).json({
        ...result,
        member: null,
      });
    }

    return res.json({
      ...result,
      member: {
        fullName: member.fullName,
        memberId: member.memberId,
        designation: member.designation,
        bloodGroup: member.bloodGroup,
        profilePhoto: member.profilePhoto || null,
        issueDate: member.issueDate,
        expiryDate: member.expiryDate || null,
      },
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
