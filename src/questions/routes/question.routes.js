const express = require('express');
const { ACCOUNT_TYPES } = require('../../config/constants');
const { requireAuth, requireAccountType } = require('../../user_org_auth/middleware/auth.middleware');
const { verifyCsrf } = require('../../middleware/csrf.middleware');
const validate = require('../../middleware/validate.middleware');
const schemas = require('../validators/question.validators');
const controller = require('../controllers/question.controller');
const { uploadQuestionImage, uploadImportFile } = require('../utils/upload');

const router = express.Router();

// =============================================================================
// Organization Question Bank HTML Page (/org/questions)
// =============================================================================
const pages = express.Router();
pages.use(requireAuth, requireAccountType(ACCOUNT_TYPES.ORGANIZATION));
pages.get('/questions', controller.renderOrgQuestionsWorkspace);

router.use('/org', pages);

// =============================================================================
// Organization Question Bank JSON API (/api/org/questions/*)
// =============================================================================
const api = express.Router();
api.use(requireAuth, requireAccountType(ACCOUNT_TYPES.ORGANIZATION), verifyCsrf);

api.get('/stats', controller.getStats);
api.get('/syllabi', controller.getSyllabi);
api.get('/templates/csv', controller.downloadCsvTemplate);
api.get('/templates/json', controller.downloadJsonTemplate);
api.get('/imports', controller.listImports);

api.get('/media/:orgId/:month/:filename', controller.serveMedia);
api.post('/media', uploadQuestionImage, controller.uploadMedia);

api.post('/import/preview', uploadImportFile, controller.previewImport);
api.post('/import/commit', uploadImportFile, validate(schemas.importCommitSchema), controller.commitImport);
api.post('/ai/preview', express.json({ limit: '1mb' }), validate(schemas.aiPreviewSchema), controller.previewAiImport);
api.post('/ai/commit', express.json({ limit: '1mb' }), validate(schemas.aiCommitSchema), controller.commitAiImport);
api.post('/bulk', validate(schemas.bulkActionSchema), controller.bulkAction);

api.get('/', controller.listQuestions);
api.post('/', validate(schemas.createQuestionSchema), controller.createQuestion);
api.get('/:id', controller.getQuestion);
api.patch('/:id', validate(schemas.updateQuestionSchema), controller.updateQuestion);
api.patch('/:id/status', validate(schemas.updateStatusSchema), controller.changeStatus);
api.patch('/:id/sharing', validate(schemas.updateSharingSchema), controller.updateSharing);
api.post('/:id/clone', controller.cloneQuestion);
api.delete('/:id', controller.deleteQuestion);

router.use('/api/org/questions', api);

module.exports = router;
