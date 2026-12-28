const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const { ADMIN_COOKIE_NAMES } = require('../admin.constants');
const { getBaseCookieOptions, parseDurationToMs } = require('../../user_org_auth/services/token.service');
const { randomToken } = require('../../utils/crypto');

function signAdminAccessToken(admin, sessionId) {
  return jwt.sign(
    {
      sub: admin._id.toString(),
      sid: sessionId.toString(),
      scope: 'superadmin',
      ver: admin.tokenVersion || 0,
    },
    env.superadmin.accessSecret,
    { expiresIn: env.superadmin.accessExpiresIn }
  );
}

function signAdminRefreshToken(admin, sessionId) {
  const days = env.superadmin.refreshExpiresDays;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const token = jwt.sign(
    {
      sub: admin._id.toString(),
      sid: sessionId.toString(),
      scope: 'superadmin',
      jti: randomToken(16),
    },
    env.superadmin.refreshSecret,
    { expiresIn: `${days}d` }
  );
  return { token, expiresAt, maxAgeMs: days * 24 * 60 * 60 * 1000 };
}

function verifyAdminAccessToken(token) {
  const decoded = jwt.verify(token, env.superadmin.accessSecret);
  if (decoded.scope !== 'superadmin') throw new Error('Invalid token scope');
  return decoded;
}

function verifyAdminRefreshToken(token) {
  const decoded = jwt.verify(token, env.superadmin.refreshSecret);
  if (decoded.scope !== 'superadmin') throw new Error('Invalid token scope');
  return decoded;
}

function setAdminCookies(res, { accessToken, refreshToken, refreshMaxAgeMs }) {
  res.cookie(
    ADMIN_COOKIE_NAMES.ACCESS_TOKEN,
    accessToken,
    getBaseCookieOptions({
      maxAge: parseDurationToMs(env.superadmin.accessExpiresIn),
    })
  );
  res.cookie(
    ADMIN_COOKIE_NAMES.REFRESH_TOKEN,
    refreshToken,
    getBaseCookieOptions({
      maxAge: refreshMaxAgeMs,
    })
  );
}

function clearAdminCookies(res) {
  const opts = getBaseCookieOptions();
  res.clearCookie(ADMIN_COOKIE_NAMES.ACCESS_TOKEN, opts);
  res.clearCookie(ADMIN_COOKIE_NAMES.REFRESH_TOKEN, opts);
}

module.exports = {
  signAdminAccessToken,
  signAdminRefreshToken,
  verifyAdminAccessToken,
  verifyAdminRefreshToken,
  setAdminCookies,
  clearAdminCookies,
};
