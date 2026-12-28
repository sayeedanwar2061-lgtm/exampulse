const env = require('../../config/env');
const sessionService = require('../../user_org_auth/services/session.service');
const asyncHandler = require('../../utils/asyncHandler');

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

  return res.render('portal/views/dashboard', {
    title: 'Portal Overview',
    activeNav: 'dashboard',
    sessionsCount: sessions.length,
    currentSession: sessions.find((s) => s.isCurrent) || null,
    flash,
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
  renderSecurity,
};
