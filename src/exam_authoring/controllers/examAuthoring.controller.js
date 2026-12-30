const asyncHandler = require('../../utils/asyncHandler');
const examAuthoringService = require('../services/examAuthoring.service');
const questionService = require('../../questions/services/question.service');

const renderOrgExamsWorkspace = asyncHandler(async (req, res) => {
  const [stats, syllabi, questionSets] = await Promise.all([
    examAuthoringService.getStatsForOrg(req.user._id),
    questionService.getOrgSyllabiWithNodes(req.user._id),
    questionService.listQuestionSets(req.user._id),
  ]);

  return res.render('exam_authoring/views/workspace', {
    title: 'Exams & Test Creation',
    activeNav: 'org-exams',
    initialStats: stats,
    syllabi,
    questionSets,
    flash: {},
  });
});

const listExams = asyncHandler(async (req, res) => {
  const [list, stats] = await Promise.all([
    examAuthoringService.listExamsForOrg(req.user._id, req.query),
    examAuthoringService.getStatsForOrg(req.user._id),
  ]);
  return res.json({ success: true, data: { ...list, stats } });
});

const listPickableQuestions = asyncHandler(async (req, res) => {
  const result = await questionService.listQuestionsForOrg(req.user._id, {
    ...req.query,
    status: 'active',
    scope: req.query.scope || 'all',
  });
  return res.json({ success: true, data: result });
});

const getExam = asyncHandler(async (req, res) => {
  const item = await examAuthoringService.getExamByIdForOrg(req.user._id, req.params.id);
  return res.json({ success: true, data: item });
});

const createExam = asyncHandler(async (req, res) => {
  const item = await examAuthoringService.createExam(req.user._id, req.body);
  return res.status(201).json({
    success: true,
    message: `Exam "${item.title}" created.`,
    data: item,
  });
});

const updateExam = asyncHandler(async (req, res) => {
  const item = await examAuthoringService.updateExam(req.user._id, req.params.id, req.body);
  return res.json({
    success: true,
    message: `Exam "${item.title}" updated.`,
    data: item,
  });
});

const changeExamStatus = asyncHandler(async (req, res) => {
  const item = await examAuthoringService.changeExamStatus(
    req.user._id,
    req.params.id,
    req.body.status
  );
  return res.json({
    success: true,
    message: `Exam marked as ${req.body.status}.`,
    data: item,
  });
});

const duplicateExam = asyncHandler(async (req, res) => {
  const item = await examAuthoringService.duplicateExam(req.user._id, req.params.id);
  return res.status(201).json({
    success: true,
    message: `Created draft copy "${item.title}".`,
    data: item,
  });
});

const deleteExam = asyncHandler(async (req, res) => {
  const hard = String(req.query.hard || '').toLowerCase() === 'true';
  const result = await examAuthoringService.deleteExam(req.user._id, req.params.id, { hard });
  return res.json({
    success: true,
    message: result.permanent ? 'Exam deleted.' : 'Exam archived.',
    data: result,
  });
});

const renderExamResponses = asyncHandler(async (req, res) => {
  const data = await examAuthoringService.listExamResponsesForOrg(req.user._id, req.params.id, req.query);
  return res.render('exam_authoring/views/responses', {
    title: `Responses · ${data.exam.title}`,
    activeNav: 'org-exams',
    initialData: data,
    flash: {},
  });
});

const listExamResponses = asyncHandler(async (req, res) => {
  const data = await examAuthoringService.listExamResponsesForOrg(req.user._id, req.params.id, req.query);
  return res.json({ success: true, data });
});

const getExamAttemptDetail = asyncHandler(async (req, res) => {
  const data = await examAuthoringService.getExamAttemptDetailForOrg(
    req.user._id,
    req.params.id,
    req.params.attemptId
  );
  return res.json({ success: true, data });
});

module.exports = {
  renderOrgExamsWorkspace,
  renderExamResponses,
  listExams,
  listExamResponses,
  getExamAttemptDetail,
  listPickableQuestions,
  getExam,
  createExam,
  updateExam,
  changeExamStatus,
  duplicateExam,
  deleteExam,
};
