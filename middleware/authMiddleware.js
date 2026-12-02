const Admin = require('../models/Admin');

async function requireAdmin(req, res, next) {
  try {
    if (!req.session || !req.session.adminId) {
      return res.status(401).json({ error: 'Authentication required. Please log in.' });
    }

    const admin = await Admin.findById(req.session.adminId)
      .select('_id email role')
      .lean();

    if (!admin) {
      req.session.destroy(() => {});
      return res.status(401).json({ error: 'Session expired. Please log in again.' });
    }

    req.admin = admin;
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = { requireAdmin };
