require('dotenv').config();
const path = require('path');
const express = require('express');
const session = require('express-session');
const MongoStore = require('connect-mongo');
const helmet = require('helmet');
const mongoose = require('mongoose');

const connectDB = require('./config/db');
const authRoutes = require('./routes/authRoutes');
const memberRoutes = require('./routes/memberRoutes');
const verificationRoutes = require('./routes/verificationRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const { UPLOAD_DIR } = require('./middleware/uploadMiddleware');

const ADMIN_HTML_PAGES = new Set([
  '/dashboard.html',
  '/members.html',
  '/add-member.html',
  '/member-details.html',
  '/qr-management.html',
]);

function createApp(options = {}) {
  const app = express();
  const isProduction = process.env.NODE_ENV === 'production';

  if (isProduction) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: isProduction ? [] : null,
        },
      },
      crossOriginEmbedderPolicy: false,
    })
  );

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  const sessionSecret =
    process.env.SESSION_SECRET ||
    (isProduction
      ? (() => {
          throw new Error('SESSION_SECRET must be set in production.');
        })()
      : 'wcc-dev-session-secret-change-in-production');

  const sessionConfig = {
    name: 'wcc.sid',
    secret: sessionSecret,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    },
  };

  if (options.sessionStore) {
    sessionConfig.store = options.sessionStore;
  } else if (mongoose.connection.readyState === 1) {
    sessionConfig.store = MongoStore.create({
      client: mongoose.connection.getClient(),
      ttl: 24 * 60 * 60,
      autoRemove: 'native',
    });
  }

  app.use(session(sessionConfig));

  // Protect admin HTML pages on the server before static middleware
  app.use((req, res, next) => {
    if (ADMIN_HTML_PAGES.has(req.path)) {
      if (!req.session || !req.session.adminId) {
        return res.redirect('/admin-login.html');
      }
    }
    next();
  });

  // Clean route aliases
  app.get('/admin', (req, res) => {
    if (req.session && req.session.adminId) {
      return res.redirect('/dashboard.html');
    }
    return res.redirect('/admin-login.html');
  });

  app.get('/admin/login', (_req, res) => res.redirect('/admin-login.html'));

  // Public verification page route
  app.get('/verify/:token', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'verify.html'));
  });
  app.get('/verify', (_req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'verify.html'));
  });

  // Uploaded member photos
  app.use(
    '/uploads',
    express.static(UPLOAD_DIR, {
      dotfiles: 'deny',
      index: false,
      maxAge: '1d',
    })
  );

  // Static frontend assets
  app.use(express.static(path.join(__dirname, 'public')));

  // REST API routes
  app.use('/api/verify', verificationRoutes);
  app.use('/api/admin', authRoutes);
  app.use('/api/admin/dashboard', dashboardRoutes);
  app.use('/api/admin/members', memberRoutes);

  // Health endpoint
  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, dbState: mongoose.connection.readyState });
  });

  // API 404 handler
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  // Global error handler
  app.use((err, _req, res, _next) => {
    console.error('Server error:', err);
    const status = err.status || 500;
    const message =
      status >= 500 && isProduction
        ? 'An internal server error occurred.'
        : err.message || 'An error occurred.';
    res.status(status).json({ error: message });
  });

  return app;
}

async function startServer() {
  try {
    await connectDB();
    const app = createApp();
    const PORT = Number(process.env.PORT) || 3000;
    app.listen(PORT, () => {
      console.log(`WCC ID Verification server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = { createApp, startServer };
