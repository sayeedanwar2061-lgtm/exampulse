const express = require('express');
const mongoose = require('mongoose');
const pageRoutes = require('../portal/routes/page.routes');
const authRoutes = require('../user_org_auth/routes/auth.routes');
const superAdminRoutes = require('../superadmin/routes/admin.routes');
const orgSyllabusRoutes = require('../syllabus/routes/orgSyllabus.routes');
const questionRoutes = require('../questions/routes/question.routes');
const examAuthoringRoutes = require('../exam_authoring/routes/examAuthoring.routes');
const examRunnerRoutes = require('../exam_runner/routes/examRunner.routes');
const mistakeAnalyserRoutes = require('../mistake_analyser/routes/mistakeAnalyser.routes');
const certificateRoutes = require('../certificates/routes/certificate.routes');

const router = express.Router();

// Lightweight health check for uptime monitors / orchestrators
router.get('/health', (req, res) => {
  const dbReady = mongoose.connection.readyState === 1;
  res.status(dbReady ? 200 : 503).json({
    status: dbReady ? 'ok' : 'degraded',
    database: dbReady ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
  });
});

// Isolated Super Admin Portal (/superadmin & /api/superadmin)
router.use('/', superAdminRoutes);

// Organization Exam & Syllabus Management (/org & /api/org)
router.use('/', orgSyllabusRoutes);

// Organization Question Bank Manager (/org/questions & /api/org/questions)
router.use('/', questionRoutes);

// Organization Exam Creation (/org/exams & /api/org/exams)
router.use('/', examAuthoringRoutes);

// Individual User Exam Lobby & Full-Screen Runner (/exams & /api/exams)
router.use('/', examRunnerRoutes);

// Individual User Mistakes Analyser (/mistakes & /api/mistakes)
router.use('/', mistakeAnalyserRoutes);

// Verifiable Exam Certificates (/certificates & /verify)
router.use('/', certificateRoutes);

router.use('/', authRoutes);
router.use('/', pageRoutes);

module.exports = router;
