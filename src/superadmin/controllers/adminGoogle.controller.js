const env = require('../../config/env');
const { COOKIE_NAMES } = require('../../config/constants');
const { ADMIN_COOKIE_NAMES } = require('../admin.constants');
const googleService = require('../../user_org_auth/services/google.service');
const tokenService = require('../../user_org_auth/services/token.service');
const adminAuthService = require('../services/adminAuth.service');
const adminTokenService = require('../services/adminToken.service');
const { sha256 } = require('../../utils/crypto');
const asyncHandler = require('../../utils/asyncHandler');

const startAdminGoogleAuth = (req, res) => {
  const intent = req.query.intent === 'register' ? 'register' : 'login';
  const fallbackPage = intent === 'register' ? '/superadmin/register' : '/superadmin/login';

  if (!env.google.configured) {
    const message = env.flags.devGoogleMock
      ? 'Use the Google button directly to launch the development simulator.'
      : 'Google Sign-In is not configured yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.';
    return res.redirect(`${fallbackPage}?error=${encodeURIComponent(message)}`);
  }

  const { url, stateNonce } = googleService.buildAuthorizationUrl(intent, 'superadmin');
  tokenService.setFlowCookie(res, COOKIE_NAMES.OAUTH_STATE, stateNonce, 10);
  return res.redirect(url);
};

async function finishAdminGoogleCallback(profile, fallbackPage, req, res) {
  const outcome = await adminAuthService.handleAdminGoogleProfile(profile, req);

  if (outcome.status === 'error') {
    return res.redirect(`${fallbackPage}?error=${encodeURIComponent(outcome.errorMessage)}`);
  }

  if (outcome.status === 'onboarding') {
    tokenService.setFlowCookie(res, ADMIN_COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN, outcome.rawToken, 15);
    return res.redirect('/superadmin/complete-google');
  }

  adminTokenService.setAdminCookies(res, {
    accessToken: outcome.accessToken,
    refreshToken: outcome.refreshToken,
    refreshMaxAgeMs: outcome.refreshMaxAgeMs,
  });
  return res.redirect('/superadmin');
}

const devMockAdminGoogle = asyncHandler(async (req, res) => {
  if (!env.flags.devGoogleMock) {
    return res.status(404).json({
      success: false,
      message: 'Development Google mock is disabled in this environment.',
    });
  }

  const email = req.body.email.toLowerCase().trim();
  const profile = {
    googleId: `dev-admin-google-${sha256(email).slice(0, 24)}`,
    email,
    fullName: req.body.fullName.trim(),
    avatarUrl: '',
    emailVerified: true,
  };

  const outcome = await adminAuthService.handleAdminGoogleProfile(profile, req);

  if (outcome.status === 'error') {
    return res.status(403).json({ success: false, message: outcome.errorMessage });
  }

  if (outcome.status === 'onboarding') {
    tokenService.setFlowCookie(res, ADMIN_COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN, outcome.rawToken, 15);
    return res.status(200).json({
      success: true,
      status: 'onboarding',
      message: 'Gmail verified (dev mock). Now confirm your name and create a password.',
      redirectTo: '/superadmin/complete-google',
    });
  }

  adminTokenService.setAdminCookies(res, {
    accessToken: outcome.accessToken,
    refreshToken: outcome.refreshToken,
    refreshMaxAgeMs: outcome.refreshMaxAgeMs,
  });
  return res.status(200).json({
    success: true,
    status: 'authenticated',
    message: `Signed in to Super Admin (${outcome.admin.email}).`,
    redirectTo: '/superadmin',
  });
});

const completeAdminGoogle = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[ADMIN_COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN];
  const result = await adminAuthService.completeAdminGoogleSignup(
    { rawToken, ...req.body },
    req
  );
  tokenService.clearFlowCookie(res, ADMIN_COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN);
  adminTokenService.setAdminCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    refreshMaxAgeMs: result.refreshMaxAgeMs,
  });

  return res.status(201).json({
    success: true,
    message: 'Super Admin account activated! Both Google and Email/Password now work.',
    redirectTo: '/superadmin',
    admin: result.admin.toSafeJSON(),
  });
});

module.exports = {
  startAdminGoogleAuth,
  finishAdminGoogleCallback,
  devMockAdminGoogle,
  completeAdminGoogle,
};
