const env = require('../../config/env');
const { COOKIE_NAMES } = require('../../config/constants');
const authService = require('../services/auth.service');
const tokenService = require('../services/token.service');
const sessionService = require('../services/session.service');
const asyncHandler = require('../../utils/asyncHandler');

function sanitizeRedirect(raw) {
  if (typeof raw !== 'string') return '/dashboard';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/dashboard';
  return raw;
}

const login = asyncHandler(async (req, res) => {
  const result = await authService.loginWithPassword(req.body, req);
  tokenService.setAuthCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    refreshMaxAgeMs: result.refreshMaxAgeMs,
  });

  return res.status(200).json({
    success: true,
    message: `Welcome back, ${result.account.displayName}!`,
    redirectTo: sanitizeRedirect(req.body.nextUrl || '/dashboard'),
    user: result.account.toSafeJSON(),
  });
});

const demoLogin = asyncHandler(async (req, res) => {
  const result = await authService.loginDemoAccount(req.body.accountType, req);
  tokenService.setAuthCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    refreshMaxAgeMs: result.refreshMaxAgeMs,
  });

  return res.status(200).json({
    success: true,
    message: `Signed in to demo ${result.account.accountType === 'organization' ? 'organization' : 'user'} account.`,
    redirectTo: '/dashboard',
    user: result.account.toSafeJSON(),
  });
});

const refresh = asyncHandler(async (req, res) => {
  const rawRefresh = req.cookies?.[COOKIE_NAMES.REFRESH_TOKEN];
  if (!rawRefresh) {
    return res.status(401).json({
      success: false,
      code: 'REFRESH_MISSING',
      message: 'Session expired. Please sign in again.',
    });
  }

  const rotated = await sessionService.rotateSession(rawRefresh, req);
  tokenService.setAuthCookies(res, {
    accessToken: rotated.accessToken,
    refreshToken: rotated.refreshToken,
    refreshMaxAgeMs: rotated.refreshMaxAgeMs,
  });

  return res.status(200).json({
    success: true,
    user: rotated.account.toSafeJSON(),
  });
});

const logout = asyncHandler(async (req, res) => {
  if (req.session && req.user) {
    await sessionService.revokeSessionById(req.session._id, req.user._id, 'user_logout');
  }
  tokenService.clearAuthCookies(res);

  if (req.originalUrl.startsWith('/api/')) {
    return res.status(200).json({
      success: true,
      message: 'Signed out successfully.',
      redirectTo: '/login?logout=success',
    });
  }
  return res.redirect('/login?logout=success');
});

// Individual User Email OTP Registration
const sendUserRegisterOtp = asyncHandler(async (req, res) => {
  const data = await authService.sendUserRegistrationOtp(req.body);
  return res.status(200).json({
    success: true,
    message: `We sent a ${env.otp.length}-digit verification code to ${data.maskedEmail}.`,
    data,
  });
});

const verifyUserRegisterOtp = asyncHandler(async (req, res) => {
  const { rawToken, email } = await authService.verifyUserRegistrationOtp(req.body);
  tokenService.setFlowCookie(res, COOKIE_NAMES.USER_REG_TOKEN, rawToken, 15);
  return res.status(200).json({
    success: true,
    message: 'Email verified! Now complete your profile and set a password.',
    data: { email },
  });
});

const completeUserRegister = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[COOKIE_NAMES.USER_REG_TOKEN];
  const result = await authService.completeUserEmailRegistration(
    { rawToken, ...req.body },
    req
  );
  tokenService.clearFlowCookie(res, COOKIE_NAMES.USER_REG_TOKEN);
  tokenService.setAuthCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    refreshMaxAgeMs: result.refreshMaxAgeMs,
  });

  return res.status(201).json({
    success: true,
    message: 'Account created successfully!',
    redirectTo: '/dashboard?welcome=1',
    user: result.account.toSafeJSON(),
  });
});

// Organization Email OTP Registration
const sendOrgRegisterOtp = asyncHandler(async (req, res) => {
  const data = await authService.sendOrganizationRegistrationOtp(req.body);
  return res.status(200).json({
    success: true,
    message: `We sent a ${env.otp.length}-digit verification code to ${data.maskedEmail}.`,
    data,
  });
});

const verifyOrgRegisterOtp = asyncHandler(async (req, res) => {
  const { rawToken, email, organization } = await authService.verifyOrganizationRegistrationOtp(
    req.body
  );
  tokenService.setFlowCookie(res, COOKIE_NAMES.ORG_REG_TOKEN, rawToken, 15);
  return res.status(200).json({
    success: true,
    message: 'Official email verified! Create a secure password to finish.',
    data: { email, organization },
  });
});

const completeOrgRegister = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[COOKIE_NAMES.ORG_REG_TOKEN];
  const result = await authService.completeOrganizationRegistration(
    { rawToken, password: req.body.password },
    req
  );
  tokenService.clearFlowCookie(res, COOKIE_NAMES.ORG_REG_TOKEN);
  tokenService.setAuthCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    refreshMaxAgeMs: result.refreshMaxAgeMs,
  });

  return res.status(201).json({
    success: true,
    message: 'Organization account created successfully!',
    redirectTo: '/dashboard?welcome=1',
    user: result.account.toSafeJSON(),
  });
});

// Forgot Password (Both Account Types)
const sendForgotOtp = asyncHandler(async (req, res) => {
  const data = await authService.sendPasswordResetOtp(req.body);
  return res.status(200).json({
    success: true,
    message: `If an active account matches ${data.maskedEmail}, we've sent a ${env.otp.length}-digit reset code.`,
    data,
  });
});

const verifyForgotOtp = asyncHandler(async (req, res) => {
  const { rawToken, email, accountType } = await authService.verifyPasswordResetOtp(req.body);
  tokenService.setFlowCookie(res, COOKIE_NAMES.RESET_TOKEN, rawToken, 15);
  return res.status(200).json({
    success: true,
    message: 'Code verified. Create your new password below.',
    data: { email, accountType },
  });
});

const resetForgotPassword = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[COOKIE_NAMES.RESET_TOKEN];
  const { accountType } = await authService.resetPassword({
    rawToken,
    password: req.body.password,
  });
  tokenService.clearFlowCookie(res, COOKIE_NAMES.RESET_TOKEN);
  tokenService.clearAuthCookies(res);

  return res.status(200).json({
    success: true,
    message: 'Password reset successfully! Please sign in with your new password.',
    redirectTo: `/login?type=${encodeURIComponent(accountType)}&reset=success`,
  });
});

// Authenticated Account & Sessions Endpoints
const getMe = (req, res) => {
  return res.status(200).json({
    success: true,
    user: req.user.toSafeJSON(),
  });
};

const changePassword = asyncHandler(async (req, res) => {
  const { account, revokedCount } = await authService.changePassword({
    accountId: req.user._id,
    currentSessionId: req.session._id,
    currentPassword: req.body.currentPassword,
    newPassword: req.body.newPassword,
  });

  // Issue fresh access token reflecting updated tokenVersion so caller stays signed in
  const freshAccess = tokenService.signAccessToken(account, req.session._id);
  res.cookie(
    COOKIE_NAMES.ACCESS_TOKEN,
    freshAccess,
    tokenService.getBaseCookieOptions({
      maxAge: tokenService.parseDurationToMs(env.jwt.accessExpiresIn),
    })
  );

  return res.status(200).json({
    success: true,
    message:
      revokedCount > 0
        ? `Password updated and ${revokedCount} other session${revokedCount === 1 ? '' : 's'} signed out.`
        : 'Password updated successfully.',
  });
});

const revokeSession = asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  const revoked = await sessionService.revokeSessionById(sessionId, req.user._id, 'manual_revoke');

  if (!revoked) {
    return res.status(404).json({
      success: false,
      message: 'Session not found or already revoked.',
    });
  }

  const revokedCurrent = sessionId === req.session._id.toString();
  if (revokedCurrent) {
    tokenService.clearAuthCookies(res);
  }

  return res.status(200).json({
    success: true,
    message: revokedCurrent ? 'Current session revoked.' : 'Device signed out successfully.',
    redirectTo: revokedCurrent ? '/login?logout=success' : null,
  });
});

const revokeOtherSessions = asyncHandler(async (req, res) => {
  const count = await sessionService.revokeAllSessions(req.user._id, {
    exceptSessionId: req.session._id,
    reason: 'sign_out_other_devices',
  });
  return res.status(200).json({
    success: true,
    message:
      count > 0
        ? `Signed out ${count} other active session${count === 1 ? '' : 's'}.`
        : 'No other active sessions to sign out.',
    count,
  });
});

module.exports = {
  login,
  demoLogin,
  refresh,
  logout,
  sendUserRegisterOtp,
  verifyUserRegisterOtp,
  completeUserRegister,
  sendOrgRegisterOtp,
  verifyOrgRegisterOtp,
  completeOrgRegister,
  sendForgotOtp,
  verifyForgotOtp,
  resetForgotPassword,
  getMe,
  changePassword,
  revokeSession,
  revokeOtherSessions,
};
