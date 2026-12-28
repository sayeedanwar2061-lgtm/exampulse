const env = require('../../config/env');
const {
  ACCOUNT_TYPES,
  ACTION_TOKEN_PURPOSES,
  COOKIE_NAMES,
  ORGANIZATION_TYPES,
} = require('../../config/constants');
const tokenService = require('../services/token.service');
const asyncHandler = require('../../utils/asyncHandler');

function sanitizeNextUrl(raw) {
  if (typeof raw !== 'string') return '/dashboard';
  if (!raw.startsWith('/') || raw.startsWith('//')) return '/dashboard';
  if (raw.startsWith('/login') || raw.startsWith('/register')) return '/dashboard';
  return raw;
}

const renderLogin = (req, res) => {
  const initialType =
    req.query.type === ACCOUNT_TYPES.ORGANIZATION ? ACCOUNT_TYPES.ORGANIZATION : ACCOUNT_TYPES.USER;
  const flash = {};
  if (req.query.error) flash.error = String(req.query.error).slice(0, 240);
  if (req.query.reset === 'success') {
    flash.success = 'Your password has been reset. You can now sign in with your new password.';
  }
  if (req.query.logout === 'success') {
    flash.info = 'You have been signed out safely.';
  }

  return res.render('user_org_auth/views/login', {
    title: 'Sign in',
    initialType,
    nextUrl: sanitizeNextUrl(req.query.next),
    flash,
    demoAccounts: env.demo.enabled
      ? {
          userEmail: env.demo.userEmail,
          userPassword: env.demo.userPassword,
          orgEmail: env.demo.orgEmail,
          orgPassword: env.demo.orgPassword,
        }
      : null,
  });
};

const renderRegisterUser = (req, res) => {
  const flash = {};
  if (req.query.error) flash.error = String(req.query.error).slice(0, 240);
  return res.render('user_org_auth/views/register-user', {
    title: 'Create individual account',
    flash,
  });
};

const renderCompleteGoogle = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN];
  const tokenDoc = await tokenService.peekActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.GOOGLE_ONBOARDING
  );

  if (!tokenDoc || tokenDoc.accountType !== ACCOUNT_TYPES.USER) {
    tokenService.clearFlowCookie(res, COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN);
    return res.redirect(
      `/register/user?error=${encodeURIComponent('Your Google sign-up session expired. Please continue with Google again.')}`
    );
  }

  return res.render('user_org_auth/views/complete-google', {
    title: 'Complete your account',
    googleProfile: {
      email: tokenDoc.email,
      fullName: tokenDoc.payload?.fullName || '',
      avatarUrl: tokenDoc.payload?.avatarUrl || '',
    },
    flash: {},
  });
});

const renderRegisterOrganization = (req, res) => {
  const flash = {};
  if (req.query.error) flash.error = String(req.query.error).slice(0, 240);
  return res.render('user_org_auth/views/register-organization', {
    title: 'Register organization',
    organizationTypes: ORGANIZATION_TYPES,
    flash,
  });
};

const renderCompleteGoogleOrganization = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN];
  const tokenDoc = await tokenService.peekActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.GOOGLE_ONBOARDING
  );

  if (!tokenDoc || tokenDoc.accountType !== ACCOUNT_TYPES.ORGANIZATION) {
    tokenService.clearFlowCookie(res, COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN);
    return res.redirect(
      `/register/organization?error=${encodeURIComponent('Your Google sign-up session expired. Please continue with Google again.')}`
    );
  }

  return res.render('user_org_auth/views/complete-google-organization', {
    title: 'Complete organization setup',
    googleProfile: {
      email: tokenDoc.email,
      fullName: tokenDoc.payload?.fullName || '',
      avatarUrl: tokenDoc.payload?.avatarUrl || '',
    },
    organizationTypes: ORGANIZATION_TYPES,
    flash: {},
  });
});

const renderForgotPassword = (req, res) => {
  const initialType =
    req.query.type === ACCOUNT_TYPES.ORGANIZATION ? ACCOUNT_TYPES.ORGANIZATION : ACCOUNT_TYPES.USER;
  return res.render('user_org_auth/views/forgot-password', {
    title: 'Reset password',
    initialType,
    flash: {},
  });
};

module.exports = {
  renderLogin,
  renderRegisterUser,
  renderCompleteGoogle,
  renderRegisterOrganization,
  renderCompleteGoogleOrganization,
  renderForgotPassword,
};
