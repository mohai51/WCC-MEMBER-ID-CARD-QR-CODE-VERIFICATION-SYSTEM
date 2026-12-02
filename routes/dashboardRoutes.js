const express = require('express');
const Member = require('../models/Member');
const { requireAdmin } = require('../middleware/authMiddleware');
const { getStartOfToday, isMemberExpired } = require('../utils/memberHelpers');

const router = express.Router();

router.get('/', requireAdmin, async (_req, res, next) => {
  try {
    const startOfToday = getStartOfToday();

    const [totalMembers, activeMembers, inactiveMembers, expiredMembers, recentMembers] =
      await Promise.all([
        Member.countDocuments(),
        Member.countDocuments({
          status: 'active',
          $or: [{ expiryDate: null }, { expiryDate: { $gte: startOfToday } }],
        }),
        Member.countDocuments({ status: 'inactive' }),
        Member.countDocuments({
          status: 'active',
          expiryDate: { $ne: null, $lt: startOfToday },
        }),
        Member.find()
          .sort({ createdAt: -1 })
          .limit(5)
          .select('fullName memberId designation bloodGroup status issueDate expiryDate profilePhoto')
          .lean(),
      ]);

    const recentWithExpiry = recentMembers.map((m) => ({
      ...m,
      isExpired: isMemberExpired(m),
    }));

    res.json({
      stats: {
        totalMembers,
        activeMembers,
        inactiveMembers,
        expiredMembers,
      },
      recentMembers: recentWithExpiry,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
