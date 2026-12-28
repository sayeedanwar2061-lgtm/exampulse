const express = require('express');
const { ACCOUNT_TYPES } = require('../../config/constants');
const { requireAuth, requireAccountType } = require('../../user_org_auth/middleware/auth.middleware');
const { verifyCsrf } = require('../../middleware/csrf.middleware');
const controller = require('../controllers/mistakeAnalyser.controller');

const router = express.Router();

const pages = express.Router();
pages.use(requireAuth, requireAccountType(ACCOUNT_TYPES.USER));
pages.get('/', controller.renderMistakeAnalyser);
router.use('/mistakes', pages);

const api = express.Router();
api.use(requireAuth, requireAccountType(ACCOUNT_TYPES.USER), verifyCsrf);
api.get('/', controller.getMistakesData);
router.use('/api/mistakes', api);

module.exports = router;
