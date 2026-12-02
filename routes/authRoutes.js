const express = require('express');
const bcrypt = (() => {
  try {
    return require('bcrypt');
  } catch (_err) {
    return require('bcryptjs');
  }
})();
const rateLimit = require('express-rate-limit');
const Admin = require('../models/Admin');
const { requireAdmin } = require('../middleware/authMiddleware');

const router = express.Router();

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait 15 minutes and try again.' },
});

router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const email = typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const admin = await Admin.findOne({ email });
    if (!admin) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const isMatch = await bcrypt.compare(password, admin.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    req.session.regenerate((err) => {
      if (err) return next(err);
      req.session.adminId = admin._id.toString();
      req.session.role = admin.role;
      req.session.email = admin.email;

      req.session.save((saveErr) => {
        if (saveErr) return next(saveErr);
        return res.json({
          message: 'Login successful.',
          admin: {
            email: admin.email,
            role: admin.role,
          },
        });
      });
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', (req, res) => {
  if (!req.session) {
    return res.json({ message: 'Logged out successfully.' });
  }
  req.session.destroy((err) => {
    if (err) {
      return res.status(500).json({ error: 'Failed to log out.' });
    }
    res.clearCookie('wcc.sid');
    return res.json({ message: 'Logged out successfully.' });
  });
});

router.get('/me', requireAdmin, (req, res) => {
  res.json({
    admin: {
      email: req.admin.email,
      role: req.admin.role,
    },
  });
});

module.exports = router;
