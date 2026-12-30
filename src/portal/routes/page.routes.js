const express = require('express');
const pageController = require('../controllers/page.controller');
const authController = require('../../user_org_auth/controllers/auth.controller');
const { requireAuth } = require('../../user_org_auth/middleware/auth.middleware');
const { verifyCsrf } = require('../../middleware/csrf.middleware');

const router = express.Router();

// Root entry
router.get('/', pageController.renderHome);

// Protected portal pages
router.get('/dashboard', requireAuth, pageController.renderDashboard);
router.get('/account/overview', requireAuth, pageController.renderAccountOverview);
router.get('/account/security', requireAuth, pageController.renderSecurity);

// Form logout fallback (CSRF protected)
router.post('/logout', verifyCsrf, authController.logout);

module.exports = router;
