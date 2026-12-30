const express = require('express');
const { ACCOUNT_TYPES } = require('../../config/constants');
const { requireAuth, requireAccountType } = require('../../user_org_auth/middleware/auth.middleware');
const { verifyCsrf } = require('../../middleware/csrf.middleware');
const validate = require('../../middleware/validate.middleware');
const schemas = require('../validators/examAuthoring.validators');
const controller = require('../controllers/examAuthoring.controller');

const router = express.Router();

// =============================================================================
// Organization Exam Creation HTML Page (/org/exams)
// =============================================================================
const pages = express.Router();
pages.use(requireAuth, requireAccountType(ACCOUNT_TYPES.ORGANIZATION));
pages.get('/exams', controller.renderOrgExamsWorkspace);
pages.get('/exams/:id/responses', controller.renderExamResponses);

router.use('/org', pages);

// =============================================================================
// Organization Exam Creation JSON API (/api/org/exams/*)
// =============================================================================
const api = express.Router();
api.use(requireAuth, requireAccountType(ACCOUNT_TYPES.ORGANIZATION), verifyCsrf);

api.get('/pickable-questions', controller.listPickableQuestions);
api.get('/', controller.listExams);
api.post('/', validate(schemas.createExamSchema), controller.createExam);
api.get('/:id', controller.getExam);
api.get('/:id/responses', controller.listExamResponses);
api.get('/:id/responses/:attemptId', controller.getExamAttemptDetail);
api.patch('/:id', validate(schemas.updateExamSchema), controller.updateExam);
api.patch('/:id/status', validate(schemas.updateExamStatusSchema), controller.changeExamStatus);
api.post('/:id/duplicate', controller.duplicateExam);
api.delete('/:id', controller.deleteExam);

router.use('/api/org/exams', api);

module.exports = router;
