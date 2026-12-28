const env = require('../../config/env');
const { ADMIN_COOKIE_NAMES } = require('../admin.constants');
const adminAuthService = require('../services/adminAuth.service');
const adminTokenService = require('../services/adminToken.service');
const adminOrgService = require('../services/adminOrg.service');
const adminTeamService = require('../services/adminTeam.service');
const tokenService = require('../../user_org_auth/services/token.service');
const asyncHandler = require('../../utils/asyncHandler');

const login = asyncHandler(async (req, res) => {
  const result = await adminAuthService.loginAdmin(req.body, req);
  adminTokenService.setAdminCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    refreshMaxAgeMs: result.refreshMaxAgeMs,
  });

  return res.status(200).json({
    success: true,
    message: `Welcome, ${result.admin.name || result.admin.email}.`,
    redirectTo: '/superadmin',
    admin: result.admin.toSafeJSON(),
  });
});

const logout = asyncHandler(async (req, res) => {
  await adminAuthService.logoutAdmin(req.adminSession, req.superAdmin);
  adminTokenService.clearAdminCookies(res);

  if (req.originalUrl.startsWith('/api/')) {
    return res.status(200).json({
      success: true,
      redirectTo: '/superadmin/login?logout=success',
    });
  }
  return res.redirect('/superadmin/login?logout=success');
});

// Allowlisted Email OTP Registration
const sendRegisterOtp = asyncHandler(async (req, res) => {
  const data = await adminAuthService.sendAdminRegisterOtp(req.body);
  return res.status(200).json({
    success: true,
    message: `We sent a ${env.otp.length}-digit verification code to ${data.maskedEmail}.`,
    data,
  });
});

const verifyRegisterOtp = asyncHandler(async (req, res) => {
  const { rawToken, email } = await adminAuthService.verifyAdminRegisterOtp(req.body);
  tokenService.setFlowCookie(res, ADMIN_COOKIE_NAMES.REGISTER_TOKEN, rawToken, 15);
  return res.status(200).json({
    success: true,
    message: 'Email verified! Confirm your name and create a strong password.',
    data: { email },
  });
});

const completeRegister = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[ADMIN_COOKIE_NAMES.REGISTER_TOKEN];
  const result = await adminAuthService.completeAdminEmailSignup({ rawToken, ...req.body }, req);
  tokenService.clearFlowCookie(res, ADMIN_COOKIE_NAMES.REGISTER_TOKEN);
  adminTokenService.setAdminCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    refreshMaxAgeMs: result.refreshMaxAgeMs,
  });

  return res.status(201).json({
    success: true,
    message: 'Super Admin account activated!',
    redirectTo: '/superadmin',
    admin: result.admin.toSafeJSON(),
  });
});

// Forgot Password after OTP verification
const sendForgotOtp = asyncHandler(async (req, res) => {
  const data = await adminAuthService.sendAdminResetOtp(req.body);
  return res.status(200).json({
    success: true,
    message: `If an active Super Admin matches ${data.maskedEmail}, we've sent a ${env.otp.length}-digit reset code.`,
    data,
  });
});

const verifyForgotOtp = asyncHandler(async (req, res) => {
  const { rawToken, email } = await adminAuthService.verifyAdminResetOtp(req.body);
  tokenService.setFlowCookie(res, ADMIN_COOKIE_NAMES.RESET_TOKEN, rawToken, 15);
  return res.status(200).json({
    success: true,
    message: 'Code verified. Create your new password below.',
    data: { email },
  });
});

const resetForgotPassword = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[ADMIN_COOKIE_NAMES.RESET_TOKEN];
  await adminAuthService.resetAdminPassword({ rawToken, password: req.body.password });
  tokenService.clearFlowCookie(res, ADMIN_COOKIE_NAMES.RESET_TOKEN);
  adminTokenService.clearAdminCookies(res);

  return res.status(200).json({
    success: true,
    message: 'Password updated! Please sign in with your new password.',
    redirectTo: '/superadmin/login?reset=success',
  });
});

// Authenticated Change Password AFTER OTP verification
const sendChangePasswordOtp = asyncHandler(async (req, res) => {
  const data = await adminAuthService.sendAdminChangePasswordOtp(req.superAdmin);
  return res.status(200).json({
    success: true,
    message: `We sent a ${env.otp.length}-digit security code to ${data.maskedEmail}.`,
    data,
  });
});

const verifyChangePasswordOtp = asyncHandler(async (req, res) => {
  const { rawToken } = await adminAuthService.verifyAdminChangePasswordOtp({
    admin: req.superAdmin,
    otp: req.body.otp,
  });
  tokenService.setFlowCookie(res, ADMIN_COOKIE_NAMES.CHANGE_PW_TOKEN, rawToken, 10);
  return res.status(200).json({
    success: true,
    message: 'OTP verified. Now set your new password.',
  });
});

const completeChangePassword = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[ADMIN_COOKIE_NAMES.CHANGE_PW_TOKEN];
  const { admin, revokedCount } = await adminAuthService.completeAdminChangePassword({
    rawToken,
    adminId: req.superAdmin._id,
    currentSessionId: req.adminSession._id,
    newPassword: req.body.password,
  });
  tokenService.clearFlowCookie(res, ADMIN_COOKIE_NAMES.CHANGE_PW_TOKEN);

  // Refresh caller's access cookie with incremented tokenVersion so they remain signed in
  const freshAccess = adminTokenService.signAdminAccessToken(admin, req.adminSession._id);
  res.cookie(
    ADMIN_COOKIE_NAMES.ACCESS_TOKEN,
    freshAccess,
    tokenService.getBaseCookieOptions({
      maxAge: tokenService.parseDurationToMs(env.superadmin.accessExpiresIn),
    })
  );

  return res.status(200).json({
    success: true,
    message:
      revokedCount > 0
        ? `Password updated and ${revokedCount} other session${revokedCount === 1 ? '' : 's'} signed out.`
        : 'Super Admin password updated successfully.',
  });
});

const revokeAdminSession = asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  const revoked = await adminAuthService.revokeAdminSessionById(sessionId, req.superAdmin._id);
  if (!revoked) {
    return res.status(404).json({ success: false, message: 'Session not found.' });
  }
  const isCurrent = sessionId === req.adminSession._id.toString();
  if (isCurrent) adminTokenService.clearAdminCookies(res);
  return res.status(200).json({
    success: true,
    message: isCurrent ? 'Current session signed out.' : 'Admin session revoked.',
    redirectTo: isCurrent ? '/superadmin/login?logout=success' : null,
  });
});

const revokeOtherAdminSessions = asyncHandler(async (req, res) => {
  const count = await adminAuthService.revokeAllAdminSessions(req.superAdmin._id, {
    exceptSessionId: req.adminSession._id,
    reason: 'admin_sign_out_others',
  });
  return res.status(200).json({
    success: true,
    message:
      count > 0
        ? `Signed out ${count} other admin session${count === 1 ? '' : 's'}.`
        : 'No other active admin sessions.',
  });
});

// Multi-Admin Team Access Management (Owner-only write actions)
const listAdmins = asyncHandler(async (req, res) => {
  const admins = await adminTeamService.listAdmins();
  return res.status(200).json({ success: true, data: { admins } });
});

const inviteAdmin = asyncHandler(async (req, res) => {
  const admin = await adminTeamService.inviteAdmin({
    email: req.body.email,
    name: req.body.name,
    owner: req.superAdmin,
    req,
  });
  return res.status(201).json({
    success: true,
    message: `Super Admin access granted to ${admin.email}. Invite email sent.`,
    data: { admin },
  });
});

const toggleAdminStatus = asyncHandler(async (req, res) => {
  const admin = await adminTeamService.toggleAdminStatus({
    targetId: req.params.adminId,
    active: req.body.active,
    owner: req.superAdmin,
    req,
  });
  return res.status(200).json({
    success: true,
    message: req.body.active
      ? `Access enabled for ${admin.email}.`
      : `Access disabled for ${admin.email} and active sessions revoked.`,
    data: { admin },
  });
});

const removeAdmin = asyncHandler(async (req, res) => {
  const { removedEmail } = await adminTeamService.removeAdmin({
    targetId: req.params.adminId,
    owner: req.superAdmin,
    req,
  });
  return res.status(200).json({
    success: true,
    message: `Removed ${removedEmail} from Super Admin access.`,
  });
});

// Organization Management APIs
const listOrgs = asyncHandler(async (req, res) => {
  const data = await adminOrgService.listOrganizations(req.query);
  return res.status(200).json({ success: true, data });
});

const getOrg = asyncHandler(async (req, res) => {
  const data = await adminOrgService.getOrganizationDetail(req.params.orgId);
  return res.status(200).json({ success: true, data });
});

const approveOrg = asyncHandler(async (req, res) => {
  const organization = await adminOrgService.approveOrganization({
    orgId: req.params.orgId,
    note: req.body.note,
    admin: req.superAdmin,
    req,
  });
  return res.status(200).json({
    success: true,
    message: `${organization.name} has been approved.`,
    data: { organization },
  });
});

const rejectOrg = asyncHandler(async (req, res) => {
  const organization = await adminOrgService.rejectOrganization({
    orgId: req.params.orgId,
    reason: req.body.reason,
    admin: req.superAdmin,
    req,
  });
  return res.status(200).json({
    success: true,
    message: `${organization.name} has been rejected.`,
    data: { organization },
  });
});

const suspendOrg = asyncHandler(async (req, res) => {
  const organization = await adminOrgService.suspendOrganization({
    orgId: req.params.orgId,
    reason: req.body.reason,
    admin: req.superAdmin,
    req,
  });
  return res.status(200).json({
    success: true,
    message: `${organization.name} has been suspended and all active sessions revoked.`,
    data: { organization },
  });
});

const reactivateOrg = asyncHandler(async (req, res) => {
  const organization = await adminOrgService.reactivateOrganization({
    orgId: req.params.orgId,
    note: req.body.note,
    admin: req.superAdmin,
    req,
  });
  return res.status(200).json({
    success: true,
    message: `${organization.name} has been reactivated.`,
    data: { organization },
  });
});

const toggleBlueTick = asyncHandler(async (req, res) => {
  const organization = await adminOrgService.setBlueTickVerification({
    orgId: req.params.orgId,
    verified: req.body.verified,
    note: req.body.note,
    admin: req.superAdmin,
    req,
  });
  return res.status(200).json({
    success: true,
    message: organization.isBlueTickVerified
      ? `Blue Tick granted to ${organization.name}.`
      : `Blue Tick removed from ${organization.name}.`,
    data: { organization },
  });
});

const saveNotes = asyncHandler(async (req, res) => {
  const organization = await adminOrgService.updateAdminNotes({
    orgId: req.params.orgId,
    adminNotes: req.body.adminNotes,
    admin: req.superAdmin,
    req,
  });
  return res.status(200).json({
    success: true,
    message: 'Internal notes saved.',
    data: { organization },
  });
});

module.exports = {
  login,
  logout,
  sendRegisterOtp,
  verifyRegisterOtp,
  completeRegister,
  sendForgotOtp,
  verifyForgotOtp,
  resetForgotPassword,
  sendChangePasswordOtp,
  verifyChangePasswordOtp,
  completeChangePassword,
  revokeAdminSession,
  revokeOtherAdminSessions,
  listAdmins,
  inviteAdmin,
  toggleAdminStatus,
  removeAdmin,
  listOrgs,
  getOrg,
  approveOrg,
  rejectOrg,
  suspendOrg,
  reactivateOrg,
  toggleBlueTick,
  saveNotes,
};
