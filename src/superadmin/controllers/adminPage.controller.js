const env = require('../../config/env');
const { ORGANIZATION_TYPES, ACTION_TOKEN_PURPOSES } = require('../../config/constants');
const { ADMIN_COOKIE_NAMES, AUDIT_ACTIONS } = require('../admin.constants');
const adminOrgService = require('../services/adminOrg.service');
const adminAuthService = require('../services/adminAuth.service');
const adminTeamService = require('../services/adminTeam.service');
const tokenService = require('../../user_org_auth/services/token.service');
const asyncHandler = require('../../utils/asyncHandler');

const renderAdminLogin = (req, res) => {
  const flash = {};
  if (req.query.error) flash.error = String(req.query.error).slice(0, 240);
  if (req.query.reset === 'success') {
    flash.success = 'Super Admin password updated. Please sign in with your new password.';
  }
  if (req.query.logout === 'success') {
    flash.info = 'Signed out of Super Admin safely.';
  }
  return res.render('superadmin/views/login', {
    title: 'Super Admin Sign In',
    flash,
  });
};

const renderAdminRegister = (req, res) => {
  const flash = {};
  if (req.query.error) flash.error = String(req.query.error).slice(0, 240);
  return res.render('superadmin/views/register', {
    title: 'Activate Super Admin',
    flash,
  });
};

const renderAdminCompleteGoogle = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[ADMIN_COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN];
  const tokenDoc = await tokenService.peekActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.ADMIN_GOOGLE_ONBOARDING
  );

  if (!tokenDoc || tokenDoc.accountType !== 'superadmin') {
    tokenService.clearFlowCookie(res, ADMIN_COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN);
    return res.redirect(
      `/superadmin/register?error=${encodeURIComponent('Your Google verification session expired. Please continue with Google again.')}`
    );
  }

  return res.render('superadmin/views/complete-google', {
    title: 'Complete Super Admin Setup',
    googleProfile: {
      email: tokenDoc.email,
      fullName: tokenDoc.payload?.fullName || '',
      avatarUrl: tokenDoc.payload?.avatarUrl || '',
      role: tokenDoc.payload?.role || 'superadmin',
    },
    flash: {},
  });
});

const renderAdminForgotPassword = (req, res) => {
  return res.render('superadmin/views/forgot-password', {
    title: 'Reset Super Admin Password',
    flash: {},
  });
};

const renderAdminDashboard = asyncHandler(async (req, res) => {
  const stats = await adminOrgService.getDashboardStats();
  return res.render('superadmin/views/dashboard', {
    title: 'Super Admin Overview',
    activeAdminNav: 'dashboard',
    stats,
    pendingCount: stats.pendingOrgs,
    flash: {},
  });
});

const renderOrganizations = asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'all');
  const verified = String(req.query.verified || '');
  const type = String(req.query.type || '');
  const search = String(req.query.search || '');
  const page = Number.parseInt(req.query.page, 10) || 1;

  const result = await adminOrgService.listOrganizations({
    status,
    verified,
    type,
    search,
    page,
    limit: 20,
  });

  return res.render('superadmin/views/organizations', {
    title: 'Organizations',
    activeAdminNav: 'organizations',
    organizationTypes: ORGANIZATION_TYPES,
    filters: { status, verified, type, search },
    result,
    pendingCount: result.statusCounts.pending,
    flash: {},
  });
});

const renderOrganizationDetail = asyncHandler(async (req, res) => {
  const detail = await adminOrgService.getOrganizationDetail(req.params.orgId);
  return res.render('superadmin/views/organization-detail', {
    title: detail.organization.name,
    activeAdminNav: 'organizations',
    org: detail.organization,
    activeSessions: detail.activeSessions,
    auditLogs: detail.auditLogs,
    flash: {},
  });
});

const renderTeamAdmins = asyncHandler(async (req, res) => {
  const admins = await adminTeamService.listAdmins();
  return res.render('superadmin/views/admins', {
    title: 'Team Access',
    activeAdminNav: 'admins',
    admins,
    ownerEmail: env.superadmin.ownerEmail,
    envAllowlist: env.superadmin.extraEmails,
    isOwner: Boolean(res.locals.currentAdmin?.isOwner),
    flash: {},
  });
});

const renderAdminSecurity = asyncHandler(async (req, res) => {
  const sessions = await adminAuthService.listAdminSessions(
    req.superAdmin._id,
    req.adminSession._id
  );
  return res.render('superadmin/views/security', {
    title: 'Security & Password',
    activeAdminNav: 'security',
    sessions,
    flash: {},
  });
});

const renderAuditLogs = asyncHandler(async (req, res) => {
  const action = String(req.query.action || '');
  const logs = await adminOrgService.listAuditLogs({ limit: 80, action });
  return res.render('superadmin/views/audit-logs', {
    title: 'Audit Logs',
    activeAdminNav: 'audit',
    actionFilter: action,
    actions: Object.values(AUDIT_ACTIONS),
    logs,
    flash: {},
  });
});

module.exports = {
  renderAdminLogin,
  renderAdminRegister,
  renderAdminCompleteGoogle,
  renderAdminForgotPassword,
  renderAdminDashboard,
  renderOrganizations,
  renderOrganizationDetail,
  renderTeamAdmins,
  renderAdminSecurity,
  renderAuditLogs,
};
