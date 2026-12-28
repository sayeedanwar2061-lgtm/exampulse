const express = require('express');
const { ACCOUNT_TYPES } = require('../../config/constants');
const { requireAuth, requireAccountType } = require('../../user_org_auth/middleware/auth.middleware');
const { verifyCsrf } = require('../../middleware/csrf.middleware');
const validate = require('../../middleware/validate.middleware');
const schemas = require('../validators/examRunner.validators');
const controller = require('../controllers/examRunner.controller');

const router = express.Router();

// =============================================================================
// Individual User Exam Pages (/exams/*)
// =============================================================================
const pages = express.Router();
pages.use(requireAuth, requireAccountType(ACCOUNT_TYPES.USER));

pages.get('/', controller.renderExamLobby);
pages.get('/results', controller.renderExamResults);
pages.get('/attempts/:attemptId/result', controller.renderAttemptResult);
pages.get('/:examId/attempt/:attemptId', controller.renderFullExamRunner);

router.use('/exams', pages);

// =============================================================================
// Individual User Exam JSON API (/api/exams/*)
// =============================================================================
const api = express.Router();
api.use(requireAuth, requireAccountType(ACCOUNT_TYPES.USER), verifyCsrf);

api.get('/', controller.listExams);
api.get('/results', controller.listResults);
api.get('/:examId/preview', controller.previewExam);
api.post('/:examId/start', validate(schemas.startAttemptSchema), controller.startAttempt);
api.get('/attempts/:attemptId', controller.getAttemptState);
api.patch('/attempts/:attemptId/answer', validate(schemas.saveAnswerSchema), controller.saveAnswer);
api.post('/attempts/:attemptId/violation', validate(schemas.recordViolationSchema), controller.recordViolation);
api.post('/attempts/:attemptId/submit', controller.submitAttempt);

router.use('/api/exams', api);

module.exports = router;
