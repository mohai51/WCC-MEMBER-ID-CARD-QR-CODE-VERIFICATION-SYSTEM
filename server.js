require('dotenv').config();
const crypto = require('crypto');
const fs = require('fs');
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
  '/import-sheet.html',
  '/id-cards.html',
]);

function resolveSessionSecret(isProduction) {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16) {
    return process.env.SESSION_SECRET.trim();
  }
  if (isProduction) {
    console.error(
      'WARNING: SESSION_SECRET is not set in environment variables. Using fallback derived key — set SESSION_SECRET in production!'
    );
    return crypto
      .createHash('sha256')
      .update(process.env.MONGODB_URI || 'wcc-fallback-secret')
      .digest('hex');
  }
  return 'wcc-dev-session-secret-change-in-production';
}

function createApp(options = {}) {
  const app = express();
  const isProduction = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

  if (isProduction) {
    app.set('trust proxy', 1);
  }

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'"],
          fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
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

  const baseSessionConfig = {
    name: 'wcc.sid',
    secret: resolveSessionSecret(isProduction),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: isProduction,
      maxAge: 24 * 60 * 60 * 1000,
    },
  };

  let sessionMiddleware = options.sessionStore
    ? session({ ...baseSessionConfig, store: options.sessionStore })
    : null;

  async function ensureDatabase(req, res, next) {
    if (options.sessionStore || mongoose.connection.readyState === 1) {
      return next();
    }
    try {
      await connectDB();
      return next();
    } catch (err) {
      console.error('Database connection error:', err.message);
      return res.status(503).json({
        error: 'Database is not configured or unavailable. Please check MONGODB_URI.',
      });
    }
  }

  async function ensureSession(req, res, next) {
    if (sessionMiddleware) {
      return sessionMiddleware(req, res, next);
    }
    try {
      await connectDB();
      if (!sessionMiddleware) {
        sessionMiddleware = session({
          ...baseSessionConfig,
          store: MongoStore.create({
            client: mongoose.connection.getClient(),
            ttl: 24 * 60 * 60,
            autoRemove: 'native',
          }),
        });
      }
      return sessionMiddleware(req, res, next);
    } catch (err) {
      console.error('Session initialization error:', err.message);
      if (req.path.startsWith('/api/')) {
        return res.status(503).json({
          error: 'Database is not configured or unavailable. Please check MONGODB_URI.',
        });
      }
      return res.redirect('/admin-login.html');
    }
  }

  // Protect admin HTML pages on the server before static middleware
  app.use((req, res, next) => {
    if (ADMIN_HTML_PAGES.has(req.path)) {
      return ensureSession(req, res, () => {
        if (!req.session || !req.session.adminId) {
          return res.redirect('/admin-login.html');
        }
        return next();
      });
    }
    return next();
  });

  // Clean route aliases
  app.get('/admin', ensureSession, (req, res) => {
    if (req.session && req.session.adminId) {
      return res.redirect('/dashboard.html');
    }
    return res.redirect('/admin-login.html');
  });

  app.get('/admin/login', (_req, res) => res.redirect('/admin-login.html'));

  function sendPublicHtml(res, filename) {
    const candidates = [
      path.join(__dirname, 'public', filename),
      path.join(process.cwd(), 'public', filename),
    ];
    for (const filePath of candidates) {
      if (fs.existsSync(filePath)) {
        return res.sendFile(filePath);
      }
    }
    return res.status(404).send('Page not found');
  }

  // Root & favicon routes
  app.get('/', (_req, res) => {
    sendPublicHtml(res, 'index.html');
  });
  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  // Public verification page route
  app.get('/verify/:token', (_req, res) => {
    sendPublicHtml(res, 'verify.html');
  });
  app.get('/verify', (_req, res) => {
    sendPublicHtml(res, 'verify.html');
  });

  // Uploaded member photos (local / non-serverless deployments)
  if (!process.env.VERCEL) {
    app.use(
      '/uploads',
      express.static(UPLOAD_DIR, {
        dotfiles: 'deny',
        index: false,
        maxAge: '1d',
      })
    );
  }

  // Static frontend assets
  app.use(express.static(path.join(__dirname, 'public')));

  // REST API routes
  app.use('/api/verify', ensureDatabase, verificationRoutes);
  app.use('/api/admin', ensureSession, authRoutes);
  app.use('/api/admin/dashboard', ensureSession, dashboardRoutes);
  app.use('/api/admin/members', ensureSession, memberRoutes);

  // Health endpoint
  app.get('/api/health', async (_req, res) => {
    let dbError = null;
    if (mongoose.connection.readyState !== 1) {
      try {
        await connectDB();
      } catch (err) {
        dbError = err.message;
      }
    }
    res.json({
      ok: mongoose.connection.readyState === 1,
      dbState: mongoose.connection.readyState,
      ...(dbError ? { error: dbError } : {}),
    });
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

let defaultApp = null;
function vercelOrExpressHandler(req, res) {
  if (!defaultApp) {
    defaultApp = createApp();
  }
  return defaultApp(req, res);
}

vercelOrExpressHandler.createApp = createApp;
vercelOrExpressHandler.startServer = startServer;

module.exports = vercelOrExpressHandler;
