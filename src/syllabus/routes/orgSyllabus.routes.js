const express = require('express');
const { ACCOUNT_TYPES } = require('../../config/constants');
const { requireAuth, requireAccountType } = require('../../user_org_auth/middleware/auth.middleware');
const { verifyCsrf } = require('../../middleware/csrf.middleware');
const validate = require('../../middleware/validate.middleware');
const schemas = require('../validators/syllabus.validators');
const controller = require('../controllers/orgSyllabus.controller');

const router = express.Router();

// =============================================================================
// Organization HTML Pages (/org/*)
// =============================================================================
const pages = express.Router();
pages.use(requireAuth, requireAccountType(ACCOUNT_TYPES.ORGANIZATION));

pages.get('/syllabi', controller.renderOrgSyllabi);
pages.get('/syllabi/:syllabusId', controller.renderOrgSyllabusEditor);
pages.get('/exam-requests', controller.renderOrgExamRequests);

router.use('/org', pages);

// =============================================================================
// Organization JSON API (/api/org/*)
// =============================================================================
const api = express.Router();
api.use(requireAuth, requireAccountType(ACCOUNT_TYPES.ORGANIZATION), verifyCsrf);

api.get('/workspace', controller.getWorkspaceData);
api.get('/global-exams', controller.listGlobalExams);
api.post(
  '/global-exams/:examId/import',
  validate(schemas.importTemplateSchema),
  controller.importGlobalTemplate
);

api.get('/syllabi', controller.listSyllabi);
api.post('/syllabi', validate(schemas.createOrgSyllabusSchema), controller.createSyllabus);
api.get('/syllabi/:syllabusId', controller.getSyllabusTree);
api.patch(
  '/syllabi/:syllabusId',
  validate(schemas.updateSyllabusMetaSchema),
  controller.updateSyllabusMeta
);
api.patch(
  '/syllabi/:syllabusId/status',
  validate(schemas.syllabusStatusSchema),
  controller.changeSyllabusStatus
);
api.delete('/syllabi/:syllabusId', controller.deleteSyllabus);

api.post('/syllabi/:syllabusId/nodes', validate(schemas.createNodeSchema), controller.addNode);
api.patch(
  '/syllabi/:syllabusId/nodes/:nodeId',
  validate(schemas.updateNodeSchema),
  controller.updateNode
);
api.post(
  '/syllabi/:syllabusId/nodes/:nodeId/move',
  validate(schemas.moveNodeSchema),
  controller.moveNode
);
api.get('/syllabi/:syllabusId/nodes/:nodeId/dependencies', controller.getNodeDeps);
api.delete('/syllabi/:syllabusId/nodes/:nodeId', controller.deleteNode);

api.get('/exam-requests', controller.listExamRequests);
api.post('/exam-requests', validate(schemas.examRequestSchema), controller.createExamRequest);

router.use('/api/org', api);

module.exports = router;
