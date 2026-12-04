const express = require('express');
const Member = require('../models/Member');
const { requireAdmin } = require('../middleware/authMiddleware');
const {
  getStartOfToday,
  isMemberExpired,
  withAllowDiskUse,
  getPhotoVersion,
  resolvePhotoPresenceMap,
  docHasPhoto,
} = require('../utils/memberHelpers');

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
        withAllowDiskUse(
          Member.find()
            .sort({ createdAt: -1 })
            .limit(5)
            .select('fullName memberId designation bloodGroup status issueDate expiryDate hasPhoto createdAt updatedAt')
        ).lean(),
      ]);

    const photoSet = await resolvePhotoPresenceMap(Member, recentMembers);

    const recentWithExpiry = recentMembers.map((m) => ({
      ...m,
      profilePhoto: docHasPhoto(m, photoSet)
        ? `/api/admin/members/${encodeURIComponent(m._id)}/photo?v=${getPhotoVersion(m)}`
        : null,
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
