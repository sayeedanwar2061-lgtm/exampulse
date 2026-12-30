// Rate limiters commented out / bypassed so students and users are never blocked.
// const rateLimit = require('express-rate-limit');
// const env = require('../config/env');

// function makeLimiter({ max, windowMs = env.rateLimit.windowMs, message }) { ... }

const passThroughLimiter = (req, res, next) => next();

/*
const globalLimiter = rateLimit({
  windowMs: env.rateLimit.windowMs,
  max: env.rateLimit.maxGlobal,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => req.path.startsWith('/api/exams/attempts/'),
  handler: ...
});

const authLimiter = makeLimiter({
  max: env.rateLimit.maxAuth,
  message: 'Too many authentication attempts. Please wait a few minutes and try again.',
});

const otpLimiter = makeLimiter({
  max: env.rateLimit.maxOtp,
  message: 'Too many verification code requests. Please wait a few minutes before trying again.',
});
*/

module.exports = {
  globalLimiter: passThroughLimiter,
  authLimiter: passThroughLimiter,
  otpLimiter: passThroughLimiter,
};
