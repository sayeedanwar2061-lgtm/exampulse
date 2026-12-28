const env = require('../config/env');
const { COOKIE_NAMES } = require('../config/constants');
const { randomToken, safeEqual } = require('../utils/crypto');
const ApiError = require('../utils/ApiError');

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function issueCsrfToken(req, res, next) {
  let token = req.cookies?.[COOKIE_NAMES.CSRF_TOKEN];
  if (!token || token.length < 32) {
    token = randomToken(32);
    res.cookie(COOKIE_NAMES.CSRF_TOKEN, token, {
      httpOnly: false, // Read by same-origin JS to attach X-CSRF-Token header
      secure: env.cookies.secure,
      sameSite: env.cookies.sameSite,
      path: '/',
      ...(env.cookies.domain ? { domain: env.cookies.domain } : {}),
    });
  }
  req.csrfToken = token;
  res.locals.csrfToken = token;
  next();
}

function verifyCsrf(req, res, next) {
  if (SAFE_METHODS.has(req.method)) return next();

  const cookieToken = req.cookies?.[COOKIE_NAMES.CSRF_TOKEN];
  const headerToken =
    req.get('X-CSRF-Token') ||
    req.get('X-XSRF-Token') ||
    req.body?._csrf;

  if (!cookieToken || !headerToken || !safeEqual(cookieToken, headerToken)) {
    return next(
      new ApiError(403, 'Security verification failed (invalid CSRF token). Please refresh the page and try again.', {
        code: 'CSRF_INVALID',
      })
    );
  }

  return next();
}

module.exports = { issueCsrfToken, verifyCsrf };
