const Account = require('../models/Account');
const Session = require('../models/Session');
const { COOKIE_NAMES } = require('../../config/constants');
const tokenService = require('../services/token.service');
const sessionService = require('../services/session.service');
const sessionCache = require('../../utils/sessionCache');
const ApiError = require('../../utils/ApiError');

function wantsJson(req) {
  return (
    req.originalUrl.startsWith('/api/') ||
    req.xhr ||
    (req.headers.accept && req.headers.accept.includes('application/json') && !req.headers.accept.includes('text/html'))
  );
}

async function resolveAuthenticatedSession(req, res) {
  const accessToken = req.cookies?.[COOKIE_NAMES.ACCESS_TOKEN];
  const refreshToken = req.cookies?.[COOKIE_NAMES.REFRESH_TOKEN];

  if (accessToken) {
    try {
      const decoded = tokenService.verifyAccessToken(accessToken);
      const cached = sessionCache.get('user', decoded.sid);
      if (
        cached &&
        cached.account &&
        cached.session &&
        (cached.account.tokenVersion || 0) === (decoded.ver || 0) &&
        cached.session.expiresAt > new Date()
      ) {
        if (Date.now() - cached.lastTouchMs > 60 * 1000) {
          cached.lastTouchMs = Date.now();
          Session.updateOne({ _id: cached.session._id }, { $set: { lastActiveAt: new Date() } }).catch(() => {});
        }
        return { account: cached.account, session: cached.session };
      }

      const [account, session] = await Promise.all([
        Account.findById(decoded.sub),
        Session.findById(decoded.sid),
      ]);

      if (
        account &&
        account.isActive &&
        !(
          account.accountType === 'organization' &&
          account.organization?.approvalStatus === 'suspended'
        ) &&
        session &&
        !session.revokedAt &&
        session.expiresAt > new Date() &&
        (account.tokenVersion || 0) === (decoded.ver || 0)
      ) {
        const now = Date.now();
        if (now - session.lastActiveAt.getTime() > 60 * 1000) {
          Session.updateOne({ _id: session._id }, { $set: { lastActiveAt: new Date() } }).catch(() => {});
        }
        sessionCache.set('user', session._id, account._id, {
          account,
          session,
          lastTouchMs: now,
        });
        return { account, session };
      }
    } catch {
      // Fall through to silent refresh attempt below
    }
  }

  if (refreshToken) {
    try {
      const rotated = await sessionService.rotateSession(refreshToken, req);
      tokenService.setAuthCookies(res, {
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
        refreshMaxAgeMs: rotated.refreshMaxAgeMs,
      });
      return { account: rotated.account, session: rotated.session };
    } catch {
      tokenService.clearAuthCookies(res);
    }
  }

  return null;
}

async function attachCurrentUser(req, res, next) {
  req.user = null;
  req.session = null;
  res.locals.currentUser = null;

  try {
    const resolved = await resolveAuthenticatedSession(req, res);
    if (resolved) {
      req.user = resolved.account;
      req.session = resolved.session;
      res.locals.currentUser = resolved.account.toSafeJSON();
    }
  } catch (err) {
    console.warn('[Auth] Session resolution warning:', err.message);
  }

  next();
}

function requireAuth(req, res, next) {
  if (req.user && req.session) {
    return next();
  }

  if (wantsJson(req)) {
    return next(new ApiError(401, 'Authentication required. Please sign in.', { code: 'AUTH_REQUIRED' }));
  }

  const safeNext = req.originalUrl && req.originalUrl.startsWith('/') && !req.originalUrl.startsWith('//')
    ? encodeURIComponent(req.originalUrl)
    : '';
  return res.redirect(safeNext ? `/login?next=${safeNext}` : '/login');
}

function redirectIfAuth(req, res, next) {
  if (req.user && req.session) {
    return res.redirect('/dashboard');
  }
  return next();
}

function requireAccountType(...allowedTypes) {
  return (req, res, next) => {
    if (!req.user) {
      return requireAuth(req, res, next);
    }
    if (!allowedTypes.includes(req.user.accountType)) {
      if (wantsJson(req)) {
        return next(new ApiError(403, 'You do not have permission to access this resource.', { code: 'FORBIDDEN' }));
      }
      return res.status(403).render('errors/error', {
        title: 'Access Restricted',
        statusCode: 403,
        message: 'This section is restricted to a different account type.',
      });
    }
    return next();
  };
}

module.exports = {
  attachCurrentUser,
  requireAuth,
  redirectIfAuth,
  requireAccountType,
};
