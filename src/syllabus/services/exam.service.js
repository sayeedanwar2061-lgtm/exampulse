const mongoose = require('mongoose');
const GlobalExam = require('../models/GlobalExam');
const Syllabus = require('../models/Syllabus');
const SyllabusNode = require('../models/SyllabusNode');
const ExamRequest = require('../models/ExamRequest');
const AdminAuditLog = require('../../superadmin/models/AdminAuditLog');
const { AUDIT_ACTIONS } = require('../../superadmin/admin.constants');
const syllabusTreeService = require('./syllabusTree.service');
const ApiError = require('../../utils/ApiError');
const { getClientIp } = require('../../utils/device');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function slugify(name) {
  return (
    String(name || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'exam'
  );
}

async function generateUniqueExamSlug(name, excludeExamId = null) {
  const base = slugify(name);
  let candidate = base;
  let suffix = 2;
  while (true) {
    const query = { slug: candidate };
    if (excludeExamId) query._id = { $ne: excludeExamId };
    const exists = await GlobalExam.exists(query);
    if (!exists) return candidate;
    candidate = `${base}-${suffix}`;
    suffix += 1;
  }
}

async function writeExamAudit({ admin, req, action, targetName, targetEmail = 'exam-catalog', note = '', metadata = {} }) {
  if (!admin) return;
  try {
    await AdminAuditLog.create({
      admin: admin._id,
      adminName: admin.name,
      adminEmail: admin.email,
      action,
      targetOrg: metadata.orgId || null,
      targetOrgName: targetName,
      targetOrgEmail: targetEmail,
      note: String(note || '').slice(0, 500),
      metadata,
      ip: req ? getClientIp(req) : 'internal',
    });
  } catch (err) {
    console.warn('[Exam Audit] Log write warning:', err.message);
  }
}

async function ensureGlobalSyllabus(exam, adminId = null) {
  let syl = await Syllabus.findOne({ ownerType: 'global', globalExam: exam._id });
  if (!syl) {
    syl = await Syllabus.create({
      ownerType: 'global',
      organization: null,
      globalExam: exam._id,
      sourceSyllabus: null,
      title: `${exam.name} Default Syllabus`,
      description: `Reusable standard syllabus template for ${exam.name}.`,
      status: 'active',
      version: exam.syllabusVersion || 1,
      isCustomized: false,
      createdByType: 'superadmin',
      createdBy: adminId,
    });
  }
  return syl;
}

function assertValidObjectId(id, label = 'ID') {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, `Invalid ${label}.`);
  }
}

// =============================================================================
// SUPER ADMIN — GLOBAL EXAMS & TEMPLATES
// =============================================================================
async function listGlobalExams({ status = 'all', search = '' } = {}) {
  const filter = {};
  if (['active', 'inactive', 'archived'].includes(status)) {
    filter.status = status;
  }
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ name: rx }, { code: rx }, { category: rx }];
  }

  const [exams, allCounts, pendingRequestsCount] = await Promise.all([
    GlobalExam.find(filter).sort({ createdAt: -1 }).lean(),
    GlobalExam.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
    ExamRequest.countDocuments({ status: 'pending' }),
  ]);

  const examIds = exams.map((e) => e._id);
  const globalSyllabi = await Syllabus.find({
    ownerType: 'global',
    globalExam: { $in: examIds },
  })
    .select('_id globalExam version title')
    .lean();

  const sylByExam = new Map(globalSyllabi.map((s) => [s.globalExam.toString(), s]));
  const sylIds = globalSyllabi.map((s) => s._id);

  const [nodeAgg, importAgg] = await Promise.all([
    sylIds.length
      ? SyllabusNode.aggregate([
          { $match: { syllabus: { $in: sylIds } } },
          { $group: { _id: '$syllabus', count: { $sum: 1 } } },
        ])
      : [],
    sylIds.length
      ? Syllabus.aggregate([
          { $match: { ownerType: 'organization', sourceSyllabus: { $in: sylIds } } },
          { $group: { _id: '$sourceSyllabus', count: { $sum: 1 } } },
        ])
      : [],
  ]);

  const nodeCountMap = new Map(nodeAgg.map((r) => [r._id.toString(), r.count]));
  const importCountMap = new Map(importAgg.map((r) => [r._id.toString(), r.count]));

  const statusCounts = { all: 0, active: 0, inactive: 0, archived: 0 };
  for (const row of allCounts) {
    statusCounts[row._id] = row.count;
    statusCounts.all += row.count;
  }

  return {
    items: exams.map((e) => {
      const syl = sylByExam.get(e._id.toString());
      return {
        id: e._id.toString(),
        name: e.name,
        slug: e.slug,
        code: e.code || '',
        category: e.category || '',
        description: e.description || '',
        status: e.status,
        syllabusVersion: syl ? syl.version || 1 : e.syllabusVersion || 1,
        globalSyllabusId: syl ? syl._id.toString() : null,
        nodeCount: syl ? nodeCountMap.get(syl._id.toString()) || 0 : 0,
        importedOrgCount: syl ? importCountMap.get(syl._id.toString()) || 0 : 0,
        createdAt: e.createdAt,
        updatedAt: e.updatedAt,
      };
    }),
    statusCounts,
    pendingRequestsCount,
  };
}

async function getGlobalExamOrThrow(examId) {
  assertValidObjectId(examId, 'exam ID');
  const exam = await GlobalExam.findById(examId);
  if (!exam) throw new ApiError(404, 'Exam not found.');
  return exam;
}

async function createGlobalExam({ data, admin, req }) {
  const name = data.name.trim();
  const duplicate = await GlobalExam.exists({ name: new RegExp(`^${escapeRegex(name)}$`, 'i') });
  if (duplicate) {
    throw new ApiError(409, `An exam named "${name}" already exists.`, {
      code: 'EXAM_DUPLICATE',
      details: { fields: { name: 'An exam with this name already exists.' } },
    });
  }

  const slug = await generateUniqueExamSlug(name);
  const exam = await GlobalExam.create({
    name,
    slug,
    code: (data.code || '').trim().toUpperCase(),
    category: (data.category || '').trim(),
    description: (data.description || '').trim(),
    status: data.status || 'active',
    syllabusVersion: 1,
    createdBy: admin?._id || null,
    updatedBy: admin?._id || null,
  });

  const syllabus = await ensureGlobalSyllabus(exam, admin?._id || null);

  await writeExamAudit({
    admin,
    req,
    action: AUDIT_ACTIONS.GLOBAL_EXAM_CREATED,
    targetName: exam.name,
    note: `Created standard exam (${exam.status})`,
    metadata: { examId: exam._id.toString(), syllabusId: syllabus._id.toString() },
  });

  return { exam: exam.toSafeJSON(), syllabusId: syllabus._id.toString() };
}

async function updateGlobalExam({ examId, data, admin, req }) {
  const exam = await getGlobalExamOrThrow(examId);

  if (data.name !== undefined && data.name.trim().toLowerCase() !== exam.name.toLowerCase()) {
    const duplicate = await GlobalExam.exists({
      _id: { $ne: exam._id },
      name: new RegExp(`^${escapeRegex(data.name.trim())}$`, 'i'),
    });
    if (duplicate) {
      throw new ApiError(409, `Another exam named "${data.name.trim()}" already exists.`, {
        code: 'EXAM_DUPLICATE',
        details: { fields: { name: 'An exam with this name already exists.' } },
      });
    }
    exam.name = data.name.trim();
    exam.slug = await generateUniqueExamSlug(exam.name, exam._id);
  }
  if (data.code !== undefined) exam.code = data.code.trim().toUpperCase();
  if (data.category !== undefined) exam.category = data.category.trim();
  if (data.description !== undefined) exam.description = data.description.trim();
  if (data.status !== undefined) exam.status = data.status;
  exam.updatedBy = admin?._id || null;
  await exam.save();

  await writeExamAudit({
    admin,
    req,
    action: AUDIT_ACTIONS.GLOBAL_EXAM_UPDATED,
    targetName: exam.name,
    note: 'Updated exam metadata',
    metadata: { examId: exam._id.toString() },
  });

  return exam.toSafeJSON();
}

async function getGlobalExamDependencies(examId) {
  const exam = await getGlobalExamOrThrow(examId);
  const syl = await Syllabus.findOne({ ownerType: 'global', globalExam: exam._id }).lean();
  const [orgSyllabiCount, templateNodeCount] = await Promise.all([
    Syllabus.countDocuments({ ownerType: 'organization', globalExam: exam._id }),
    syl ? SyllabusNode.countDocuments({ syllabus: syl._id }) : Promise.resolve(0),
  ]);
  return {
    examId: exam._id.toString(),
    name: exam.name,
    status: exam.status,
    templateNodeCount,
    orgSyllabiCount,
    warnings:
      orgSyllabiCount > 0
        ? [
            `${orgSyllabiCount} organization syllabus${orgSyllabiCount === 1 ? '' : 'es'} are linked to this exam. Changing status will NOT delete or overwrite organization copies.`,
          ]
        : [],
  };
}

async function changeGlobalExamStatus({ examId, status, admin, req }) {
  const exam = await getGlobalExamOrThrow(examId);
  const prev = exam.status;
  exam.status = status;
  exam.updatedBy = admin?._id || null;
  await exam.save();

  const deps = await getGlobalExamDependencies(examId);
  await writeExamAudit({
    admin,
    req,
    action: AUDIT_ACTIONS.GLOBAL_EXAM_STATUS_CHANGED,
    targetName: exam.name,
    note: `Status changed: ${prev} -> ${status}`,
    metadata: { examId: exam._id.toString(), previousStatus: prev, newStatus: status },
  });

  return { exam: exam.toSafeJSON(), dependencies: deps };
}

async function getGlobalSyllabusForExam(examId) {
  const exam = await getGlobalExamOrThrow(examId);
  const syllabus = await ensureGlobalSyllabus(exam);
  const [treeData, importedOrgCount] = await Promise.all([
    syllabusTreeService.getTreePayload(syllabus),
    Syllabus.countDocuments({ ownerType: 'organization', sourceSyllabus: syllabus._id }),
  ]);
  return {
    exam: exam.toSafeJSON(),
    syllabus,
    importedOrgCount,
    treeData,
  };
}

async function updateGlobalSyllabusMeta({ examId, data, admin, req }) {
  const exam = await getGlobalExamOrThrow(examId);
  const syllabus = await ensureGlobalSyllabus(exam, admin?._id || null);

  if (data.title !== undefined) syllabus.title = data.title.trim();
  if (data.description !== undefined) syllabus.description = data.description.trim();
  if (data.bumpVersion) {
    syllabus.version = (syllabus.version || 1) + 1;
    exam.syllabusVersion = syllabus.version;
    await exam.save();
  }
  await syllabus.save();

  await writeExamAudit({
    admin,
    req,
    action: AUDIT_ACTIONS.GLOBAL_SYLLABUS_UPDATED,
    targetName: exam.name,
    note: `Updated syllabus template (v${syllabus.version})`,
    metadata: { examId: exam._id.toString(), syllabusId: syllabus._id.toString(), version: syllabus.version },
  });

  return syllabusTreeService.getTreePayload(syllabus);
}

// =============================================================================
// EXAM REQUESTS (Organization -> Super Admin)
// =============================================================================
async function listExamRequests({ status = 'all' } = {}) {
  const filter = {};
  if (['pending', 'approved', 'rejected'].includes(status)) {
    filter.status = status;
  }

  const [items, counts] = await Promise.all([
    ExamRequest.find(filter)
      .populate('organization', 'email organization.name organization.type organization.isBlueTickVerified')
      .populate('createdGlobalExam', 'name code status')
      .populate('reviewedBy', 'name email')
      .sort({ createdAt: -1 })
      .lean(),
    ExamRequest.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]),
  ]);

  const statusCounts = { all: 0, pending: 0, approved: 0, rejected: 0 };
  for (const row of counts) {
    statusCounts[row._id] = row.count;
    statusCounts.all += row.count;
  }

  return {
    items: items.map((r) => ({
      id: r._id.toString(),
      requestedName: r.requestedName,
      code: r.code || '',
      category: r.category || '',
      description: r.description || '',
      rationale: r.rationale || '',
      autoImportTemplate: r.autoImportTemplate !== false,
      status: r.status,
      reviewNote: r.reviewNote || '',
      createdAt: r.createdAt,
      reviewedAt: r.reviewedAt,
      reviewedByName: r.reviewedBy?.name || null,
      organization: r.organization
        ? {
            id: r.organization._id.toString(),
            name: r.organization.organization?.name || r.organization.email,
            type: r.organization.organization?.type || 'Institution',
            email: r.organization.email,
            isBlueTickVerified: Boolean(r.organization.organization?.isBlueTickVerified),
          }
        : null,
      createdGlobalExam: r.createdGlobalExam
        ? {
            id: r.createdGlobalExam._id.toString(),
            name: r.createdGlobalExam.name,
            status: r.createdGlobalExam.status,
          }
        : null,
    })),
    statusCounts,
  };
}

async function approveExamRequest({ requestId, data, admin, req }) {
  assertValidObjectId(requestId, 'request ID');
  const reqDoc = await ExamRequest.findById(requestId).populate('organization', 'email organization.name');
  if (!reqDoc) throw new ApiError(404, 'Exam request not found.');
  if (reqDoc.status !== 'pending') {
    throw new ApiError(400, `This request has already been ${reqDoc.status}.`);
  }

  let createdExam = null;
  if (data.createGlobalExam !== false) {
    const examName = (data.name || reqDoc.requestedName).trim();
    const existing = await GlobalExam.findOne({ name: new RegExp(`^${escapeRegex(examName)}$`, 'i') });
    if (existing) {
      createdExam = existing;
    } else {
      const slug = await generateUniqueExamSlug(examName);
      createdExam = await GlobalExam.create({
        name: examName,
        slug,
        code: (data.code || reqDoc.code || '').trim().toUpperCase(),
        category: (data.category || reqDoc.category || '').trim(),
        description: (data.description || reqDoc.description || '').trim(),
        status: 'active',
        syllabusVersion: 1,
        createdBy: admin?._id || null,
        updatedBy: admin?._id || null,
      });
      await ensureGlobalSyllabus(createdExam, admin?._id || null);
    }
  }

  let autoImportedSyllabusId = null;
  if (createdExam && reqDoc.autoImportTemplate && reqDoc.organization && createdExam.status === 'active') {
    const templateSyl = await ensureGlobalSyllabus(createdExam, admin?._id || null);
    const orgCopyTitle = `${createdExam.name} — ${reqDoc.organization.organization?.name || 'Custom'} Syllabus`.slice(0, 140);
    const orgSyl = await Syllabus.create({
      ownerType: 'organization',
      organization: reqDoc.organization._id,
      globalExam: createdExam._id,
      sourceSyllabus: templateSyl._id,
      importedFromVersion: templateSyl.version || 1,
      title: orgCopyTitle,
      description: templateSyl.description || `Imported from ${createdExam.name} standard syllabus template v${templateSyl.version || 1}.`,
      status: 'draft',
      version: 1,
      isCustomized: false,
      createdByType: 'organization',
      createdBy: reqDoc.organization._id,
    });
    await syllabusTreeService.cloneSyllabusNodes({
      sourceSyllabus: templateSyl,
      targetSyllabus: orgSyl,
    });
    autoImportedSyllabusId = orgSyl._id.toString();
  }

  reqDoc.status = 'approved';
  reqDoc.reviewNote = (data.reviewNote || '').trim();
  reqDoc.reviewedBy = admin?._id || null;
  reqDoc.reviewedAt = new Date();
  reqDoc.createdGlobalExam = createdExam ? createdExam._id : null;
  await reqDoc.save();

  await writeExamAudit({
    admin,
    req,
    action: AUDIT_ACTIONS.EXAM_REQUEST_APPROVED,
    targetName: reqDoc.organization?.organization?.name || reqDoc.requestedName,
    targetEmail: reqDoc.organization?.email || 'exam-catalog',
    note: reqDoc.reviewNote || `Approved request for "${reqDoc.requestedName}"`,
    metadata: {
      orgId: reqDoc.organization?._id || null,
      requestId: reqDoc._id.toString(),
      globalExamId: createdExam ? createdExam._id.toString() : null,
      autoImportedSyllabusId,
    },
  });

  return {
    requestId: reqDoc._id.toString(),
    status: reqDoc.status,
    globalExamId: createdExam ? createdExam._id.toString() : null,
    autoImportedSyllabusId,
  };
}

async function rejectExamRequest({ requestId, reviewNote, admin, req }) {
  assertValidObjectId(requestId, 'request ID');
  const reqDoc = await ExamRequest.findById(requestId).populate('organization', 'email organization.name');
  if (!reqDoc) throw new ApiError(404, 'Exam request not found.');
  if (reqDoc.status !== 'pending') {
    throw new ApiError(400, `This request has already been ${reqDoc.status}.`);
  }

  reqDoc.status = 'rejected';
  reqDoc.reviewNote = reviewNote.trim();
  reqDoc.reviewedBy = admin?._id || null;
  reqDoc.reviewedAt = new Date();
  await reqDoc.save();

  await writeExamAudit({
    admin,
    req,
    action: AUDIT_ACTIONS.EXAM_REQUEST_REJECTED,
    targetName: reqDoc.organization?.organization?.name || reqDoc.requestedName,
    targetEmail: reqDoc.organization?.email || 'exam-catalog',
    note: reqDoc.reviewNote,
    metadata: { orgId: reqDoc.organization?._id || null, requestId: reqDoc._id.toString() },
  });

  return { requestId: reqDoc._id.toString(), status: reqDoc.status };
}

// =============================================================================
// ORGANIZATION — GLOBAL EXAM CATALOG, SYLLABI & REQUESTS
// =============================================================================
async function listAvailableGlobalExamsForOrg(orgId, { search = '' } = {}) {
  const filter = { status: 'active' };
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ name: rx }, { code: rx }, { category: rx }];
  }

  const [exams, orgSyllabi] = await Promise.all([
    GlobalExam.find(filter).sort({ name: 1 }).lean(),
    Syllabus.find({ ownerType: 'organization', organization: orgId })
      .select('_id title globalExam sourceSyllabus importedFromVersion isCustomized status')
      .lean(),
  ]);

  const examIds = exams.map((e) => e._id);
  const globalSyllabi = await Syllabus.find({
    ownerType: 'global',
    globalExam: { $in: examIds },
  })
    .select('_id globalExam version title')
    .lean();

  const sylByExam = new Map(globalSyllabi.map((s) => [s.globalExam.toString(), s]));
  const nodeCounts = globalSyllabi.length
    ? await SyllabusNode.aggregate([
        { $match: { syllabus: { $in: globalSyllabi.map((s) => s._id) } } },
        { $group: { _id: '$syllabus', count: { $sum: 1 } } },
      ])
    : [];
  const countMap = new Map(nodeCounts.map((r) => [r._id.toString(), r.count]));

  return exams.map((e) => {
    const gSyl = sylByExam.get(e._id.toString());
    const orgCopies = orgSyllabi.filter(
      (s) =>
        (s.globalExam && s.globalExam.toString() === e._id.toString()) ||
        (gSyl && s.sourceSyllabus && s.sourceSyllabus.toString() === gSyl._id.toString())
    );
    const latestVersion = gSyl ? gSyl.version || 1 : e.syllabusVersion || 1;
    return {
      id: e._id.toString(),
      name: e.name,
      code: e.code || '',
      category: e.category || '',
      description: e.description || '',
      globalSyllabusId: gSyl ? gSyl._id.toString() : null,
      globalSyllabusTitle: gSyl ? gSyl.title : `${e.name} Default Syllabus`,
      latestVersion,
      nodeCount: gSyl ? countMap.get(gSyl._id.toString()) || 0 : 0,
      orgCopies: orgCopies.map((c) => ({
        id: c._id.toString(),
        title: c.title,
        status: c.status,
        isCustomized: Boolean(c.isCustomized),
        importedFromVersion: c.importedFromVersion || null,
        hasUpdate: Boolean(c.sourceSyllabus && latestVersion > (c.importedFromVersion || 1)),
      })),
    };
  });
}

async function importGlobalSyllabusForOrg({ orgAccount, examId, customTitle }) {
  const exam = await getGlobalExamOrThrow(examId);
  if (exam.status !== 'active') {
    throw new ApiError(400, 'This exam is currently inactive or archived and cannot be imported.');
  }

  const globalSyl = await ensureGlobalSyllabus(exam);
  const title = (customTitle && customTitle.trim()) || `${exam.name} — ${orgAccount.organization?.name || 'Custom'} Syllabus`;

  const orgSyl = await Syllabus.create({
    ownerType: 'organization',
    organization: orgAccount._id,
    globalExam: exam._id,
    sourceSyllabus: globalSyl._id,
    importedFromVersion: globalSyl.version || 1,
    title: title.slice(0, 140),
    description: globalSyl.description || `Imported from ${exam.name} standard syllabus template v${globalSyl.version || 1}.`,
    status: 'draft',
    version: 1,
    isCustomized: false,
    createdByType: 'organization',
    createdBy: orgAccount._id,
  });

  const copiedCount = await syllabusTreeService.cloneSyllabusNodes({
    sourceSyllabus: globalSyl,
    targetSyllabus: orgSyl,
  });

  return {
    syllabusId: orgSyl._id.toString(),
    title: orgSyl.title,
    copiedNodeCount: copiedCount,
    importedFromVersion: globalSyl.version || 1,
  };
}

async function getOrgSyllabusOrThrow(orgId, syllabusId) {
  assertValidObjectId(syllabusId, 'syllabus ID');
  const syl = await Syllabus.findOne({
    _id: syllabusId,
    ownerType: 'organization',
    organization: orgId,
  });
  if (!syl) {
    throw new ApiError(404, 'Syllabus not found in your organization workspace.', {
      code: 'SYLLABUS_NOT_FOUND',
    });
  }
  return syl;
}

async function listOrgSyllabi(orgId, { status = 'all', search = '' } = {}) {
  const filter = { ownerType: 'organization', organization: orgId };
  if (['draft', 'active', 'archived'].includes(status)) {
    filter.status = status;
  }
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$or = [{ title: rx }, { description: rx }];
  }

  const [syllabi, counts] = await Promise.all([
    Syllabus.find(filter)
      .populate('globalExam', 'name code status syllabusVersion')
      .populate('sourceSyllabus', 'title version')
      .sort({ updatedAt: -1 })
      .lean(),
    Syllabus.aggregate([
      { $match: { ownerType: 'organization', organization: new mongoose.Types.ObjectId(orgId) } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
  ]);

  const sylIds = syllabi.map((s) => s._id);
  const nodeAgg = sylIds.length
    ? await SyllabusNode.aggregate([
        { $match: { syllabus: { $in: sylIds } } },
        {
          $group: {
            _id: '$syllabus',
            nodeCount: { $sum: 1 },
            rootCount: { $sum: { $cond: [{ $eq: ['$parent', null] }, 1, 0] } },
            maxDepth: { $max: '$depth' },
          },
        },
      ])
    : [];
  const aggMap = new Map(nodeAgg.map((r) => [r._id.toString(), r]));

  const statusCounts = { all: 0, draft: 0, active: 0, archived: 0 };
  for (const r of counts) {
    statusCounts[r._id] = r.count;
    statusCounts.all += r.count;
  }

  return {
    items: syllabi.map((s) => {
      const agg = aggMap.get(s._id.toString());
      const srcVer = s.sourceSyllabus?.version || null;
      return {
        id: s._id.toString(),
        title: s.title,
        description: s.description || '',
        status: s.status,
        version: s.version || 1,
        isCustomized: Boolean(s.isCustomized),
        sourceType: s.sourceSyllabus ? 'template' : 'scratch',
        importedFromVersion: s.importedFromVersion || null,
        latestTemplateVersion: srcVer,
        hasTemplateUpdate: Boolean(srcVer && srcVer > (s.importedFromVersion || 1)),
        globalExam: s.globalExam
          ? {
              id: s.globalExam._id.toString(),
              name: s.globalExam.name,
              code: s.globalExam.code || '',
              status: s.globalExam.status,
            }
          : null,
        nodeCount: agg ? agg.nodeCount : 0,
        rootCount: agg ? agg.rootCount || 0 : 0,
        maxDepth: agg ? (agg.maxDepth || 0) + 1 : 0,
        updatedAt: s.updatedAt,
      };
    }),
    statusCounts,
  };
}

async function createOrgSyllabus({ orgAccount, data }) {
  if (!data.globalExamId) {
    throw new ApiError(
      400,
      'Please select an existing exam first, or request a new exam for approval.',
      {
        code: 'EXAM_REQUIRED',
        details: { fields: { globalExamId: 'Please select an existing exam first.' } },
      }
    );
  }

  const globalExamDoc = await GlobalExam.findById(data.globalExamId).select('_id name status');
  if (!globalExamDoc) {
    throw new ApiError(400, 'Selected exam was not found.', {
      code: 'EXAM_NOT_FOUND',
      details: { fields: { globalExamId: 'Selected exam was not found.' } },
    });
  }
  if (globalExamDoc.status !== 'active') {
    throw new ApiError(
      400,
      `"${globalExamDoc.name}" is currently ${globalExamDoc.status} and cannot be used for new syllabuses.`,
      {
        code: 'EXAM_NOT_ACTIVE',
        details: { fields: { globalExamId: 'Choose an active approved exam.' } },
      }
    );
  }

  const syl = await Syllabus.create({
    ownerType: 'organization',
    organization: orgAccount._id,
    globalExam: globalExamDoc._id,
    sourceSyllabus: null,
    importedFromVersion: null,
    title: data.title.trim(),
    description: (data.description || '').trim(),
    status: data.status || 'draft',
    version: 1,
    isCustomized: false,
    createdByType: 'organization',
    createdBy: orgAccount._id,
  });

  return syl;
}

async function updateOrgSyllabusMeta({ orgId, syllabusId, data }) {
  const syl = await getOrgSyllabusOrThrow(orgId, syllabusId);
  if (data.title !== undefined) syl.title = data.title.trim();
  if (data.description !== undefined) syl.description = data.description.trim();
  syl.isCustomized = true;
  if (data.bumpVersion) syl.version = (syl.version || 1) + 1;
  await syl.save();
  return syllabusTreeService.getTreePayload(syl);
}

async function changeOrgSyllabusStatus({ orgId, syllabusId, status }) {
  const syl = await getOrgSyllabusOrThrow(orgId, syllabusId);
  syl.status = status;
  await syl.save();
  return { id: syl._id.toString(), status: syl.status };
}

async function deleteOrgSyllabus({ orgId, syllabusId, force = false }) {
  const syl = await getOrgSyllabusOrThrow(orgId, syllabusId);
  const nodeCount = await SyllabusNode.countDocuments({ syllabus: syl._id });
  if (nodeCount > 0 && !force) {
    throw new ApiError(
      409,
      `This syllabus contains ${nodeCount} node(s). Confirm deletion to permanently remove it.`,
      { code: 'SYLLABUS_NOT_EMPTY', details: { nodeCount, title: syl.title } }
    );
  }
  await SyllabusNode.deleteMany({ syllabus: syl._id });
  await Syllabus.deleteOne({ _id: syl._id });
  return { deleted: true, deletedNodes: nodeCount };
}

async function listOrgExamRequests(orgId) {
  const items = await ExamRequest.find({ organization: orgId })
    .populate('createdGlobalExam', 'name code status')
    .sort({ createdAt: -1 })
    .lean();

  return items.map((r) => ({
    id: r._id.toString(),
    requestedName: r.requestedName,
    code: r.code || '',
    category: r.category || '',
    description: r.description || '',
    rationale: r.rationale || '',
    autoImportTemplate: r.autoImportTemplate !== false,
    status: r.status,
    reviewNote: r.reviewNote || '',
    reviewedAt: r.reviewedAt,
    createdAt: r.createdAt,
    createdGlobalExam: r.createdGlobalExam
      ? { id: r.createdGlobalExam._id.toString(), name: r.createdGlobalExam.name, status: r.createdGlobalExam.status }
      : null,
  }));
}

async function createOrgExamRequest({ orgAccount, data }) {
  const name = data.requestedName.trim();

  const existingExam = await GlobalExam.findOne({
    name: new RegExp(`^${escapeRegex(name)}$`, 'i'),
  }).select('_id name status');
  if (existingExam) {
    throw new ApiError(
      409,
      `"${existingExam.name}" already exists in the Exam catalog (${existingExam.status}).`,
      { code: 'EXAM_EXISTS' }
    );
  }

  const pendingDup = await ExamRequest.exists({
    organization: orgAccount._id,
    status: 'pending',
    requestedName: new RegExp(`^${escapeRegex(name)}$`, 'i'),
  });
  if (pendingDup) {
    throw new ApiError(409, `You already have a pending request for "${name}".`, {
      code: 'REQUEST_DUPLICATE',
    });
  }

  return ExamRequest.create({
    organization: orgAccount._id,
    requestedName: name,
    code: (data.code || '').trim().toUpperCase(),
    category: (data.category || '').trim(),
    description: (data.description || '').trim(),
    rationale: (data.rationale || '').trim(),
    autoImportTemplate: data.autoImportTemplate !== false,
    status: 'pending',
  });
}

async function getUnifiedWorkspaceData(orgId, { selectedSyllabusId = null } = {}) {
  const [syllabiResult, availableExams, requests] = await Promise.all([
    listOrgSyllabi(orgId, { status: 'all' }),
    listAvailableGlobalExamsForOrg(orgId),
    listOrgExamRequests(orgId),
  ]);

  const syllabi = syllabiResult.items;
  let selectedId = null;
  if (selectedSyllabusId && syllabi.some((s) => s.id === String(selectedSyllabusId))) {
    selectedId = String(selectedSyllabusId);
  } else if (syllabi.length > 0) {
    selectedId = syllabi[0].id;
  }

  let initialTreeData = null;
  if (selectedId) {
    const selectedDoc = await Syllabus.findOne({
      _id: selectedId,
      ownerType: 'organization',
      organization: orgId,
    });
    if (selectedDoc) {
      initialTreeData = await syllabusTreeService.getTreePayload(selectedDoc);
    }
  }

  return {
    syllabi,
    statusCounts: syllabiResult.statusCounts,
    availableExams,
    requests,
    selectedSyllabusId: selectedId,
    initialTreeData,
  };
}

module.exports = {
  // Super Admin
  listGlobalExams,
  getGlobalExamOrThrow,
  createGlobalExam,
  updateGlobalExam,
  getGlobalExamDependencies,
  changeGlobalExamStatus,
  getGlobalSyllabusForExam,
  updateGlobalSyllabusMeta,
  listExamRequests,
  approveExamRequest,
  rejectExamRequest,
  // Organization
  listAvailableGlobalExamsForOrg,
  importGlobalSyllabusForOrg,
  getOrgSyllabusOrThrow,
  listOrgSyllabi,
  createOrgSyllabus,
  updateOrgSyllabusMeta,
  changeOrgSyllabusStatus,
  deleteOrgSyllabus,
  listOrgExamRequests,
  createOrgExamRequest,
  getUnifiedWorkspaceData,
};
