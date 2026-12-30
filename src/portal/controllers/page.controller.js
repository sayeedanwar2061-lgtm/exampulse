const env = require('../../config/env');
const sessionService = require('../../user_org_auth/services/session.service');
const asyncHandler = require('../../utils/asyncHandler');
const Exam = require('../../exam_authoring/models/Exam');
const ExamAttempt = require('../../exam_runner/models/ExamAttempt');

const renderHome = (req, res) => {
  if (req.user && req.session) {
    return res.redirect('/dashboard');
  }
  return res.redirect('/login');
};

const renderDashboard = asyncHandler(async (req, res) => {
  const sessions = await sessionService.listActiveSessions(req.user._id, req.session._id);
  const flash = {};
  if (req.query.welcome === '1' || req.query.welcome === 'google') {
    flash.success = `Welcome to ${env.app.name}! Your account is verified and ready.`;
  }

  if (req.user.accountType === 'user') {
    const now = new Date();
    const [attempts, availableExams] = await Promise.all([
      ExamAttempt.find({ candidate: req.user._id })
        .sort({ updatedAt: -1 })
        .select('exam status score submittedAt startedAt responses.isCorrect responses.syllabusText')
        .populate('exam', 'title examType totalMarks timing')
        .lean(),
      Exam.find({
        status: 'published',
        'timing.endsAt': { $gt: now },
      })
        .sort({ 'timing.startsAt': 1 })
        .limit(5)
        .select('title examType totalMarks questionCount effectiveQuestionCount timing')
        .lean(),
    ]);

    const submitted = attempts.filter((a) => a.status === 'submitted' || a.status === 'auto_submitted');
    const inProgress = attempts.filter((a) => a.status === 'in_progress');
    const passedCount = submitted.filter((a) => a.score?.passed).length;
    const avgPct = submitted.length
      ? Number((submitted.reduce((s, a) => s + Number(a.score?.percentage || 0), 0) / submitted.length).toFixed(1))
      : 0;
    const passRate = submitted.length ? Number(((passedCount / submitted.length) * 100).toFixed(1)) : 0;

    // Aggregate weakest syllabus topics from recent mistakes
    const topicMap = new Map();
    for (const att of submitted.slice(0, 15)) {
      for (const r of att.responses || []) {
        if (r.isCorrect === false && r.syllabusText) {
          const key = String(r.syllabusText).trim();
          if (key) topicMap.set(key, (topicMap.get(key) || 0) + 1);
        }
      }
    }
    const weakTopics = Array.from(topicMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([topic, mistakes]) => ({ topic, mistakes }));

    return res.render('portal/views/student-dashboard', {
      title: 'Student Home',
      activeNav: 'dashboard',
      sessionsCount: sessions.length,
      stats: {
        examsTaken: submitted.length,
        inProgressCount: inProgress.length,
        avgPct,
        passRate,
        passedCount,
      },
      inProgressAttempts: inProgress.slice(0, 3),
      availableExams,
      recentResults: submitted.slice(0, 5),
      weakTopics,
      flash,
    });
  }

  return res.render('portal/views/dashboard', {
    title: 'Portal Overview',
    activeNav: 'dashboard',
    sessionsCount: sessions.length,
    currentSession: sessions.find((s) => s.isCurrent) || null,
    flash,
  });
});

const renderAccountOverview = asyncHandler(async (req, res) => {
  const sessions = await sessionService.listActiveSessions(req.user._id, req.session._id);
  return res.render('portal/views/dashboard', {
    title: 'Account Overview',
    activeNav: 'account-overview',
    sessionsCount: sessions.length,
    currentSession: sessions.find((s) => s.isCurrent) || null,
    flash: {},
  });
});

const renderSecurity = asyncHandler(async (req, res) => {
  const sessions = await sessionService.listActiveSessions(req.user._id, req.session._id);
  return res.render('portal/views/security', {
    title: 'Security & Sessions',
    activeNav: 'security',
    sessions,
    flash: {},
  });
});

module.exports = {
  renderHome,
  renderDashboard,
  renderAccountOverview,
  renderSecurity,
};
