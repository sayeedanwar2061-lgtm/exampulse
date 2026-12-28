const mongoose = require('mongoose');
const Session = require('../models/Session');
const Account = require('../models/Account');
const { sha256, safeEqual } = require('../../utils/crypto');
const { parseDeviceInfo, getClientIp } = require('../../utils/device');
const tokenService = require('./token.service');
const sessionCache = require('../../utils/sessionCache');
const ApiError = require('../../utils/ApiError');

async function createSession(account, req, { rememberMe = false } = {}) {
  const sessionId = new mongoose.Types.ObjectId();
  const { token: refreshToken, expiresAt, maxAgeMs } = tokenService.signRefreshToken(
    account,
    sessionId,
    rememberMe
  );
  const accessToken = tokenService.signAccessToken(account, sessionId);

  const session = await Session.create({
    _id: sessionId,
    account: account._id,
    refreshTokenHash: sha256(refreshToken),
    rememberMe: Boolean(rememberMe),
    device: parseDeviceInfo(req.headers['user-agent']),
    ip: getClientIp(req),
    lastActiveAt: new Date(),
    expiresAt,
  });

  return { session, accessToken, refreshToken, refreshMaxAgeMs: maxAgeMs };
}

async function rotateSession(rawRefreshToken, req) {
  let decoded;
  try {
    decoded = tokenService.verifyRefreshToken(rawRefreshToken);
  } catch {
    throw new ApiError(401, 'Session expired. Please sign in again.', { code: 'REFRESH_INVALID' });
  }

  const session = await Session.findById(decoded.sid);
  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    throw new ApiError(401, 'Session is no longer active. Please sign in again.', {
      code: 'SESSION_REVOKED',
    });
  }

  const presentedHash = sha256(rawRefreshToken);
  if (!safeEqual(session.refreshTokenHash, presentedHash)) {
    // Potential refresh token reuse detected: revoke the session immediately.
    session.revokedAt = new Date();
    session.revokedReason = 'refresh_token_reuse_detected';
    await session.save();
    throw new ApiError(401, 'Security alert: session was revoked. Please sign in again.', {
      code: 'TOKEN_REUSE',
    });
  }

  const account = await Account.findById(decoded.sub);
  if (
    !account ||
    !account.isActive ||
    (account.accountType === 'organization' &&
      account.organization?.approvalStatus === 'suspended')
  ) {
    session.revokedAt = new Date();
    session.revokedReason =
      account?.organization?.approvalStatus === 'suspended'
        ? 'organization_suspended'
        : 'account_inactive';
    await session.save();
    throw new ApiError(401, 'Account is unavailable. Please contact support.', {
      code: 'ACCOUNT_INACTIVE',
    });
  }

  const { token: newRefreshToken, expiresAt, maxAgeMs } = tokenService.signRefreshToken(
    account,
    session._id,
    session.rememberMe
  );
  const newAccessToken = tokenService.signAccessToken(account, session._id);

  session.refreshTokenHash = sha256(newRefreshToken);
  session.expiresAt = expiresAt;
  session.lastActiveAt = new Date();
  session.ip = getClientIp(req);
  await session.save();

  return {
    account,
    session,
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
    refreshMaxAgeMs: maxAgeMs,
  };
}

async function listActiveSessions(accountId, currentSessionId) {
  const sessions = await Session.find({
    account: accountId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastActiveAt: -1 })
    .lean();

  return sessions.map((s) => ({
    id: s._id.toString(),
    device: s.device,
    ip: s.ip,
    rememberMe: s.rememberMe,
    lastActiveAt: s.lastActiveAt,
    createdAt: s.createdAt,
    expiresAt: s.expiresAt,
    isCurrent: currentSessionId ? s._id.toString() === currentSessionId.toString() : false,
  }));
}

async function revokeSessionById(sessionId, accountId, reason = 'user_logout') {
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    throw new ApiError(400, 'Invalid session identifier.');
  }
  const session = await Session.findOneAndUpdate(
    { _id: sessionId, account: accountId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: reason } },
    { new: true }
  );
  sessionCache.invalidateBySession('user', sessionId);
  return session;
}

async function revokeAllSessions(accountId, { exceptSessionId = null, reason = 'revoke_all' } = {}) {
  const query = {
    account: accountId,
    revokedAt: null,
  };
  if (exceptSessionId) {
    query._id = { $ne: exceptSessionId };
  }
  const result = await Session.updateMany(query, {
    $set: { revokedAt: new Date(), revokedReason: reason },
  });
  sessionCache.invalidateByOwner('user', accountId);
  return result.modifiedCount;
}

module.exports = {
  createSession,
  rotateSession,
  listActiveSessions,
  revokeSessionById,
  revokeAllSessions,
};
