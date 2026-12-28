const express = require('express');
const env = require('../../config/env');
const authController = require('../controllers/auth.controller');
const googleController = require('../controllers/google.controller');
const authPageController = require('../controllers/authPage.controller');
const { requireAuth, redirectIfAuth } = require('../middleware/auth.middleware');
const { verifyCsrf } = require('../../middleware/csrf.middleware');
const { authLimiter, otpLimiter } = require('../../middleware/rateLimit.middleware');
const validate = require('../../middleware/validate.middleware');
const schemas = require('../validators/auth.validators');

const router = express.Router();

// Guest-only auth HTML pages
router.get('/login', redirectIfAuth, authPageController.renderLogin);
router.get('/register/user', redirectIfAuth, authPageController.renderRegisterUser);
router.get('/register/user/complete-google', redirectIfAuth, authPageController.renderCompleteGoogle);
router.get('/register/organization', redirectIfAuth, authPageController.renderRegisterOrganization);
router.get(
  '/register/organization/complete-google',
  redirectIfAuth,
  authPageController.renderCompleteGoogleOrganization
);
router.get('/forgot-password', redirectIfAuth, authPageController.renderForgotPassword);

// Google OAuth 2.0 browser redirects
router.get('/auth/google', authLimiter, googleController.startGoogleAuth);
router.get('/auth/google/callback', authLimiter, googleController.handleGoogleCallback);

// =============================================================================
// JSON Authentication API (all state-changing requests are CSRF protected)
// =============================================================================
const api = express.Router();
api.use(verifyCsrf);

// Core auth
api.post('/auth/login', authLimiter, validate(schemas.loginSchema), authController.login);
api.post('/auth/refresh', authLimiter, authController.refresh);
api.post('/auth/logout', authController.logout);

// Development-only demo login endpoint (not even mounted in production!)
if (env.demo.enabled) {
  api.post('/auth/demo-login', authLimiter, validate(schemas.demoLoginSchema), authController.demoLogin);
}

// Development-only mock Google flow (not mounted in production or when real OAuth keys are set)
if (env.flags.devGoogleMock) {
  api.post('/auth/google/dev-mock', authLimiter, validate(schemas.devGoogleMockSchema), googleController.devMockGoogle);
}

// Individual User & Organization — Google Signup completion
api.post(
  '/auth/google/complete',
  authLimiter,
  validate(schemas.userCompleteSchema),
  googleController.completeGoogleSignup
);
api.post(
  '/auth/google/complete-organization',
  authLimiter,
  validate(schemas.orgGoogleCompleteSchema),
  googleController.completeGoogleOrganizationSignup
);

// Individual User — Email OTP Signup
api.post(
  '/auth/register/user/send-otp',
  otpLimiter,
  validate(schemas.userSendOtpSchema),
  authController.sendUserRegisterOtp
);
api.post(
  '/auth/register/user/verify-otp',
  authLimiter,
  validate(schemas.userVerifyOtpSchema),
  authController.verifyUserRegisterOtp
);
api.post(
  '/auth/register/user/complete',
  authLimiter,
  validate(schemas.userCompleteSchema),
  authController.completeUserRegister
);

// Organization — Email OTP Signup
api.post(
  '/auth/register/organization/send-otp',
  otpLimiter,
  validate(schemas.orgSendOtpSchema),
  authController.sendOrgRegisterOtp
);
api.post(
  '/auth/register/organization/verify-otp',
  authLimiter,
  validate(schemas.orgVerifyOtpSchema),
  authController.verifyOrgRegisterOtp
);
api.post(
  '/auth/register/organization/complete',
  authLimiter,
  validate(schemas.orgCompleteSchema),
  authController.completeOrgRegister
);

// Forgot Password (Individual User + Organization)
api.post(
  '/auth/forgot-password/send-otp',
  otpLimiter,
  validate(schemas.forgotSendOtpSchema),
  authController.sendForgotOtp
);
api.post(
  '/auth/forgot-password/verify-otp',
  authLimiter,
  validate(schemas.forgotVerifyOtpSchema),
  authController.verifyForgotOtp
);
api.post(
  '/auth/forgot-password/reset',
  authLimiter,
  validate(schemas.resetPasswordSchema),
  authController.resetForgotPassword
);

// Protected Account & Session Management
api.get('/account/me', requireAuth, authController.getMe);
api.post(
  '/account/change-password',
  requireAuth,
  authLimiter,
  validate(schemas.changePasswordSchema),
  authController.changePassword
);
api.delete('/account/sessions/:sessionId', requireAuth, authController.revokeSession);
api.post('/account/sessions/revoke-others', requireAuth, authController.revokeOtherSessions);

router.use('/api', api);

module.exports = router;
