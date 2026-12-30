const crypto = require('crypto');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');
const cookieParser = require('cookie-parser');
const compression = require('compression');

const env = require('./config/env');
const { globalLimiter } = require('./middleware/rateLimit.middleware');
const { issueCsrfToken } = require('./middleware/csrf.middleware');
const { attachCurrentUser } = require('./user_org_auth/middleware/auth.middleware');
const { notFoundHandler, errorHandler } = require('./middleware/error.middleware');
const routes = require('./routes');

const app = express();

// Trust reverse proxy headers when deployed behind Nginx / Cloudflare / load balancer
app.set('trust proxy', env.app.trustProxy);
app.disable('x-powered-by');
app.set('etag', 'weak');

// Stable per-deploy cache-busting token for static CSS/JS (?v=...)
const assetVersion =
  process.env.ASSET_VERSION ||
  crypto.createHash('sha1').update(`${Date.now()}-${process.pid}`).digest('hex').slice(0, 8);
app.locals.assetVersion = assetVersion;

// Server-Timing header + slow-request warning (> 300ms) for instant perf visibility
const SLOW_REQUEST_MS = Number(process.env.SLOW_REQUEST_MS) || 300;
app.use((req, res, next) => {
  const start = process.hrtime.bigint();
  const origWriteHead = res.writeHead;
  res.writeHead = function writeHeadWithTiming(...args) {
    const durMs = Number(process.hrtime.bigint() - start) / 1e6;
    if (!res.headersSent) {
      res.setHeader('Server-Timing', `app;dur=${durMs.toFixed(1)}`);
    }
    if (durMs > SLOW_REQUEST_MS && req.path !== '/health') {
      console.warn(`[Perf] Slow request ${req.method} ${req.originalUrl} took ${durMs.toFixed(1)}ms`);
    }
    return origWriteHead.apply(this, args);
  };
  next();
});

// View engine setup (shared views + self-contained module views)
app.set('view engine', 'ejs');
app.set('views', [path.join(__dirname, '..', 'views'), __dirname]);
app.set('view cache', env.isProduction);

// Gzip/Brotli HTTP compression for JS, CSS, JSON & HTML
app.use(compression({ threshold: 512 }));

// Security HTTP headers + clean Content Security Policy
app.use(
  helmet({
    hsts: env.isProduction
      ? { maxAge: 31536000, includeSubDomains: true, preload: true }
      : false,
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
        imgSrc: ["'self'", 'data:', 'https://lh3.googleusercontent.com'],
        connectSrc: ["'self'"],
        formAction: ["'self'", 'https://accounts.google.com'],
        frameAncestors: ["'none'"],
        baseUri: ["'self'"],
        upgradeInsecureRequests: env.isProduction ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
  })
);

// Restrict CORS strictly to configured origins
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (env.cors.origins.includes(origin)) return callback(null, true);
      return callback(null, false);
    },
    credentials: true,
  })
);

// Logging
app.use(morgan(env.isProduction ? 'combined' : 'dev'));

// Body & cookie parsing (allow larger JSON payloads for AI question import)
app.use('/api/org/questions/ai', express.json({ limit: '1mb' }));
app.use(express.json({ limit: '64kb' }));
app.use(express.urlencoded({ extended: false, limit: '64kb' }));
app.use(cookieParser());

// Aggressively cache pinned vendor libraries in both dev & prod (~780KB saved per load)
app.use(
  '/vendor',
  express.static(path.join(__dirname, '..', 'public', 'vendor'), {
    maxAge: '7d',
    immutable: true,
  })
);

// Serve ONLY client-side JS from each module's public/ folder (never .ejs or server code!)
// Safe to cache for 1 year with immutable in production because URLs include ?v=<assetVersion>
const moduleStaticOpts = {
  maxAge: env.isProduction ? '365d' : 0,
  immutable: env.isProduction,
};
['user_org_auth', 'superadmin', 'syllabus', 'portal', 'questions', 'exam_authoring', 'exam_runner', 'mistake_analyser', 'certificates'].forEach((mod) => {
  app.use(`/js/${mod}`, express.static(path.join(__dirname, mod, 'public'), moduleStaticOpts));
});

// Static files (public/ only; compiled CSS + client scripts)
app.use(
  express.static(path.join(__dirname, '..', 'public'), {
    maxAge: env.isProduction ? '365d' : 0,
    immutable: env.isProduction,
  })
);

// Rate limiting disabled so students are never interrupted during exams or navigation
// app.use(globalLimiter);

// Safe view locals available in every EJS template (never exposes secrets!)
app.use((req, res, next) => {
  res.locals.appName = env.app.name;
  res.locals.appTagline = env.app.tagline;
  res.locals.assetVersion = assetVersion;
  res.locals.isDevelopment = env.isDevelopment;
  res.locals.isProduction = env.isProduction;
  res.locals.otpLength = env.otp.length;
  res.locals.otpExpiryMinutes = env.otp.expiryMinutes;
  res.locals.otpCooldownSeconds = env.otp.resendCooldownSeconds;
  res.locals.demoEnabled = env.demo.enabled;
  res.locals.googleConfigured = env.google.configured;
  res.locals.devGoogleMock = env.flags.devGoogleMock;
  res.locals.showDevOtp = env.flags.showDevOtp;
  res.locals.currentPath = req.path;
  res.locals.currentYear = new Date().getFullYear();
  res.locals.flash = {};
  next();
});

// CSRF token cookie + route-scoped authenticated session lookup
// Skip Account/Session DB queries on /health and isolated /superadmin routes
app.use(issueCsrfToken);
app.use((req, res, next) => {
  res.locals.currentUser = null;
  if (
    req.path === '/health' ||
    req.path.startsWith('/superadmin') ||
    req.path.startsWith('/api/superadmin')
  ) {
    return next();
  }
  return attachCurrentUser(req, res, next);
});

// Routes
app.use('/', routes);

// 404 & centralized error handlers
app.use(notFoundHandler);
app.use(errorHandler);

module.exports = app;
