const rateLimit = require('express-rate-limit');
const env = require('../config/env');

function makeLimiter({ max, windowMs = env.rateLimit.windowMs, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => {
      if (req.originalUrl.startsWith('/api/') || req.accepts('json') === 'json') {
        return res.status(429).json({
          success: false,
          code: 'RATE_LIMITED',
          message,
        });
      }
      return res.status(429).render('errors/error', {
        title: 'Too Many Requests',
        statusCode: 429,
        message,
      });
    },
  });
}

const globalLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.maxGlobal,
  standardHeaders: true,
  legacyHeaders: false,
  // Never rate-limit authenticated exam-taking auto-saves / submissions
  skip: (req) => req.path.startsWith('/api/exams/attempts/'),
  handler: (req, res) => {
    if (req.originalUrl.startsWith('/api/') || req.accepts('json') === 'json') {
      return res.status(429).json({
        success: false,
        code: 'RATE_LIMITED',
        message: 'Too many requests from this device. Please slow down and try again shortly.',
      });
    }
    return res.status(429).render('errors/error', {
      title: 'Too Many Requests',
      statusCode: 429,
      message: 'Too many requests from this device. Please slow down and try again shortly.',
    });
  },
});

const authLimiter = makeLimiter({
  max: env.rateLimit.maxAuth,
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});

const otpLimiter = makeLimiter({
  max: env.rateLimit.maxOtp,
  message: 'Too many verification code requests. Please wait a few minutes before trying again.',
});

module.exports = {
  globalLimiter,
  authLimiter,
  otpLimiter,
};
