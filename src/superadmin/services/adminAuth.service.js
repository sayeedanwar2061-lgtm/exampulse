const mongoose = require('mongoose');
const env = require('../../config/env');
const { OTP_PURPOSES, ACTION_TOKEN_PURPOSES } = require('../../config/constants');
const { ADMIN_STATUSES } = require('../admin.constants');
const SuperAdmin = require('../models/SuperAdmin');
const AdminSession = require('../models/AdminSession');
const adminTokenService = require('./adminToken.service');
const otpService = require('../../user_org_auth/services/otp.service');
const tokenService = require('../../user_org_auth/services/token.service');
const mailService = require('../../services/mail.service');
const { sha256, safeEqual, maskEmail } = require('../../utils/crypto');
const { parseDeviceInfo, getClientIp } = require('../../utils/device');
const sessionCache = require('../../utils/sessionCache');
const ApiError = require('../../utils/ApiError');

function isEnvAllowlisted(email) {
  const norm = String(email || '').toLowerCase().trim();
  if (norm === env.superadmin.ownerEmail) return { allowed: true, role: 'owner' };
  if (env.superadmin.extraEmails.includes(norm)) return { allowed: true, role: 'superadmin' };
  return { allowed: false, role: null };
}

async function resolveAdminAllowlist(email) {
  const norm = String(email || '').toLowerCase().trim();
  const envCheck = isEnvAllowlisted(norm);
  const existing = await SuperAdmin.findOne({ email: norm }).select('+passwordHash');

  if (existing) {
    if (!existing.isActive || existing.status === ADMIN_STATUSES.DISABLED) {
      return { allowed: false, reason: 'disabled', admin: existing };
    }
    return {
      allowed: true,
      role: envCheck.role === 'owner' ? 'owner' : existing.role,
      admin: existing,
    };
  }

  if (envCheck.allowed) {
    return { allowed: true, role: envCheck.role, admin: null };
  }

  return { allowed: false, reason: 'not_invited', admin: null };
}

async function createAdminSession(admin, req) {
  const sessionId = new mongoose.Types.ObjectId();
  const { token: refreshToken, expiresAt, maxAgeMs } = adminTokenService.signAdminRefreshToken(
    admin,
    sessionId
  );
  const accessToken = adminTokenService.signAdminAccessToken(admin, sessionId);

  const session = await AdminSession.create({
    _id: sessionId,
    admin: admin._id,
    refreshTokenHash: sha256(refreshToken),
    device: parseDeviceInfo(req.headers['user-agent']),
    ip: getClientIp(req),
    lastActiveAt: new Date(),
    expiresAt,
  });

  return { session, accessToken, refreshToken, refreshMaxAgeMs: maxAgeMs };
}

async function rotateAdminSession(rawRefreshToken, req) {
  let decoded;
  try {
    decoded = adminTokenService.verifyAdminRefreshToken(rawRefreshToken);
  } catch {
    throw new ApiError(401, 'Admin session expired. Please sign in again.', {
      code: 'ADMIN_REFRESH_INVALID',
    });
  }

  const session = await AdminSession.findById(decoded.sid);
  if (!session || session.revokedAt || session.expiresAt <= new Date()) {
    throw new ApiError(401, 'Admin session revoked.', { code: 'ADMIN_SESSION_REVOKED' });
  }

  if (!safeEqual(session.refreshTokenHash, sha256(rawRefreshToken))) {
    session.revokedAt = new Date();
    session.revokedReason = 'refresh_token_reuse_detected';
    await session.save();
    throw new ApiError(401, 'Security alert: admin session revoked.', {
      code: 'ADMIN_TOKEN_REUSE',
    });
  }

  const admin = await SuperAdmin.findById(decoded.sub);
  if (!admin || !admin.isActive || admin.status === ADMIN_STATUSES.DISABLED) {
    session.revokedAt = new Date();
    session.revokedReason = 'admin_inactive';
    await session.save();
    throw new ApiError(401, 'Admin account inactive.', { code: 'ADMIN_INACTIVE' });
  }

  const { token: newRefreshToken, expiresAt, maxAgeMs } = adminTokenService.signAdminRefreshToken(
    admin,
    session._id
  );
  const newAccessToken = adminTokenService.signAdminAccessToken(admin, session._id);

  session.refreshTokenHash = sha256(newRefreshToken);
  session.expiresAt = expiresAt;
  session.lastActiveAt = new Date();
  session.ip = getClientIp(req);
  await session.save();

  return {
    admin,
    session,
    accessToken: newAccessToken,
    refreshToken: newRefreshToken,
    refreshMaxAgeMs: maxAgeMs,
  };
}

async function revokeAllAdminSessions(adminId, { exceptSessionId = null, reason = 'revoke_all' } = {}) {
  const query = { admin: adminId, revokedAt: null };
  if (exceptSessionId) query._id = { $ne: exceptSessionId };
  const result = await AdminSession.updateMany(query, {
    $set: { revokedAt: new Date(), revokedReason: reason },
  });
  sessionCache.invalidateByOwner('admin', adminId);
  return result.modifiedCount;
}

async function listAdminSessions(adminId, currentSessionId) {
  const rows = await AdminSession.find({
    admin: adminId,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ lastActiveAt: -1 })
    .lean();

  return rows.map((s) => ({
    id: s._id.toString(),
    device: s.device,
    ip: s.ip,
    lastActiveAt: s.lastActiveAt,
    isCurrent: currentSessionId ? s._id.toString() === currentSessionId.toString() : false,
  }));
}

async function revokeAdminSessionById(sessionId, adminId) {
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    throw new ApiError(400, 'Invalid session ID.');
  }
  const revoked = await AdminSession.findOneAndUpdate(
    { _id: sessionId, admin: adminId, revokedAt: null },
    { $set: { revokedAt: new Date(), revokedReason: 'admin_manual_revoke' } },
    { new: true }
  );
  sessionCache.invalidateBySession('admin', sessionId);
  return revoked;
}

async function loginAdmin({ email, password }, req) {
  const normalizedEmail = String(email).toLowerCase().trim();
  const admin = await SuperAdmin.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!admin || !admin.isActive || admin.status === ADMIN_STATUSES.DISABLED) {
    throw new ApiError(401, 'Invalid super admin credentials.', {
      code: 'ADMIN_INVALID_CREDENTIALS',
    });
  }

  if (!admin.passwordHash) {
    throw new ApiError(
      400,
      'Complete your Super Admin setup first using Google Sign-In or Email OTP registration.',
      { code: 'ADMIN_SETUP_PENDING' }
    );
  }

  const ok = await admin.comparePassword(password);
  if (!ok) {
    throw new ApiError(401, 'Invalid super admin credentials.', {
      code: 'ADMIN_INVALID_CREDENTIALS',
    });
  }

  if (admin.email === env.superadmin.ownerEmail && admin.role !== 'owner') {
    admin.role = 'owner';
  }
  admin.status = ADMIN_STATUSES.ACTIVE;
  admin.lastLoginAt = new Date();
  admin.lastLoginProvider = 'local';
  await admin.save();

  const bundle = await createAdminSession(admin, req);
  return { admin, ...bundle };
}

async function logoutAdmin(session, admin) {
  if (session && admin) {
    await AdminSession.updateOne(
      { _id: session._id, admin: admin._id },
      { $set: { revokedAt: new Date(), revokedReason: 'admin_logout' } }
    );
    sessionCache.invalidateBySession('admin', session._id);
  }
}

// =============================================================================
// SUPER ADMIN — GOOGLE OAUTH 2.0 (ALLOWLIST-ONLY!)
// =============================================================================

async function handleAdminGoogleProfile(profile, req) {
  const normEmail = profile.email.toLowerCase().trim();
  const check = await resolveAdminAllowlist(normEmail);

  if (!check.allowed) {
    return {
      status: 'error',
      errorMessage:
        check.reason === 'disabled'
          ? 'This Super Admin account has been disabled by the platform owner.'
          : 'This email is not authorized for Super Admin access. Ask the platform owner to grant access first.',
    };
  }

  const existing = check.admin;
  if (existing && existing.passwordHash) {
    // Already registered admin -> seamlessly link Google & log in!
    if (!existing.googleId) existing.googleId = profile.googleId;
    if (!existing.hasProvider('google')) existing.authProviders.push('google');
    if (!existing.avatarUrl && profile.avatarUrl) existing.avatarUrl = profile.avatarUrl;
    if (!existing.name && profile.fullName) existing.name = profile.fullName;
    if (check.role === 'owner' && existing.role !== 'owner') existing.role = 'owner';
    existing.emailVerified = true;
    existing.status = ADMIN_STATUSES.ACTIVE;
    existing.lastLoginAt = new Date();
    existing.lastLoginProvider = 'google';
    await existing.save();

    const bundle = await createAdminSession(existing, req);
    return { status: 'authenticated', admin: existing, ...bundle };
  }

  // New allowlisted/owner/invited admin -> collect name & require password before activating
  const { rawToken, expiresAt } = await tokenService.createActionToken({
    purpose: ACTION_TOKEN_PURPOSES.ADMIN_GOOGLE_ONBOARDING,
    email: normEmail,
    accountType: 'superadmin',
    ttlMinutes: 15,
    payload: {
      googleId: profile.googleId,
      fullName: existing?.name || profile.fullName,
      avatarUrl: profile.avatarUrl || '',
      role: check.role,
    },
  });

  return { status: 'onboarding', rawToken, expiresAt, profile };
}

async function completeAdminGoogleSignup({ rawToken, name, password }, req) {
  const tokenDoc = await tokenService.consumeActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.ADMIN_GOOGLE_ONBOARDING,
    'superadmin'
  );

  const check = await resolveAdminAllowlist(tokenDoc.email);
  if (!check.allowed) {
    throw new ApiError(403, 'This email is no longer authorized for Super Admin access.');
  }

  const payload = tokenDoc.payload || {};
  let admin = check.admin;
  if (!admin) {
    admin = new SuperAdmin({
      email: tokenDoc.email,
      role: check.role || payload.role || 'superadmin',
    });
  }

  admin.name = name.trim();
  admin.googleId = payload.googleId;
  admin.avatarUrl = payload.avatarUrl || admin.avatarUrl || '';
  if (!admin.hasProvider('google')) admin.authProviders.push('google');
  admin.emailVerified = true;
  admin.status = ADMIN_STATUSES.ACTIVE;
  admin.isActive = true;
  if (check.role === 'owner') admin.role = 'owner';
  await admin.setPassword(password);
  admin.lastLoginAt = new Date();
  admin.lastLoginProvider = 'google';
  await admin.save();

  const bundle = await createAdminSession(admin, req);
  return { admin, ...bundle };
}

// =============================================================================
// SUPER ADMIN — EMAIL OTP REGISTRATION (ALLOWLIST-ONLY)
// =============================================================================

async function sendAdminRegisterOtp({ email }) {
  const normEmail = String(email).toLowerCase().trim();
  const check = await resolveAdminAllowlist(normEmail);

  if (!check.allowed) {
    throw new ApiError(
      403,
      check.reason === 'disabled'
        ? 'This Super Admin account is disabled.'
        : 'This email is not authorized for Super Admin registration. Ask the platform owner to grant access first.',
      { code: 'ADMIN_NOT_ALLOWLISTED' }
    );
  }

  if (check.admin && check.admin.passwordHash && check.admin.status === ADMIN_STATUSES.ACTIVE) {
    throw new ApiError(409, 'This Super Admin account is already active. Please sign in instead.', {
      code: 'ADMIN_ALREADY_ACTIVE',
    });
  }

  const otpInfo = await otpService.issueOtp({
    email: normEmail,
    purpose: OTP_PURPOSES.ADMIN_REGISTER,
    accountType: 'superadmin',
    recipientName: check.admin?.name || 'Admin',
    accountLabel: 'Super Admin Account',
  });

  return { email: normEmail, maskedEmail: maskEmail(normEmail), ...otpInfo };
}

async function verifyAdminRegisterOtp({ email, otp }) {
  const normEmail = String(email).toLowerCase().trim();
  await otpService.verifyOtp({
    email: normEmail,
    purpose: OTP_PURPOSES.ADMIN_REGISTER,
    code: otp,
  });

  const { rawToken, expiresAt } = await tokenService.createActionToken({
    purpose: ACTION_TOKEN_PURPOSES.ADMIN_REGISTER_VERIFIED,
    email: normEmail,
    accountType: 'superadmin',
    ttlMinutes: 15,
  });

  return { rawToken, expiresAt, email: normEmail };
}

async function completeAdminEmailSignup({ rawToken, name, password }, req) {
  const tokenDoc = await tokenService.consumeActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.ADMIN_REGISTER_VERIFIED,
    'superadmin'
  );

  const check = await resolveAdminAllowlist(tokenDoc.email);
  if (!check.allowed) {
    throw new ApiError(403, 'This email is no longer authorized for Super Admin access.');
  }

  let admin = check.admin;
  if (!admin) {
    admin = new SuperAdmin({
      email: tokenDoc.email,
      role: check.role || 'superadmin',
    });
  }

  admin.name = name.trim();
  admin.emailVerified = true;
  admin.status = ADMIN_STATUSES.ACTIVE;
  admin.isActive = true;
  if (check.role === 'owner') admin.role = 'owner';
  await admin.setPassword(password);
  admin.lastLoginAt = new Date();
  admin.lastLoginProvider = 'local';
  await admin.save();

  const bundle = await createAdminSession(admin, req);
  return { admin, ...bundle };
}

// =============================================================================
// SUPER ADMIN — FORGOT PASSWORD AFTER OTP VERIFICATION
// =============================================================================

async function sendAdminResetOtp({ email }) {
  const normEmail = String(email).toLowerCase().trim();
  const admin = await SuperAdmin.findOne({ email: normEmail });

  const generic = {
    email: normEmail,
    maskedEmail: maskEmail(normEmail),
    expiresInSeconds: env.otp.expiryMinutes * 60,
    resendCooldownSeconds: env.otp.resendCooldownSeconds,
    devOtp: null,
  };

  if (!admin || !admin.isActive || admin.status === ADMIN_STATUSES.DISABLED) {
    if (env.isDevelopment) {
      console.log(`[SuperAdmin Reset] No active admin found for ${normEmail}`);
    }
    return generic;
  }

  const otpInfo = await otpService.issueOtp({
    email: normEmail,
    purpose: OTP_PURPOSES.ADMIN_PASSWORD_RESET,
    accountType: 'superadmin',
    recipientName: admin.name || 'Super Admin',
    accountLabel: 'Super Admin Account',
  });

  return { email: normEmail, maskedEmail: maskEmail(normEmail), ...otpInfo };
}

async function verifyAdminResetOtp({ email, otp }) {
  const normEmail = String(email).toLowerCase().trim();
  await otpService.verifyOtp({
    email: normEmail,
    purpose: OTP_PURPOSES.ADMIN_PASSWORD_RESET,
    code: otp,
  });

  const { rawToken, expiresAt } = await tokenService.createActionToken({
    purpose: ACTION_TOKEN_PURPOSES.ADMIN_RESET_VERIFIED,
    email: normEmail,
    accountType: 'superadmin',
    ttlMinutes: 15,
  });

  return { rawToken, expiresAt, email: normEmail };
}

async function resetAdminPassword({ rawToken, password }) {
  const tokenDoc = await tokenService.consumeActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.ADMIN_RESET_VERIFIED,
    'superadmin'
  );

  const admin = await SuperAdmin.findOne({ email: tokenDoc.email }).select('+passwordHash');
  if (!admin || !admin.isActive || admin.status === ADMIN_STATUSES.DISABLED) {
    throw new ApiError(404, 'Super Admin account not found or disabled.');
  }

  await admin.setPassword(password);
  admin.status = ADMIN_STATUSES.ACTIVE;
  admin.emailVerified = true;
  admin.tokenVersion = (admin.tokenVersion || 0) + 1;
  await admin.save();

  await revokeAllAdminSessions(admin._id, { reason: 'admin_password_reset' });

  mailService
    .sendPasswordChangedEmail({ to: admin.email, name: admin.name || 'Super Admin' })
    .catch(() => {});

  return { admin };
}

// =============================================================================
// SUPER ADMIN — AUTHENTICATED CHANGE PASSWORD AFTER OTP VERIFICATION
// =============================================================================

async function sendAdminChangePasswordOtp(admin) {
  const otpInfo = await otpService.issueOtp({
    email: admin.email,
    purpose: OTP_PURPOSES.ADMIN_CHANGE_PASSWORD,
    accountType: 'superadmin',
    recipientName: admin.name || 'Super Admin',
    accountLabel: 'Super Admin Account',
  });
  return { email: admin.email, maskedEmail: maskEmail(admin.email), ...otpInfo };
}

async function verifyAdminChangePasswordOtp({ admin, otp }) {
  await otpService.verifyOtp({
    email: admin.email,
    purpose: OTP_PURPOSES.ADMIN_CHANGE_PASSWORD,
    code: otp,
  });

  const { rawToken, expiresAt } = await tokenService.createActionToken({
    purpose: ACTION_TOKEN_PURPOSES.ADMIN_CHANGE_PW_VERIFIED,
    email: admin.email,
    accountType: 'superadmin',
    ttlMinutes: 10,
  });
  return { rawToken, expiresAt };
}

async function completeAdminChangePassword({ rawToken, adminId, currentSessionId, newPassword }) {
  const tokenDoc = await tokenService.consumeActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.ADMIN_CHANGE_PW_VERIFIED,
    'superadmin'
  );

  const admin = await SuperAdmin.findById(adminId).select('+passwordHash');
  if (!admin || admin.email !== tokenDoc.email) {
    throw new ApiError(403, 'OTP verification does not match this Super Admin account.');
  }

  await admin.setPassword(newPassword);
  admin.tokenVersion = (admin.tokenVersion || 0) + 1;
  await admin.save();

  const revokedCount = await revokeAllAdminSessions(admin._id, {
    exceptSessionId: currentSessionId,
    reason: 'admin_password_changed',
  });

  mailService
    .sendPasswordChangedEmail({ to: admin.email, name: admin.name || 'Super Admin' })
    .catch(() => {});

  return { admin, revokedCount };
}

module.exports = {
  resolveAdminAllowlist,
  createAdminSession,
  rotateAdminSession,
  revokeAllAdminSessions,
  listAdminSessions,
  revokeAdminSessionById,
  loginAdmin,
  logoutAdmin,
  handleAdminGoogleProfile,
  completeAdminGoogleSignup,
  sendAdminRegisterOtp,
  verifyAdminRegisterOtp,
  completeAdminEmailSignup,
  sendAdminResetOtp,
  verifyAdminResetOtp,
  resetAdminPassword,
  sendAdminChangePasswordOtp,
  verifyAdminChangePasswordOtp,
  completeAdminChangePassword,
};
