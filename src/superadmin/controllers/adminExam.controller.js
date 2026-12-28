const examService = require('../../syllabus/services/exam.service');
const syllabusTreeService = require('../../syllabus/services/syllabusTree.service');
const asyncHandler = require('../../utils/asyncHandler');

// =============================================================================
// SUPER ADMIN HTML PAGES
// =============================================================================
const renderGlobalExams = asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'all');
  const search = String(req.query.search || '');
  const result = await examService.listGlobalExams({ status, search });
  return res.render('superadmin/views/exams', {
    title: 'Exams & Syllabus',
    activeAdminNav: 'exams',
    filters: { status, search },
    result,
    pendingExamReqCount: result.pendingRequestsCount,
    flash: {},
  });
});

const renderGlobalExamSyllabus = asyncHandler(async (req, res) => {
  const detail = await examService.getGlobalSyllabusForExam(req.params.examId);
  return res.render('superadmin/views/exam-syllabus', {
    title: `${detail.exam.name} · Syllabus Template`,
    activeAdminNav: 'exams',
    exam: detail.exam,
    syllabus: detail.treeData.syllabus,
    stats: detail.treeData.stats,
    initialTreeData: detail.treeData,
    importedOrgCount: detail.importedOrgCount,
    flash: {},
  });
});

const renderExamRequests = asyncHandler(async (req, res) => {
  const status = String(req.query.status || 'pending');
  const result = await examService.listExamRequests({ status });
  return res.render('superadmin/views/exam-requests', {
    title: 'Exam Requests',
    activeAdminNav: 'exam-requests',
    statusFilter: status,
    result,
    pendingExamReqCount: result.statusCounts.pending,
    flash: {},
  });
});

// =============================================================================
// SUPER ADMIN JSON API — GLOBAL EXAMS
// =============================================================================
const listExams = asyncHandler(async (req, res) => {
  const result = await examService.listGlobalExams({
    status: String(req.query.status || 'all'),
    search: String(req.query.search || ''),
  });
  return res.json({ success: true, data: result });
});

const createExam = asyncHandler(async (req, res) => {
  const created = await examService.createGlobalExam({
    data: req.body,
    admin: req.superAdmin,
    req,
  });
  return res.status(201).json({
    success: true,
    message: `Exam "${created.exam.name}" created with a default syllabus template.`,
    data: created,
  });
});

const getExam = asyncHandler(async (req, res) => {
  const detail = await examService.getGlobalSyllabusForExam(req.params.examId);
  return res.json({ success: true, data: detail });
});

const updateExam = asyncHandler(async (req, res) => {
  const exam = await examService.updateGlobalExam({
    examId: req.params.examId,
    data: req.body,
    admin: req.superAdmin,
    req,
  });
  return res.json({ success: true, message: 'Exam updated.', data: { exam } });
});

const getExamDeps = asyncHandler(async (req, res) => {
  const deps = await examService.getGlobalExamDependencies(req.params.examId);
  return res.json({ success: true, data: deps });
});

const changeExamStatus = asyncHandler(async (req, res) => {
  const result = await examService.changeGlobalExamStatus({
    examId: req.params.examId,
    status: req.body.status,
    admin: req.superAdmin,
    req,
  });
  return res.json({
    success: true,
    message: `Exam status set to ${req.body.status}.`,
    data: result,
  });
});

// =============================================================================
// SUPER ADMIN JSON API — GLOBAL SYLLABUS TREE
// =============================================================================
const getGlobalSyllabusTree = asyncHandler(async (req, res) => {
  const detail = await examService.getGlobalSyllabusForExam(req.params.examId);
  return res.json({
    success: true,
    data: { ...detail.treeData, importedOrgCount: detail.importedOrgCount },
  });
});

const updateGlobalSyllabusMeta = asyncHandler(async (req, res) => {
  const treeData = await examService.updateGlobalSyllabusMeta({
    examId: req.params.examId,
    data: req.body,
    admin: req.superAdmin,
    req,
  });
  return res.json({ success: true, message: 'Syllabus template updated.', data: treeData });
});

const addGlobalNode = asyncHandler(async (req, res) => {
  const { syllabus } = await examService.getGlobalSyllabusForExam(req.params.examId);
  const result = await syllabusTreeService.addNode(syllabus, req.body);
  return res.status(201).json({ success: true, message: 'Node added.', data: result });
});

const updateGlobalNode = asyncHandler(async (req, res) => {
  const { syllabus } = await examService.getGlobalSyllabusForExam(req.params.examId);
  const result = await syllabusTreeService.updateNode(syllabus, req.params.nodeId, req.body);
  return res.json({ success: true, message: 'Node updated.', data: result });
});

const moveGlobalNode = asyncHandler(async (req, res) => {
  const { syllabus } = await examService.getGlobalSyllabusForExam(req.params.examId);
  const result = await syllabusTreeService.moveNode(syllabus, req.params.nodeId, req.body);
  return res.json({ success: true, message: 'Node moved.', data: result });
});

const getGlobalNodeDeps = asyncHandler(async (req, res) => {
  const { syllabus } = await examService.getGlobalSyllabusForExam(req.params.examId);
  const deps = await syllabusTreeService.getNodeDependencies(syllabus, req.params.nodeId);
  return res.json({ success: true, data: deps });
});

const deleteGlobalNode = asyncHandler(async (req, res) => {
  const { syllabus } = await examService.getGlobalSyllabusForExam(req.params.examId);
  const deleteChildren =
    req.query.deleteChildren === 'true' || Boolean(req.body?.deleteChildren);
  const result = await syllabusTreeService.deleteNode(syllabus, req.params.nodeId, {
    deleteChildren,
  });
  return res.json({
    success: true,
    message: `Removed ${result.deletedCount} node${result.deletedCount === 1 ? '' : 's'}.`,
    data: result,
  });
});

// =============================================================================
// SUPER ADMIN JSON API — EXAM REQUESTS
// =============================================================================
const listRequests = asyncHandler(async (req, res) => {
  const result = await examService.listExamRequests({
    status: String(req.query.status || 'all'),
  });
  return res.json({ success: true, data: result });
});

const approveRequest = asyncHandler(async (req, res) => {
  const result = await examService.approveExamRequest({
    requestId: req.params.requestId,
    data: req.body,
    admin: req.superAdmin,
    req,
  });
  return res.json({
    success: true,
    message: result.globalExamId
      ? result.autoImportedSyllabusId
        ? 'Request approved, exam created, and starter copy imported for the organization.'
        : 'Request approved and exam is now live.'
      : 'Request marked as approved.',
    data: result,
  });
});

const rejectRequest = asyncHandler(async (req, res) => {
  const result = await examService.rejectExamRequest({
    requestId: req.params.requestId,
    reviewNote: req.body.reviewNote,
    admin: req.superAdmin,
    req,
  });
  return res.json({ success: true, message: 'Request rejected.', data: result });
});

module.exports = {
  renderGlobalExams,
  renderGlobalExamSyllabus,
  renderExamRequests,
  listExams,
  createExam,
  getExam,
  updateExam,
  getExamDeps,
  changeExamStatus,
  getGlobalSyllabusTree,
  updateGlobalSyllabusMeta,
  addGlobalNode,
  updateGlobalNode,
  moveGlobalNode,
  getGlobalNodeDeps,
  deleteGlobalNode,
  listRequests,
  approveRequest,
  rejectRequest,
};
