const express = require('express');
const { ACCOUNT_TYPES } = require('../../config/constants');
const { requireAuth, requireAccountType } = require('../../user_org_auth/middleware/auth.middleware');
const { verifyCsrf } = require('../../middleware/csrf.middleware');
const controller = require('../controllers/certificate.controller');

const router = express.Router();

// Authenticated certificate viewer (candidate or issuing org)
router.get('/certificates/:attemptId', requireAuth, controller.renderCertificate);
router.get('/api/certificates/:attemptId', requireAuth, controller.getCertificateJson);

// Public verification endpoint (no login required)
router.get('/verify/:code', controller.renderPublicVerify);

// Organization certificate issue / revoke APIs
const orgApi = express.Router();
orgApi.use(requireAuth, requireAccountType(ACCOUNT_TYPES.ORGANIZATION), verifyCsrf);
orgApi.post('/exams/:id/responses/:attemptId/certificate/issue', controller.orgIssueCertificate);
orgApi.post('/exams/:id/responses/:attemptId/certificate/revoke', controller.orgRevokeCertificate);
router.use('/api/org', orgApi);

module.exports = router;
