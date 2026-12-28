const env = require('../../config/env');
const { ACCOUNT_TYPES, COOKIE_NAMES } = require('../../config/constants');
const googleService = require('../services/google.service');
const authService = require('../services/auth.service');
const tokenService = require('../services/token.service');
const { safeEqual, sha256 } = require('../../utils/crypto');
const asyncHandler = require('../../utils/asyncHandler');

function getFallbackPage(intent, accountType) {
  if (accountType === ACCOUNT_TYPES.ORGANIZATION) {
    return intent === 'register' ? '/register/organization' : '/login?type=organization';
  }
  return intent === 'register' ? '/register/user' : '/login';
}

function appendError(url, message) {
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}error=${encodeURIComponent(message)}`;
}

const startGoogleAuth = (req, res) => {
  const intent = req.query.intent === 'register' ? 'register' : 'login';
  const accountType =
    req.query.type === ACCOUNT_TYPES.ORGANIZATION ? ACCOUNT_TYPES.ORGANIZATION : ACCOUNT_TYPES.USER;
  const fallbackPage = getFallbackPage(intent, accountType);

  if (!env.google.configured) {
    const message = env.flags.devGoogleMock
      ? 'Use the Google button directly to launch the development simulator.'
      : 'Google Sign-In is not configured yet. Please add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.';
    return res.redirect(appendError(fallbackPage, message));
  }

  const { url, stateNonce } = googleService.buildAuthorizationUrl(intent, accountType);
  tokenService.setFlowCookie(res, COOKIE_NAMES.OAUTH_STATE, stateNonce, 10);
  return res.redirect(url);
};

const handleGoogleCallback = asyncHandler(async (req, res) => {
  const { code, state, error: oauthError } = req.query;
  const savedNonce = req.cookies?.[COOKIE_NAMES.OAUTH_STATE];
  tokenService.clearFlowCookie(res, COOKIE_NAMES.OAUTH_STATE);

  const parsedState = googleService.parseState(state);
  const intent = parsedState?.intent || 'login';
  const accountType = parsedState?.accountType || ACCOUNT_TYPES.USER;
  const fallbackPage =
    accountType === 'superadmin'
      ? intent === 'register'
        ? '/superadmin/register'
        : '/superadmin/login'
      : getFallbackPage(intent, accountType);

  if (oauthError) {
    return res.redirect(appendError(fallbackPage, 'Google sign-in was cancelled. Please try again.'));
  }

  if (!code || !savedNonce || !parsedState || !safeEqual(savedNonce, parsedState.nonce)) {
    return res.redirect(
      appendError(fallbackPage, 'Google sign-in security verification failed. Please try again.')
    );
  }

  let profile;
  try {
    profile = await googleService.exchangeCodeForProfile(String(code));
  } catch (err) {
    console.error('[Google OAuth] Callback exchange error:', err.message);
    return res.redirect(
      appendError(fallbackPage, 'Could not verify your Google account. Please try again.')
    );
  }

  // Route Super Admin Google OAuth cleanly into isolated superadmin handler
  if (accountType === 'superadmin') {
    const adminGoogleController = require('../../superadmin/controllers/adminGoogle.controller');
    return adminGoogleController.finishAdminGoogleCallback(profile, fallbackPage, req, res);
  }

  const outcome = await authService.handleGoogleProfile(profile, req, accountType);

  if (outcome.status === 'error') {
    return res.redirect(appendError(fallbackPage, outcome.errorMessage));
  }

  if (outcome.status === 'onboarding') {
    tokenService.setFlowCookie(res, COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN, outcome.rawToken, 15);
    return res.redirect(
      outcome.accountType === ACCOUNT_TYPES.ORGANIZATION
        ? '/register/organization/complete-google'
        : '/register/user/complete-google'
    );
  }

  tokenService.setAuthCookies(res, {
    accessToken: outcome.accessToken,
    refreshToken: outcome.refreshToken,
    refreshMaxAgeMs: outcome.refreshMaxAgeMs,
  });
  return res.redirect('/dashboard?welcome=google');
});

const devMockGoogle = asyncHandler(async (req, res) => {
  if (!env.flags.devGoogleMock) {
    return res.status(404).json({
      success: false,
      message: 'Development Google mock is disabled in this environment.',
    });
  }

  const email = req.body.email.toLowerCase().trim();
  const fullName = req.body.fullName.trim();
  const accountType =
    req.body.accountType === ACCOUNT_TYPES.ORGANIZATION
      ? ACCOUNT_TYPES.ORGANIZATION
      : ACCOUNT_TYPES.USER;
  const profile = {
    googleId: `dev-google-${sha256(email).slice(0, 24)}`,
    email,
    fullName,
    avatarUrl: '',
    emailVerified: true,
  };

  const outcome = await authService.handleGoogleProfile(profile, req, accountType);

  if (outcome.status === 'error') {
    return res.status(403).json({
      success: false,
      message: outcome.errorMessage,
    });
  }

  if (outcome.status === 'onboarding') {
    tokenService.setFlowCookie(res, COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN, outcome.rawToken, 15);
    const isOrg = outcome.accountType === ACCOUNT_TYPES.ORGANIZATION;
    return res.status(200).json({
      success: true,
      status: 'onboarding',
      message: isOrg
        ? 'Google account verified (dev mock). Now add institution details and a password.'
        : 'Google account verified (dev mock). Now finish setting your password.',
      redirectTo: isOrg
        ? '/register/organization/complete-google'
        : '/register/user/complete-google',
    });
  }

  tokenService.setAuthCookies(res, {
    accessToken: outcome.accessToken,
    refreshToken: outcome.refreshToken,
    refreshMaxAgeMs: outcome.refreshMaxAgeMs,
  });
  return res.status(200).json({
    success: true,
    status: 'authenticated',
    message: `Signed in via Google (${outcome.account.email}).`,
    redirectTo: '/dashboard?welcome=google',
  });
});

const completeGoogleSignup = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN];
  const result = await authService.completeGoogleSignup({ rawToken, ...req.body }, req);
  tokenService.clearFlowCookie(res, COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN);
  tokenService.setAuthCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    refreshMaxAgeMs: result.refreshMaxAgeMs,
  });

  return res.status(201).json({
    success: true,
    message: 'Your account is ready! You can now sign in with Google or your email & password.',
    redirectTo: '/dashboard?welcome=google',
    user: result.account.toSafeJSON(),
  });
});

const completeGoogleOrganizationSignup = asyncHandler(async (req, res) => {
  const rawToken = req.cookies?.[COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN];
  const result = await authService.completeGoogleOrganizationSignup({ rawToken, ...req.body }, req);
  tokenService.clearFlowCookie(res, COOKIE_NAMES.GOOGLE_ONBOARD_TOKEN);
  tokenService.setAuthCookies(res, {
    accessToken: result.accessToken,
    refreshToken: result.refreshToken,
    refreshMaxAgeMs: result.refreshMaxAgeMs,
  });

  return res.status(201).json({
    success: true,
    message:
      'Organization workspace created! You can now sign in with Google or your official email & password.',
    redirectTo: '/dashboard?welcome=google',
    user: result.account.toSafeJSON(),
  });
});

module.exports = {
  startGoogleAuth,
  handleGoogleCallback,
  devMockGoogle,
  completeGoogleSignup,
  completeGoogleOrganizationSignup,
};
