const asyncHandler = require('../../utils/asyncHandler');
const examRunnerService = require('../services/examRunner.service');

const renderExamLobby = asyncHandler(async (req, res) => {
  const data = await examRunnerService.listAvailableExamsForUser(req.user._id, req.query);
  return res.render('exam_runner/views/lobby', {
    title: 'Take Exams',
    activeNav: 'exams',
    lobbyData: data,
    flash: {},
  });
});

const renderExamResults = asyncHandler(async (req, res) => {
  const data = await examRunnerService.listUserResults(req.user._id, req.query);
  return res.render('exam_runner/views/results', {
    title: 'My Results',
    activeNav: 'results',
    resultsData: data,
    flash: {},
  });
});

const renderFullExamRunner = asyncHandler(async (req, res) => {
  const payload = await examRunnerService.getAttemptRunnerPayload(
    req.user._id,
    req.params.attemptId
  );
  if (payload.completed) {
    return res.redirect(payload.redirectTo);
  }
  return res.render('exam_runner/views/runner', {
    title: payload.exam.title,
    runnerPayload: payload,
  });
});

const renderAttemptResult = asyncHandler(async (req, res) => {
  const result = await examRunnerService.getAttemptResult(
    req.user._id,
    req.params.attemptId
  );
  return res.render('exam_runner/views/result', {
    title: `Result · ${result.exam.title}`,
    activeNav: 'results',
    result,
    flash: {},
  });
});

const listExams = asyncHandler(async (req, res) => {
  const data = await examRunnerService.listAvailableExamsForUser(req.user._id, req.query);
  return res.json({ success: true, data });
});

const listResults = asyncHandler(async (req, res) => {
  const data = await examRunnerService.listUserResults(req.user._id, req.query);
  return res.json({ success: true, data });
});

const previewExam = asyncHandler(async (req, res) => {
  const preview = await examRunnerService.getExamPreviewForUser(req.user._id, req.params.examId);
  return res.json({ success: true, data: preview });
});

const startAttempt = asyncHandler(async (req, res) => {
  const started = await examRunnerService.startOrResumeAttempt(req.user._id, req.params.examId, {
    accessCode: req.body?.accessCode || '',
  });
  return res.status(started.resumed ? 200 : 201).json({
    success: true,
    data: {
      attemptId: started.attemptId,
      redirectTo: `/exams/${encodeURIComponent(req.params.examId)}/attempt/${encodeURIComponent(started.attemptId)}`,
    },
  });
});

const getAttemptState = asyncHandler(async (req, res) => {
  const payload = await examRunnerService.getAttemptRunnerPayload(
    req.user._id,
    req.params.attemptId
  );
  return res.json({ success: true, data: payload });
});

const saveAnswer = asyncHandler(async (req, res) => {
  const result = await examRunnerService.saveAttemptAnswer(
    req.user._id,
    req.params.attemptId,
    req.body
  );
  return res.json({ success: true, data: result });
});

const recordViolation = asyncHandler(async (req, res) => {
  const result = await examRunnerService.recordViolation(
    req.user._id,
    req.params.attemptId,
    req.body.type
  );
  return res.json({ success: true, data: result });
});

const submitAttempt = asyncHandler(async (req, res) => {
  const result = await examRunnerService.submitAttempt(req.user._id, req.params.attemptId, {
    auto: Boolean(req.body?.auto),
    responses: Array.isArray(req.body?.responses) ? req.body.responses : undefined,
  });
  return res.json({ success: true, data: result });
});

module.exports = {
  renderExamLobby,
  renderExamResults,
  renderFullExamRunner,
  renderAttemptResult,
  listExams,
  listResults,
  previewExam,
  startAttempt,
  getAttemptState,
  saveAnswer,
  recordViolation,
  submitAttempt,
};
