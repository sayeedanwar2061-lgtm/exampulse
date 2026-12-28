const examService = require('../services/exam.service');
const syllabusTreeService = require('../services/syllabusTree.service');
const asyncHandler = require('../../utils/asyncHandler');

// =============================================================================
// ORGANIZATION HTML PAGES (/org/*) — Unified Exams & Syllabuses Workspace
// =============================================================================
const renderOrgSyllabi = asyncHandler(async (req, res) => {
  const selectedSyllabusId = req.query.syllabus ? String(req.query.syllabus) : null;
  const workspace = await examService.getUnifiedWorkspaceData(req.user._id, {
    selectedSyllabusId,
  });
  return res.render('syllabus/views/workspace', {
    title: 'Syllabi & Templates',
    activeNav: 'org-syllabi',
    workspace,
    openModal: req.query.modal ? String(req.query.modal) : '',
    flash: {},
  });
});

const renderOrgSyllabusEditor = (req, res) => {
  return res.redirect(`/org/syllabi?syllabus=${encodeURIComponent(req.params.syllabusId)}`);
};

const renderOrgExamRequests = (req, res) => {
  return res.redirect('/org/syllabi?modal=requests');
};

const getWorkspaceData = asyncHandler(async (req, res) => {
  const selectedSyllabusId = req.query.syllabus ? String(req.query.syllabus) : null;
  const workspace = await examService.getUnifiedWorkspaceData(req.user._id, {
    selectedSyllabusId,
  });
  return res.json({ success: true, data: workspace });
});

// =============================================================================
// ORGANIZATION JSON API (/api/org/*) — strict tenant isolation by req.user._id
// =============================================================================
const listGlobalExams = asyncHandler(async (req, res) => {
  const exams = await examService.listAvailableGlobalExamsForOrg(req.user._id, {
    search: String(req.query.search || ''),
  });
  return res.json({ success: true, data: { items: exams } });
});

const importGlobalTemplate = asyncHandler(async (req, res) => {
  const imported = await examService.importGlobalSyllabusForOrg({
    orgAccount: req.user,
    examId: req.params.examId,
    customTitle: req.body?.title,
  });
  return res.status(201).json({
    success: true,
    message: `Imported "${imported.title}" (${imported.copiedNodeCount} node${imported.copiedNodeCount === 1 ? '' : 's'}). Customize it freely without affecting the standard template.`,
    data: imported,
  });
});

const listSyllabi = asyncHandler(async (req, res) => {
  const result = await examService.listOrgSyllabi(req.user._id, {
    status: String(req.query.status || 'all'),
    search: String(req.query.search || ''),
  });
  return res.json({ success: true, data: result });
});

const createSyllabus = asyncHandler(async (req, res) => {
  const syl = await examService.createOrgSyllabus({
    orgAccount: req.user,
    data: req.body,
  });
  return res.status(201).json({
    success: true,
    message: `Syllabus "${syl.title}" created.`,
    data: { syllabusId: syl._id.toString(), title: syl.title },
  });
});

const getSyllabusTree = asyncHandler(async (req, res) => {
  const syl = await examService.getOrgSyllabusOrThrow(req.user._id, req.params.syllabusId);
  const treeData = await syllabusTreeService.getTreePayload(syl);
  return res.json({ success: true, data: treeData });
});

const updateSyllabusMeta = asyncHandler(async (req, res) => {
  const treeData = await examService.updateOrgSyllabusMeta({
    orgId: req.user._id,
    syllabusId: req.params.syllabusId,
    data: req.body,
  });
  return res.json({ success: true, message: 'Syllabus updated.', data: treeData });
});

const changeSyllabusStatus = asyncHandler(async (req, res) => {
  const updated = await examService.changeOrgSyllabusStatus({
    orgId: req.user._id,
    syllabusId: req.params.syllabusId,
    status: req.body.status,
  });
  return res.json({
    success: true,
    message: `Syllabus status updated to ${updated.status}.`,
    data: updated,
  });
});

const deleteSyllabus = asyncHandler(async (req, res) => {
  const force = req.query.force === 'true' || Boolean(req.body?.force);
  const result = await examService.deleteOrgSyllabus({
    orgId: req.user._id,
    syllabusId: req.params.syllabusId,
    force,
  });
  return res.json({ success: true, message: 'Syllabus deleted.', data: result });
});

const addNode = asyncHandler(async (req, res) => {
  const syl = await examService.getOrgSyllabusOrThrow(req.user._id, req.params.syllabusId);
  const result = await syllabusTreeService.addNode(syl, req.body);
  return res.status(201).json({ success: true, message: 'Node added.', data: result });
});

const updateNode = asyncHandler(async (req, res) => {
  const syl = await examService.getOrgSyllabusOrThrow(req.user._id, req.params.syllabusId);
  const result = await syllabusTreeService.updateNode(syl, req.params.nodeId, req.body);
  return res.json({ success: true, message: 'Node updated.', data: result });
});

const moveNode = asyncHandler(async (req, res) => {
  const syl = await examService.getOrgSyllabusOrThrow(req.user._id, req.params.syllabusId);
  const result = await syllabusTreeService.moveNode(syl, req.params.nodeId, req.body);
  return res.json({ success: true, message: 'Node moved.', data: result });
});

const getNodeDeps = asyncHandler(async (req, res) => {
  const syl = await examService.getOrgSyllabusOrThrow(req.user._id, req.params.syllabusId);
  const deps = await syllabusTreeService.getNodeDependencies(syl, req.params.nodeId);
  return res.json({ success: true, data: deps });
});

const deleteNode = asyncHandler(async (req, res) => {
  const syl = await examService.getOrgSyllabusOrThrow(req.user._id, req.params.syllabusId);
  const deleteChildren =
    req.query.deleteChildren === 'true' || Boolean(req.body?.deleteChildren);
  const result = await syllabusTreeService.deleteNode(syl, req.params.nodeId, { deleteChildren });
  return res.json({
    success: true,
    message: `Removed ${result.deletedCount} node${result.deletedCount === 1 ? '' : 's'}.`,
    data: result,
  });
});

const listExamRequests = asyncHandler(async (req, res) => {
  const items = await examService.listOrgExamRequests(req.user._id);
  return res.json({ success: true, data: { items } });
});

const createExamRequest = asyncHandler(async (req, res) => {
  const created = await examService.createOrgExamRequest({
    orgAccount: req.user,
    data: req.body,
  });
  return res.status(201).json({
    success: true,
    message: `Exam request for "${created.requestedName}" submitted for Super Admin review.`,
    data: { id: created._id.toString(), status: created.status },
  });
});

module.exports = {
  renderOrgSyllabi,
  renderOrgSyllabusEditor,
  renderOrgExamRequests,
  getWorkspaceData,
  listGlobalExams,
  importGlobalTemplate,
  listSyllabi,
  createSyllabus,
  getSyllabusTree,
  updateSyllabusMeta,
  changeSyllabusStatus,
  deleteSyllabus,
  addNode,
  updateNode,
  moveNode,
  getNodeDeps,
  deleteNode,
  listExamRequests,
  createExamRequest,
};
