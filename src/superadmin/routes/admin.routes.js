const express = require('express');
const env = require('../../config/env');
const adminPageController = require('../controllers/adminPage.controller');
const adminApiController = require('../controllers/adminApi.controller');
const adminExamController = require('../controllers/adminExam.controller');
const adminGoogleController = require('../controllers/adminGoogle.controller');
const {
  attachCurrentAdmin,
  requireAdminAuth,
  redirectIfAdminAuth,
  requireAdminOwner,
} = require('../middleware/adminAuth.middleware');
const { verifyCsrf } = require('../../middleware/csrf.middleware');
const { authLimiter, otpLimiter } = require('../../middleware/rateLimit.middleware');
const validate = require('../../middleware/validate.middleware');
const schemas = require('../validators/admin.validators');
const syllabusSchemas = require('../../syllabus/validators/syllabus.validators');

const router = express.Router();

// =============================================================================
// Super Admin HTML Pages (/superadmin/*)
// =============================================================================
const pages = express.Router();
pages.use(attachCurrentAdmin);

// Google OAuth start (callback reuses /auth/google/callback seamlessly!)
pages.get('/auth/google', authLimiter, adminGoogleController.startAdminGoogleAuth);

// Guest pages
pages.get('/login', redirectIfAdminAuth, adminPageController.renderAdminLogin);
pages.get('/register', redirectIfAdminAuth, adminPageController.renderAdminRegister);
pages.get('/complete-google', redirectIfAdminAuth, adminPageController.renderAdminCompleteGoogle);
pages.get('/forgot-password', redirectIfAdminAuth, adminPageController.renderAdminForgotPassword);

// Logout
pages.post('/logout', verifyCsrf, adminApiController.logout);

// Protected console pages
pages.get('/', requireAdminAuth, adminPageController.renderAdminDashboard);
pages.get('/organizations', requireAdminAuth, adminPageController.renderOrganizations);
pages.get('/organizations/:orgId', requireAdminAuth, adminPageController.renderOrganizationDetail);
pages.get('/admins', requireAdminAuth, adminPageController.renderTeamAdmins);
pages.get('/security', requireAdminAuth, adminPageController.renderAdminSecurity);
pages.get('/audit-logs', requireAdminAuth, adminPageController.renderAuditLogs);

// Global Exam & Syllabus Management
pages.get('/exams', requireAdminAuth, adminExamController.renderGlobalExams);
pages.get('/exams/:examId/syllabus', requireAdminAuth, adminExamController.renderGlobalExamSyllabus);
pages.get('/exam-requests', requireAdminAuth, adminExamController.renderExamRequests);

router.use('/superadmin', pages);

// =============================================================================
// Super Admin JSON API (/api/superadmin/*) — isolated cookies & CSRF
// =============================================================================
const api = express.Router();
api.use(attachCurrentAdmin);
api.use(verifyCsrf);

// Core auth
api.post('/auth/login', authLimiter, validate(schemas.adminLoginSchema), adminApiController.login);
api.post('/auth/logout', adminApiController.logout);

// Google OAuth completion & dev-only mock
if (env.flags.devGoogleMock) {
  api.post(
    '/auth/google/dev-mock',
    authLimiter,
    validate(schemas.adminDevGoogleMockSchema),
    adminGoogleController.devMockAdminGoogle
  );
}
api.post(
  '/auth/google/complete',
  authLimiter,
  validate(schemas.adminCompleteSignupSchema),
  adminGoogleController.completeAdminGoogle
);

// Allowlisted Email OTP Registration
api.post(
  '/auth/register/send-otp',
  otpLimiter,
  validate(schemas.adminSendOtpSchema),
  adminApiController.sendRegisterOtp
);
api.post(
  '/auth/register/verify-otp',
  authLimiter,
  validate(schemas.adminVerifyOtpSchema),
  adminApiController.verifyRegisterOtp
);
api.post(
  '/auth/register/complete',
  authLimiter,
  validate(schemas.adminCompleteSignupSchema),
  adminApiController.completeRegister
);

// Forgot Password after OTP verification
api.post(
  '/auth/forgot-password/send-otp',
  otpLimiter,
  validate(schemas.adminSendOtpSchema),
  adminApiController.sendForgotOtp
);
api.post(
  '/auth/forgot-password/verify-otp',
  authLimiter,
  validate(schemas.adminVerifyOtpSchema),
  adminApiController.verifyForgotOtp
);
api.post(
  '/auth/forgot-password/reset',
  authLimiter,
  validate(schemas.adminResetPasswordSchema),
  adminApiController.resetForgotPassword
);

// Authenticated Security: Change Password after OTP verification + sessions
api.post(
  '/security/change-password/send-otp',
  requireAdminAuth,
  otpLimiter,
  adminApiController.sendChangePasswordOtp
);
api.post(
  '/security/change-password/verify-otp',
  requireAdminAuth,
  authLimiter,
  validate(schemas.adminChangeVerifyOtpSchema),
  adminApiController.verifyChangePasswordOtp
);
api.post(
  '/security/change-password/complete',
  requireAdminAuth,
  authLimiter,
  validate(schemas.adminResetPasswordSchema),
  adminApiController.completeChangePassword
);
api.delete('/security/sessions/:sessionId', requireAdminAuth, adminApiController.revokeAdminSession);
api.post(
  '/security/sessions/revoke-others',
  requireAdminAuth,
  adminApiController.revokeOtherAdminSessions
);

// Multi-Admin Team Access (Owner-only mutations!)
api.get('/admins', requireAdminAuth, adminApiController.listAdmins);
api.post(
  '/admins',
  requireAdminAuth,
  requireAdminOwner,
  validate(schemas.inviteAdminSchema),
  adminApiController.inviteAdmin
);
api.patch(
  '/admins/:adminId/status',
  requireAdminAuth,
  requireAdminOwner,
  validate(schemas.toggleAdminStatusSchema),
  adminApiController.toggleAdminStatus
);
api.delete(
  '/admins/:adminId',
  requireAdminAuth,
  requireAdminOwner,
  adminApiController.removeAdmin
);

// Organizations
api.get('/organizations', requireAdminAuth, adminApiController.listOrgs);
api.get('/organizations/:orgId', requireAdminAuth, adminApiController.getOrg);
api.post(
  '/organizations/:orgId/approve',
  requireAdminAuth,
  validate(schemas.optionalNoteSchema),
  adminApiController.approveOrg
);
api.post(
  '/organizations/:orgId/reject',
  requireAdminAuth,
  validate(schemas.reasonSchema),
  adminApiController.rejectOrg
);
api.post(
  '/organizations/:orgId/suspend',
  requireAdminAuth,
  validate(schemas.reasonSchema),
  adminApiController.suspendOrg
);
api.post(
  '/organizations/:orgId/reactivate',
  requireAdminAuth,
  validate(schemas.optionalNoteSchema),
  adminApiController.reactivateOrg
);
api.post(
  '/organizations/:orgId/blue-tick',
  requireAdminAuth,
  validate(schemas.blueTickSchema),
  adminApiController.toggleBlueTick
);
api.patch(
  '/organizations/:orgId/notes',
  requireAdminAuth,
  validate(schemas.adminNotesSchema),
  adminApiController.saveNotes
);

// Global Exam & Default Syllabus Template API
api.get('/exams', requireAdminAuth, adminExamController.listExams);
api.post('/exams', requireAdminAuth, validate(syllabusSchemas.globalExamSchema), adminExamController.createExam);
api.get('/exams/:examId', requireAdminAuth, adminExamController.getExam);
api.patch('/exams/:examId', requireAdminAuth, validate(syllabusSchemas.updateGlobalExamSchema), adminExamController.updateExam);
api.get('/exams/:examId/dependencies', requireAdminAuth, adminExamController.getExamDeps);
api.patch('/exams/:examId/status', requireAdminAuth, validate(syllabusSchemas.examStatusSchema), adminExamController.changeExamStatus);

api.get('/exams/:examId/syllabus', requireAdminAuth, adminExamController.getGlobalSyllabusTree);
api.patch('/exams/:examId/syllabus', requireAdminAuth, validate(syllabusSchemas.updateSyllabusMetaSchema), adminExamController.updateGlobalSyllabusMeta);
api.post('/exams/:examId/syllabus/nodes', requireAdminAuth, validate(syllabusSchemas.createNodeSchema), adminExamController.addGlobalNode);
api.patch('/exams/:examId/syllabus/nodes/:nodeId', requireAdminAuth, validate(syllabusSchemas.updateNodeSchema), adminExamController.updateGlobalNode);
api.post('/exams/:examId/syllabus/nodes/:nodeId/move', requireAdminAuth, validate(syllabusSchemas.moveNodeSchema), adminExamController.moveGlobalNode);
api.get('/exams/:examId/syllabus/nodes/:nodeId/dependencies', requireAdminAuth, adminExamController.getGlobalNodeDeps);
api.delete('/exams/:examId/syllabus/nodes/:nodeId', requireAdminAuth, adminExamController.deleteGlobalNode);

// Exam Requests API
api.get('/exam-requests', requireAdminAuth, adminExamController.listRequests);
api.post('/exam-requests/:requestId/approve', requireAdminAuth, validate(syllabusSchemas.approveRequestSchema), adminExamController.approveRequest);
api.post('/exam-requests/:requestId/reject', requireAdminAuth, validate(syllabusSchemas.rejectRequestSchema), adminExamController.rejectRequest);

router.use('/api/superadmin', api);

module.exports = router;
