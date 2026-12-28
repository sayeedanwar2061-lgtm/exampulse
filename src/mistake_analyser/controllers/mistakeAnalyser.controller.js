const asyncHandler = require('../../utils/asyncHandler');
const mistakeAnalyserService = require('../services/mistakeAnalyser.service');

const renderMistakeAnalyser = asyncHandler(async (req, res) => {
  const data = await mistakeAnalyserService.getMistakeAnalytics(req.user._id, req.query);
  return res.render('mistake_analyser/views/analyser', {
    title: 'Mistakes Analyser',
    activeNav: 'mistakes',
    analyticsData: data,
    flash: {},
  });
});

const getMistakesData = asyncHandler(async (req, res) => {
  const data = await mistakeAnalyserService.getMistakeAnalytics(req.user._id, req.query);
  return res.json({ success: true, data });
});

module.exports = {
  renderMistakeAnalyser,
  getMistakesData,
};
