const fs = require('fs');
const path = require('path');
const asyncHandler = require('../../utils/asyncHandler');
const ApiError = require('../../utils/ApiError');
const QuestionImportJob = require('../models/QuestionImportJob');
const questionService = require('../services/question.service');
const questionImportService = require('../services/questionImport.service');
const questionAiService = require('../services/questionAi.service');
const { UPLOADS_ROOT } = require('../utils/upload');

const renderOrgQuestionsWorkspace = asyncHandler(async (req, res) => {
  const [stats, syllabi, questionSets, globalExams] = await Promise.all([
    questionService.getStatsForOrg(req.user._id),
    questionService.getOrgSyllabiWithNodes(req.user._id),
    questionService.listQuestionSets(req.user._id),
    questionService.listAvailableGlobalExams(),
  ]);

  return res.render('questions/views/workspace', {
    title: 'Question Bank Manager',
    activeNav: 'org-questions',
    initialStats: stats,
    syllabi,
    questionSets,
    globalExams,
    flash: {},
  });
});

const listQuestions = asyncHandler(async (req, res) => {
  const result = await questionService.listQuestionsForOrg(req.user._id, req.query);
  return res.json({ success: true, data: result });
});

const getStats = asyncHandler(async (req, res) => {
  const [stats, questionSets] = await Promise.all([
    questionService.getStatsForOrg(req.user._id),
    questionService.listQuestionSets(req.user._id),
  ]);
  return res.json({ success: true, data: { ...stats, questionSets } });
});

const getSyllabi = asyncHandler(async (req, res) => {
  const syllabi = await questionService.getOrgSyllabiWithNodes(req.user._id);
  return res.json({ success: true, data: { items: syllabi } });
});

const listOrganizations = asyncHandler(async (req, res) => {
  const items = await questionService.listShareableOrganizations(
    req.user._id,
    String(req.query.search || '')
  );
  return res.json({ success: true, data: { items } });
});

const getQuestion = asyncHandler(async (req, res) => {
  const item = await questionService.getQuestionByIdForOrg(req.user._id, req.params.id);
  return res.json({ success: true, data: item });
});

const createQuestion = asyncHandler(async (req, res) => {
  const item = await questionService.createQuestion(req.user._id, req.body);
  return res.status(201).json({
    success: true,
    message: 'Question created.',
    data: item,
  });
});

const updateQuestion = asyncHandler(async (req, res) => {
  const item = await questionService.updateQuestion(req.user._id, req.params.id, req.body);
  return res.json({
    success: true,
    message: 'Question updated.',
    data: item,
  });
});

const changeStatus = asyncHandler(async (req, res) => {
  const item = await questionService.changeQuestionStatus(
    req.user._id,
    req.params.id,
    req.body.status
  );
  return res.json({
    success: true,
    message: `Question marked as ${req.body.status}.`,
    data: item,
  });
});

const updateSharing = asyncHandler(async (req, res) => {
  const item = await questionService.updateSharingPermissions(
    req.user._id,
    req.params.id,
    req.body
  );
  return res.json({
    success: true,
    message: 'Sharing & release settings updated.',
    data: item,
  });
});

const cloneQuestion = asyncHandler(async (req, res) => {
  const item = await questionService.cloneQuestionToOrg(req.user._id, req.params.id, {
    syllabusId: req.body?.syllabus || null,
    syllabusNodes: Array.isArray(req.body?.syllabusNodes) ? req.body.syllabusNodes : [],
  });
  return res.status(201).json({
    success: true,
    message: 'Question cloned into your private bank as a draft.',
    data: item,
  });
});

const deleteQuestion = asyncHandler(async (req, res) => {
  const hard = String(req.query.hard || '').toLowerCase() === 'true';
  const result = await questionService.deleteQuestion(req.user._id, req.params.id, { hard });
  return res.json({
    success: true,
    message: result.permanent ? 'Question permanently deleted.' : 'Question archived.',
    data: result,
  });
});

const bulkAction = asyncHandler(async (req, res) => {
  const result = await questionService.bulkAction(req.user._id, req.body);
  return res.json({
    success: true,
    message: `Updated ${result.updatedCount} question${result.updatedCount === 1 ? '' : 's'}.`,
    data: result,
  });
});

const uploadMedia = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'No image file uploaded.');
  }
  const orgId = req._uploadOrgId || String(req.user._id);
  const month = req._uploadMonth;
  const location = `/api/org/questions/media/${encodeURIComponent(orgId)}/${encodeURIComponent(month)}/${encodeURIComponent(req.file.filename)}`;
  return res.status(201).json({
    success: true,
    location,
  });
});

const serveMedia = asyncHandler(async (req, res) => {
  const orgId = String(req.params.orgId || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const month = String(req.params.month || '').replace(/[^0-9-]/g, '');
  const filename = path.basename(String(req.params.filename || ''));

  const resolved = path.resolve(UPLOADS_ROOT, orgId, month, filename);
  if (!resolved.startsWith(UPLOADS_ROOT) || !fs.existsSync(resolved)) {
    throw new ApiError(404, 'Media file not found.');
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  return res.sendFile(resolved);
});

const previewImport = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Please upload a .csv or .json file.');
  }
  const result = await questionImportService.previewImport({
    orgId: req.user._id,
    buffer: req.file.buffer,
    filename: req.file.originalname,
    defaults: req.body || {},
  });
  return res.json({ success: true, data: result });
});

const commitImport = asyncHandler(async (req, res) => {
  if (!req.file) {
    throw new ApiError(400, 'Please upload a .csv or .json file.');
  }
  const result = await questionImportService.commitImport({
    orgId: req.user._id,
    buffer: req.file.buffer,
    filename: req.file.originalname,
    defaults: req.body || {},
  });
  return res.status(201).json({
    success: true,
    message: `Imported ${result.importedCount} question${result.importedCount === 1 ? '' : 's'}.`,
    data: result,
  });
});

const previewAiImport = asyncHandler(async (req, res) => {
  const result = await questionAiService.analyzeAiQuestions({
    orgId: req.user._id,
    rawResponse: req.body.rawResponse,
    syllabusId: req.body.syllabus || null,
    defaults: {
      defaultStatus: req.body.defaultStatus,
      defaultMarks: req.body.defaultMarks,
      defaultNegativeMarks: req.body.defaultNegativeMarks,
      pyq: req.body.pyq || null,
    },
  });
  return res.json({
    success: true,
    data: {
      summary: result.summary,
      rows: result.rows.map((r) => ({
        index: r.index,
        status: r.status,
        reason: r.reason,
        type: r.type,
        chapter: r.chapter,
        snippet: r.snippet,
        syllabusTags: r.syllabusTags,
        pyq: r.data?.pyq || null,
      })),
    },
  });
});

const commitAiImport = asyncHandler(async (req, res) => {
  const result = await questionAiService.commitAiQuestions({
    orgId: req.user._id,
    rawResponse: req.body.rawResponse,
    syllabusId: req.body.syllabus || null,
    defaults: {
      defaultStatus: req.body.defaultStatus,
      defaultMarks: req.body.defaultMarks,
      defaultNegativeMarks: req.body.defaultNegativeMarks,
      pyq: req.body.pyq || null,
    },
    questionSet: req.body.questionSet || '',
    sharingInput: req.body.sharing || { visibility: 'private' },
    selectedIndices: req.body.selectedIndices || null,
  });
  return res.status(201).json({
    success: true,
    message: `Safely imported ${result.importedCount} AI question${result.importedCount === 1 ? '' : 's'}.`,
    data: result,
  });
});

const listImports = asyncHandler(async (req, res) => {
  const jobs = await QuestionImportJob.find({ organization: req.user._id })
    .sort({ createdAt: -1 })
    .limit(25)
    .lean();
  return res.json({
    success: true,
    data: {
      items: jobs.map((j) => ({
        id: j._id.toString(),
        format: j.format,
        originalFilename: j.originalFilename,
        totalRows: j.totalRows,
        importedCount: j.importedCount,
        errorCount: j.errorCount,
        createdAt: j.createdAt,
      })),
    },
  });
});

const downloadCsvTemplate = (req, res) => {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="exampulse-questions-template.csv"');
  return res.send(questionImportService.generateCsvTemplate());
};

const downloadJsonTemplate = (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="exampulse-questions-template.json"');
  return res.send(questionImportService.generateJsonTemplate());
};

module.exports = {
  renderOrgQuestionsWorkspace,
  listQuestions,
  getStats,
  getSyllabi,
  listOrganizations,
  getQuestion,
  createQuestion,
  updateQuestion,
  changeStatus,
  updateSharing,
  cloneQuestion,
  deleteQuestion,
  bulkAction,
  uploadMedia,
  serveMedia,
  previewImport,
  commitImport,
  previewAiImport,
  commitAiImport,
  listImports,
  downloadCsvTemplate,
  downloadJsonTemplate,
};
