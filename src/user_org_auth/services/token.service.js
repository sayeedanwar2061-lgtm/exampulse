const jwt = require('jsonwebtoken');
const env = require('../../config/env');
const { COOKIE_NAMES } = require('../../config/constants');
const ActionToken = require('../models/ActionToken');
const { randomToken, sha256 } = require('../../utils/crypto');
const ApiError = require('../../utils/ApiError');

function getBaseCookieOptions(extra = {}) {
  const options = {
    httpOnly: true,
    secure: env.cookies.secure,
    sameSite: env.cookies.sameSite,
    path: '/',
    ...extra,
  };
  if (env.cookies.domain) {
    options.domain = env.cookies.domain;
  }
  return options;
}

function parseDurationToMs(durationStr, fallbackMs = 15 * 60 * 1000) {
  if (typeof durationStr === 'number') return durationStr;
  const match = String(durationStr || '').trim().match(/^(\d+)([smhd])$/i);
  if (!match) return fallbackMs;
  const amount = Number.parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  const multipliers = { s: 1000, m: 60 * 1000, h: 3600 * 1000, d: 86400 * 1000 };
  return amount * (multipliers[unit] || 60 * 1000);
}

function signAccessToken(account, sessionId) {
  return jwt.sign(
    {
      sub: account._id.toString(),
      sid: sessionId.toString(),
      type: account.accountType,
      ver: account.tokenVersion || 0,
    },
    env.jwt.accessSecret,
    { expiresIn: env.jwt.accessExpiresIn }
  );
}

function signRefreshToken(account, sessionId, rememberMe = false) {
  const days = rememberMe ? env.jwt.refreshRememberDays : env.jwt.refreshExpiresDays;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  const token = jwt.sign(
    {
      sub: account._id.toString(),
      sid: sessionId.toString(),
      jti: randomToken(16),
      rm: Boolean(rememberMe),
    },
    env.jwt.refreshSecret,
    { expiresIn: `${days}d` }
  );
  return { token, expiresAt, maxAgeMs: days * 24 * 60 * 60 * 1000 };
}

function verifyAccessToken(token) {
  return jwt.verify(token, env.jwt.accessSecret);
}

function verifyRefreshToken(token) {
  return jwt.verify(token, env.jwt.refreshSecret);
}

function setAuthCookies(res, { accessToken, refreshToken, refreshMaxAgeMs }) {
  res.cookie(
    COOKIE_NAMES.ACCESS_TOKEN,
    accessToken,
    getBaseCookieOptions({
      maxAge: parseDurationToMs(env.jwt.accessExpiresIn),
    })
  );
  res.cookie(
    COOKIE_NAMES.REFRESH_TOKEN,
    refreshToken,
    getBaseCookieOptions({
      maxAge: refreshMaxAgeMs,
    })
  );
}

function clearAuthCookies(res) {
  const opts = getBaseCookieOptions();
  res.clearCookie(COOKIE_NAMES.ACCESS_TOKEN, opts);
  res.clearCookie(COOKIE_NAMES.REFRESH_TOKEN, opts);
}

function setFlowCookie(res, cookieName, rawToken, ttlMinutes = 15) {
  res.cookie(
    cookieName,
    rawToken,
    getBaseCookieOptions({
      maxAge: ttlMinutes * 60 * 1000,
    })
  );
}

function clearFlowCookie(res, cookieName) {
  res.clearCookie(cookieName, getBaseCookieOptions());
}

async function createActionToken({ purpose, email, accountType, payload = {}, ttlMinutes = 15 }) {
  const rawToken = randomToken(32);
  const expiresAt = new Date(Date.now() + ttlMinutes * 60 * 1000);

  await ActionToken.create({
    tokenHash: sha256(rawToken),
    purpose,
    email: String(email).toLowerCase().trim(),
    accountType,
    payload,
    expiresAt,
  });

  return { rawToken, expiresAt };
}

async function peekActionToken(rawToken, purpose) {
  if (!rawToken) return null;
  return ActionToken.findOne({
    tokenHash: sha256(rawToken),
    purpose,
    consumedAt: null,
    expiresAt: { $gt: new Date() },
  });
}

async function consumeActionToken(rawToken, purpose, accountType = null) {
  if (!rawToken) {
    throw new ApiError(400, 'Verification session has expired. Please start again.', {
      code: 'TOKEN_MISSING',
    });
  }
  const filter = {
    tokenHash: sha256(rawToken),
    purpose,
    consumedAt: null,
    expiresAt: { $gt: new Date() },
  };
  if (accountType) {
    filter.accountType = accountType;
  }
  const tokenDoc = await ActionToken.findOneAndUpdate(
    filter,
    { $set: { consumedAt: new Date() } },
    { new: true }
  );

  if (!tokenDoc) {
    throw new ApiError(400, 'Verification session is invalid or has expired. Please try again.', {
      code: 'TOKEN_EXPIRED',
    });
  }
  return tokenDoc;
}

module.exports = {
  getBaseCookieOptions,
  parseDurationToMs,
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
  setAuthCookies,
  clearAuthCookies,
  setFlowCookie,
  clearFlowCookie,
  createActionToken,
  peekActionToken,
  consumeActionToken,
};
