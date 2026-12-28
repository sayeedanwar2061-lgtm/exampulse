const SuperAdmin = require('../models/SuperAdmin');
const AdminSession = require('../models/AdminSession');
const { ADMIN_COOKIE_NAMES } = require('../admin.constants');
const adminTokenService = require('../services/adminToken.service');
const adminAuthService = require('../services/adminAuth.service');
const sessionCache = require('../../utils/sessionCache');
const ApiError = require('../../utils/ApiError');

function wantsJson(req) {
  return (
    req.originalUrl.startsWith('/api/') ||
    req.xhr ||
    (req.headers.accept &&
      req.headers.accept.includes('application/json') &&
      !req.headers.accept.includes('text/html'))
  );
}

async function resolveAdminSession(req, res) {
  const accessToken = req.cookies?.[ADMIN_COOKIE_NAMES.ACCESS_TOKEN];
  const refreshToken = req.cookies?.[ADMIN_COOKIE_NAMES.REFRESH_TOKEN];

  if (accessToken) {
    try {
      const decoded = adminTokenService.verifyAdminAccessToken(accessToken);
      const cached = sessionCache.get('admin', decoded.sid);
      if (
        cached &&
        cached.admin &&
        cached.session &&
        (cached.admin.tokenVersion || 0) === (decoded.ver || 0) &&
        cached.session.expiresAt > new Date()
      ) {
        if (Date.now() - cached.lastTouchMs > 60 * 1000) {
          cached.lastTouchMs = Date.now();
          AdminSession.updateOne({ _id: cached.session._id }, { $set: { lastActiveAt: new Date() } }).catch(() => {});
        }
        return { admin: cached.admin, session: cached.session };
      }

      const [admin, session] = await Promise.all([
        SuperAdmin.findById(decoded.sub),
        AdminSession.findById(decoded.sid),
      ]);
      if (
        admin &&
        admin.isActive &&
        admin.status !== 'disabled' &&
        session &&
        !session.revokedAt &&
        session.expiresAt > new Date() &&
        (admin.tokenVersion || 0) === (decoded.ver || 0)
      ) {
        const now = Date.now();
        if (now - session.lastActiveAt.getTime() > 60 * 1000) {
          AdminSession.updateOne({ _id: session._id }, { $set: { lastActiveAt: new Date() } }).catch(() => {});
        }
        sessionCache.set('admin', session._id, admin._id, {
          admin,
          session,
          lastTouchMs: now,
        });
        return { admin, session };
      }
    } catch {
      // Fall through to refresh
    }
  }

  if (refreshToken) {
    try {
      const rotated = await adminAuthService.rotateAdminSession(refreshToken, req);
      adminTokenService.setAdminCookies(res, {
        accessToken: rotated.accessToken,
        refreshToken: rotated.refreshToken,
        refreshMaxAgeMs: rotated.refreshMaxAgeMs,
      });
      return { admin: rotated.admin, session: rotated.session };
    } catch {
      adminTokenService.clearAdminCookies(res);
    }
  }

  return null;
}

async function attachCurrentAdmin(req, res, next) {
  req.superAdmin = null;
  req.adminSession = null;
  res.locals.currentAdmin = null;

  try {
    const resolved = await resolveAdminSession(req, res);
    if (resolved) {
      req.superAdmin = resolved.admin;
      req.adminSession = resolved.session;
      res.locals.currentAdmin = resolved.admin.toSafeJSON();
    }
  } catch (err) {
    console.warn('[SuperAdmin Auth] Resolution warning:', err.message);
  }
  next();
}

function requireAdminAuth(req, res, next) {
  if (req.superAdmin && req.adminSession) return next();

  if (wantsJson(req)) {
    return next(
      new ApiError(401, 'Super admin authentication required.', { code: 'ADMIN_AUTH_REQUIRED' })
    );
  }
  return res.redirect('/superadmin/login');
}

function redirectIfAdminAuth(req, res, next) {
  if (req.superAdmin && req.adminSession) {
    return res.redirect('/superadmin');
  }
  return next();
}

const env = require('../../config/env');

function requireAdminOwner(req, res, next) {
  if (!req.superAdmin) return requireAdminAuth(req, res, next);
  const isOwner =
    req.superAdmin.role === 'owner' || req.superAdmin.email === env.superadmin.ownerEmail;
  if (!isOwner) {
    return next(
      new ApiError(403, 'Only the main platform owner can manage Super Admin access.', {
        code: 'OWNER_ONLY',
      })
    );
  }
  return next();
}

module.exports = {
  attachCurrentAdmin,
  requireAdminAuth,
  redirectIfAdminAuth,
  requireAdminOwner,
};
