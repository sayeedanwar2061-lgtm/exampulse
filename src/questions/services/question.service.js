const mongoose = require('mongoose');
const Question = require('../models/Question');
const Syllabus = require('../../syllabus/models/Syllabus');
const SyllabusNode = require('../../syllabus/models/SyllabusNode');
const GlobalExam = require('../../syllabus/models/GlobalExam');
const Account = require('../../user_org_auth/models/Account');
const ApiError = require('../../utils/ApiError');
const { sanitizeHtmlContent, htmlToPlainText } = require('../utils/sanitize');
const {
  buildPublicPoolQuery,
  getEffectiveVisibilityState,
  isEmbargoed,
  assertOrgCanRead,
  assertOrgCanWrite,
} = require('./questionAccess.service');

const OPTION_KEYS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeOptionsAndAnswer(type, rawOptions = [], rawCorrectAnswer = {}) {
  if (type === 'mcq_single' || type === 'mcq_multi' || type === 'true_false') {
    const options = (rawOptions || []).map((opt, idx) => {
      const textHtml = sanitizeHtmlContent(opt.textHtml);
      const textPlain = htmlToPlainText(textHtml) || `Option ${OPTION_KEYS[idx] || idx + 1}`;
      return {
        key: OPTION_KEYS[idx] || String(idx + 1),
        textHtml,
        textPlain,
        isCorrect: Boolean(opt.isCorrect),
        order: idx,
      };
    });
    const optionKeys = options.filter((o) => o.isCorrect).map((o) => o.key);
    return {
      options,
      correctAnswer: {
        optionKeys,
        numericValue: null,
        numericTolerance: 0,
        textAnswers: [],
        caseSensitive: false,
      },
    };
  }

  if (type === 'numerical') {
    return {
      options: [],
      correctAnswer: {
        optionKeys: [],
        numericValue: Number(rawCorrectAnswer.numericValue),
        numericTolerance: Number(rawCorrectAnswer.numericTolerance || 0),
        textAnswers: [],
        caseSensitive: false,
      },
    };
  }

  // short_answer
  const textAnswers = Array.from(
    new Set((rawCorrectAnswer.textAnswers || []).map((t) => String(t).trim()).filter(Boolean))
  );
  return {
    options: [],
    correctAnswer: {
      optionKeys: [],
      numericValue: null,
      numericTolerance: 0,
      textAnswers,
      caseSensitive: Boolean(rawCorrectAnswer.caseSensitive),
    },
  };
}

async function resolveOrgSyllabusAndNodes(orgId, syllabusId, nodeIds = []) {
  if (!syllabusId) {
    return {
      syllabus: null,
      nodeObjectIds: [],
      syllabusTags: [],
    };
  }

  const syllabus = await Syllabus.findOne({
    _id: syllabusId,
    ownerType: 'organization',
    organization: orgId,
  })
    .select('_id title')
    .lean();

  if (!syllabus) {
    throw new ApiError(404, 'Selected syllabus not found in your organization.', {
      code: 'SYLLABUS_NOT_FOUND',
    });
  }

  const syllabusTagsSet = new Set();
  if (syllabus.title) syllabusTagsSet.add(syllabus.title.trim());

  const uniqueIds = Array.from(new Set((nodeIds || []).map(String).filter(Boolean)));
  if (!uniqueIds.length) {
    return {
      syllabus: syllabus._id,
      nodeObjectIds: [],
      syllabusTags: Array.from(syllabusTagsSet),
    };
  }

  const allSyllabusNodes = await SyllabusNode.find({ syllabus: syllabus._id })
    .select('_id parent title')
    .lean();

  const byId = new Map(allSyllabusNodes.map((n) => [n._id.toString(), n]));
  const selectedNodes = [];
  for (const id of uniqueIds) {
    const found = byId.get(id);
    if (!found) {
      throw new ApiError(400, 'One or more selected syllabus nodes do not belong to the chosen syllabus.', {
        code: 'INVALID_SYLLABUS_NODES',
      });
    }
    selectedNodes.push(found);
  }

  for (const n of selectedNodes) {
    if (n.title && n.title.trim()) {
      syllabusTagsSet.add(n.title.trim());
    }
  }

  return {
    syllabus: syllabus._id,
    nodeObjectIds: selectedNodes.map((n) => n._id),
    syllabusTags: Array.from(syllabusTagsSet),
  };
}

async function validateSharingPayload(orgId, sharingInput = {}) {
  const visibility = sharingInput.visibility || 'private';
  let publicAfter = null;

  if (visibility === 'private_until_exam' && sharingInput.publicAfter) {
    publicAfter = new Date(sharingInput.publicAfter);
  }

  return {
    visibility,
    allowClone: sharingInput.allowClone !== undefined ? Boolean(sharingInput.allowClone) : true,
    publicAfter,
  };
}

function serializeQuestion(doc, viewerOrgId) {
  const now = new Date();
  const ownerObj = doc.organization && doc.organization._id ? doc.organization : null;
  const ownerId = ownerObj ? ownerObj._id.toString() : String(doc.organization);
  const isOwner = viewerOrgId ? ownerId === String(viewerOrgId) : false;

  const effectiveVisibility = getEffectiveVisibilityState(doc, now);
  const embargoed = isEmbargoed(doc, now);

  return {
    id: doc._id.toString(),
    questionId: doc.questionId,
    sourceQuestionId: doc.sourceQuestionId || null,
    isOwner,
    organization: ownerObj
      ? {
          id: ownerId,
          name: ownerObj.organization?.name || ownerObj.fullName || 'Organization',
          isVerified: Boolean(ownerObj.organization?.isBlueTickVerified),
        }
      : { id: ownerId, name: 'Organization', isVerified: false },
    type: doc.type,
    difficulty: doc.difficulty,
    tags: doc.tags || [],
    language: doc.language || 'en',
    marks: doc.marks ?? 1,
    negativeMarks: doc.negativeMarks ?? 0,
    estimatedTimeSeconds: doc.estimatedTimeSeconds ?? 60,
    stemHtml: doc.stemHtml,
    stemText: doc.stemText,
    options: doc.options || [],
    correctAnswer: doc.correctAnswer || {},
    explanationHtml: doc.explanationHtml || '',
    explanationText: doc.explanationText || '',
    globalExam: doc.globalExam
      ? {
          id: String(doc.globalExam._id || doc.globalExam),
          name: doc.globalExam.name || '',
        }
      : null,
    syllabus: doc.syllabus
      ? {
          id: String(doc.syllabus._id || doc.syllabus),
          title: doc.syllabus.title || '',
        }
      : null,
    syllabusNodes: (doc.syllabusNodes || [])
      .filter((n) => n && (n._id || n.title))
      .map((n) => ({
        id: String(n._id || n),
        nodeId: n.nodeId || '',
        title: n.title || '',
        label: n.label || '',
      })),
    syllabusTags: doc.syllabusTags || [],
    questionSet: doc.questionSet || '',
    pyq: {
      isPyq: Boolean(doc.pyq?.isPyq),
      examName: doc.pyq?.examName || '',
      year: doc.pyq?.year ?? null,
      session: doc.pyq?.session || '',
    },
    sharing: {
      visibility: doc.sharing?.visibility || 'private',
      effectiveVisibility,
      isEmbargoed: embargoed,
      allowClone: doc.sharing?.allowClone !== false,
      publicAfter: doc.sharing?.publicAfter || null,
      examLocks: doc.sharing?.examLocks || [],
    },
    status: doc.status,
    version: doc.version || 1,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function listQuestionsForOrg(orgId, query = {}) {
  const now = new Date();
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  const scope = String(query.scope || 'mine');

  const conditions = [];

  if (scope === 'mine') {
    conditions.push({ organization: orgId });
  } else if (scope === 'public_pool') {
    conditions.push(buildPublicPoolQuery(now));
  } else if (scope === 'private_until_exam') {
    conditions.push({
      organization: orgId,
      'sharing.visibility': 'private_until_exam',
    });
  } else {
    // 'all' accessible
    conditions.push({
      $or: [{ organization: orgId }, buildPublicPoolQuery(now)],
    });
  }

  if (query.status && query.status !== 'all') {
    conditions.push({ status: query.status });
  } else if (scope === 'mine' && !query.status) {
    conditions.push({ status: { $ne: 'archived' } });
  }

  if (query.type && query.type !== 'all') {
    conditions.push({ type: query.type });
  }
  if (query.difficulty && query.difficulty !== 'all') {
    conditions.push({ difficulty: query.difficulty });
  }
  if (query.visibility && query.visibility !== 'all') {
    conditions.push({ 'sharing.visibility': query.visibility });
  }
  if (query.syllabus && mongoose.Types.ObjectId.isValid(query.syllabus)) {
    conditions.push({ syllabus: query.syllabus });
  }
  if (query.node && mongoose.Types.ObjectId.isValid(query.node)) {
    conditions.push({ syllabusNodes: query.node });
  }
  if (query.tag && String(query.tag).trim()) {
    conditions.push({ tags: String(query.tag).trim().toLowerCase() });
  }
  if (query.questionSet && String(query.questionSet).trim()) {
    conditions.push({ questionSet: String(query.questionSet).trim() });
  }
  if (query.pyqOnly === 'pyq') {
    conditions.push({ 'pyq.isPyq': true });
  } else if (query.pyqOnly === 'non_pyq') {
    conditions.push({ 'pyq.isPyq': { $ne: true } });
  }
  if (query.search && String(query.search).trim()) {
    const rx = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    conditions.push({
      $or: [
        { stemText: rx },
        { tags: rx },
        { syllabusTags: rx },
        { questionSet: rx },
        { questionId: rx },
        { 'pyq.examName': rx },
        { 'pyq.session': rx },
      ],
    });
  }

  const filter = conditions.length === 1 ? conditions[0] : { $and: conditions };

  const [total, docs] = await Promise.all([
    Question.countDocuments(filter),
    Question.find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('organization', 'fullName organization.name organization.isBlueTickVerified')
      .populate('syllabus', 'title')
      .populate('syllabusNodes', 'nodeId title label')
      .lean(),
  ]);

  return {
    items: docs.map((d) => serializeQuestion(d, orgId)),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

async function getStatsForOrg(orgId) {
  const now = new Date();
  const [totalMine, activeMine, draftMine, archivedMine, embargoedMine, publicPoolCount] =
    await Promise.all([
      Question.countDocuments({ organization: orgId, status: { $ne: 'archived' } }),
      Question.countDocuments({ organization: orgId, status: 'active' }),
      Question.countDocuments({ organization: orgId, status: 'draft' }),
      Question.countDocuments({ organization: orgId, status: 'archived' }),
      Question.countDocuments({
        organization: orgId,
        status: { $ne: 'archived' },
        'sharing.visibility': 'private_until_exam',
      }),
      Question.countDocuments(buildPublicPoolQuery(now)),
    ]);

  return {
    totalMine,
    activeMine,
    draftMine,
    archivedMine,
    embargoedMine,
    publicPoolCount,
  };
}

async function getQuestionByIdForOrg(orgId, id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Question not found.');
  }
  const doc = await Question.findById(id)
    .populate('organization', 'fullName organization.name organization.isBlueTickVerified')
    .populate('syllabus', 'title')
    .populate('syllabusNodes', 'nodeId title label')
    .lean();

  if (!doc) {
    throw new ApiError(404, 'Question not found.');
  }
  assertOrgCanRead(orgId, doc);
  return serializeQuestion(doc, orgId);
}

async function createQuestion(orgId, data, { importJobId = null } = {}) {
  const stemHtml = sanitizeHtmlContent(data.stemHtml);
  if (!stemHtml) {
    throw new ApiError(400, 'Question prompt cannot be empty after sanitization.');
  }
  const stemText = htmlToPlainText(stemHtml) || '(Media question)';
  const explanationHtml = sanitizeHtmlContent(data.explanationHtml || '');
  const explanationText = htmlToPlainText(explanationHtml);

  const { options, correctAnswer } = normalizeOptionsAndAnswer(
    data.type,
    data.options,
    data.correctAnswer
  );

  const syl = await resolveOrgSyllabusAndNodes(orgId, data.syllabus, data.syllabusNodes);
  const sharing = await validateSharingPayload(orgId, data.sharing || {});
  const tags = Array.from(
    new Set((data.tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))
  ).slice(0, 20);

  const doc = await Question.create({
    organization: orgId,
    createdBy: orgId,
    updatedBy: orgId,
    syllabus: syl.syllabus,
    syllabusNodes: syl.nodeObjectIds,
    syllabusTags: syl.syllabusTags,
    questionSet: String(data.questionSet || '').trim(),
    pyq: {
      isPyq: Boolean(data.pyq?.isPyq),
      examName: data.pyq?.isPyq ? String(data.pyq?.examName || '').trim() : '',
      year: data.pyq?.isPyq && data.pyq?.year ? Number(data.pyq.year) : null,
      session: data.pyq?.isPyq ? String(data.pyq?.session || '').trim() : '',
    },
    type: data.type,
    difficulty: data.difficulty || 'medium',
    tags,
    language: data.language || 'en',
    marks: data.marks ?? 1,
    negativeMarks: data.negativeMarks ?? 0,
    estimatedTimeSeconds: data.estimatedTimeSeconds ?? 60,
    stemHtml,
    stemText,
    options,
    correctAnswer,
    explanationHtml,
    explanationText,
    sharing: {
      ...sharing,
      examLocks: [],
    },
    status: data.status || 'draft',
    importJob: importJobId || null,
  });

  return getQuestionByIdForOrg(orgId, doc._id.toString());
}

async function updateQuestion(orgId, id, data) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Question not found.');
  }
  const doc = await Question.findById(id);
  if (!doc) {
    throw new ApiError(404, 'Question not found.');
  }
  assertOrgCanWrite(orgId, doc);

  const stemHtml = sanitizeHtmlContent(data.stemHtml);
  if (!stemHtml) {
    throw new ApiError(400, 'Question prompt cannot be empty.');
  }
  const stemText = htmlToPlainText(stemHtml) || '(Media question)';
  const explanationHtml = sanitizeHtmlContent(data.explanationHtml || '');
  const explanationText = htmlToPlainText(explanationHtml);

  const { options, correctAnswer } = normalizeOptionsAndAnswer(
    data.type,
    data.options,
    data.correctAnswer
  );

  const syl = await resolveOrgSyllabusAndNodes(orgId, data.syllabus, data.syllabusNodes);
  if (data.sharing) {
    const sharing = await validateSharingPayload(orgId, data.sharing);
    doc.sharing.visibility = sharing.visibility;
    doc.sharing.allowClone = sharing.allowClone;
    doc.sharing.publicAfter = sharing.publicAfter;
  }

  doc.type = data.type;
  doc.stemHtml = stemHtml;
  doc.stemText = stemText;
  doc.options = options;
  doc.correctAnswer = correctAnswer;
  doc.explanationHtml = explanationHtml;
  doc.explanationText = explanationText;
  doc.syllabus = syl.syllabus;
  doc.syllabusNodes = syl.nodeObjectIds;
  doc.syllabusTags = syl.syllabusTags;
  doc.questionSet = String(data.questionSet || '').trim();
  doc.pyq = {
    isPyq: Boolean(data.pyq?.isPyq),
    examName: data.pyq?.isPyq ? String(data.pyq?.examName || '').trim() : '',
    year: data.pyq?.isPyq && data.pyq?.year ? Number(data.pyq.year) : null,
    session: data.pyq?.isPyq ? String(data.pyq?.session || '').trim() : '',
  };
  doc.difficulty = data.difficulty || 'medium';
  doc.tags = Array.from(
    new Set((data.tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))
  ).slice(0, 20);
  doc.language = data.language || 'en';
  doc.marks = data.marks ?? 1;
  doc.negativeMarks = data.negativeMarks ?? 0;
  doc.estimatedTimeSeconds = data.estimatedTimeSeconds ?? 60;
  doc.status = data.status || doc.status;
  doc.updatedBy = orgId;
  doc.version = (doc.version || 1) + 1;

  await doc.save();

  return getQuestionByIdForOrg(orgId, doc._id.toString());
}

async function changeQuestionStatus(orgId, id, status) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Question not found.');
  }
  const doc = await Question.findById(id);
  if (!doc) {
    throw new ApiError(404, 'Question not found.');
  }
  assertOrgCanWrite(orgId, doc);

  doc.status = status;
  doc.updatedBy = orgId;
  await doc.save();

  return getQuestionByIdForOrg(orgId, doc._id.toString());
}

async function updateSharingPermissions(orgId, id, sharingInput) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Question not found.');
  }
  const doc = await Question.findById(id);
  if (!doc) {
    throw new ApiError(404, 'Question not found.');
  }
  assertOrgCanWrite(orgId, doc);

  const sharing = await validateSharingPayload(orgId, sharingInput);
  doc.sharing.visibility = sharing.visibility;
  doc.sharing.allowClone = sharing.allowClone;
  doc.sharing.publicAfter = sharing.publicAfter;
  doc.updatedBy = orgId;
  await doc.save();

  return getQuestionByIdForOrg(orgId, doc._id.toString());
}

async function cloneQuestionToOrg(orgId, sourceId, { syllabusId = null, syllabusNodes = [] } = {}) {
  if (!mongoose.Types.ObjectId.isValid(sourceId)) {
    throw new ApiError(404, 'Source question not found.');
  }
  const source = await Question.findById(sourceId).lean();
  if (!source) {
    throw new ApiError(404, 'Source question not found.');
  }
  assertOrgCanRead(orgId, source);

  const ownerId = String(source.organization);
  if (ownerId === String(orgId)) {
    throw new ApiError(400, 'This question is already in your organization bank.');
  }
  if (source.sharing && source.sharing.allowClone === false) {
    throw new ApiError(403, 'The owning organization has disabled cloning for this question.');
  }

  const originUuid = source.sourceQuestionId || source.questionId;
  const syl = await resolveOrgSyllabusAndNodes(orgId, syllabusId, syllabusNodes);

  const cloned = await Question.create({
    sourceQuestionId: originUuid,
    organization: orgId,
    createdBy: orgId,
    updatedBy: orgId,
    syllabus: syl.syllabus,
    syllabusNodes: syl.nodeObjectIds,
    syllabusTags: syl.syllabusTags.length ? syl.syllabusTags : source.syllabusTags || [],
    type: source.type,
    difficulty: source.difficulty,
    tags: source.tags || [],
    language: source.language || 'en',
    marks: source.marks ?? 1,
    negativeMarks: source.negativeMarks ?? 0,
    estimatedTimeSeconds: source.estimatedTimeSeconds ?? 60,
    stemHtml: source.stemHtml,
    stemText: source.stemText,
    options: source.options || [],
    correctAnswer: source.correctAnswer || {},
    explanationHtml: source.explanationHtml || '',
    explanationText: source.explanationText || '',
    sharing: {
      visibility: 'private',
      allowClone: true,
      publicAfter: null,
      examLocks: [],
    },
    status: 'draft',
  });

  return getQuestionByIdForOrg(orgId, cloned._id.toString());
}

async function deleteQuestion(orgId, id, { hard = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Question not found.');
  }
  const doc = await Question.findById(id);
  if (!doc) {
    throw new ApiError(404, 'Question not found.');
  }
  assertOrgCanWrite(orgId, doc);

  if (hard && doc.status === 'archived') {
    await Question.deleteOne({ _id: doc._id });
    return { deleted: true, permanent: true };
  }

  doc.status = 'archived';
  doc.updatedBy = orgId;
  await doc.save();
  return { deleted: true, permanent: false };
}

async function bulkAction(orgId, { action, ids = [], questionSet = '', syllabus = null, syllabusNodes = [], tags = [], sharing = null }) {
  const matchFilter =
    ids && ids.length > 0
      ? { _id: { $in: ids }, organization: orgId }
      : { organization: orgId, status: { $ne: 'archived' }, questionSet: String(questionSet || '').trim() };

  const ownedDocs = await Question.find(matchFilter)
    .select('_id status')
    .lean();

  if (!ownedDocs.length) {
    throw new ApiError(404, 'No matching questions owned by your organization were found.');
  }
  const ownedIds = ownedDocs.map((d) => d._id);

  if (action === 'activate' || action === 'draft' || action === 'archive') {
    const nextStatus = action === 'activate' ? 'active' : action;
    await Question.updateMany(
      { _id: { $in: ownedIds } },
      { $set: { status: nextStatus, updatedBy: orgId } }
    );
    return { updatedCount: ownedIds.length, status: nextStatus };
  }

  if (action === 'set_visibility') {
    const validatedSharing = await validateSharingPayload(orgId, sharing || {});
    await Question.updateMany(
      { _id: { $in: ownedIds } },
      {
        $set: {
          'sharing.visibility': validatedSharing.visibility,
          'sharing.allowClone': validatedSharing.allowClone,
          'sharing.publicAfter': validatedSharing.publicAfter,
          updatedBy: orgId,
        },
      }
    );
    return { updatedCount: ownedIds.length, visibility: validatedSharing.visibility };
  }

  if (action === 'assign_syllabus') {
    const syl = await resolveOrgSyllabusAndNodes(orgId, syllabus, syllabusNodes);
    await Question.updateMany(
      { _id: { $in: ownedIds } },
      {
        $set: {
          syllabus: syl.syllabus,
          syllabusNodes: syl.nodeObjectIds,
          syllabusTags: syl.syllabusTags,
          updatedBy: orgId,
        },
      }
    );
    return { updatedCount: ownedIds.length };
  }

  if (action === 'add_tags') {
    const cleanTags = Array.from(
      new Set((tags || []).map((t) => String(t).trim().toLowerCase()).filter(Boolean))
    ).slice(0, 20);
    if (!cleanTags.length) {
      throw new ApiError(400, 'Provide at least one tag.');
    }
    await Question.updateMany(
      { _id: { $in: ownedIds } },
      { $addToSet: { tags: { $each: cleanTags } }, $set: { updatedBy: orgId } }
    );
    return { updatedCount: ownedIds.length };
  }

  throw new ApiError(400, 'Unsupported bulk action.');
}

async function listShareableOrganizations(currentOrgId, search = '') {
  const filter = {
    _id: { $ne: currentOrgId },
    accountType: 'organization',
    isActive: true,
  };
  if (search && String(search).trim()) {
    const rx = new RegExp(escapeRegex(String(search).trim()), 'i');
    filter.$or = [{ 'organization.name': rx }, { email: rx }];
  }
  const orgs = await Account.find(filter)
    .sort({ 'organization.name': 1 })
    .limit(30)
    .select('_id email organization.name organization.type organization.isBlueTickVerified')
    .lean();

  return orgs.map((o) => ({
    id: o._id.toString(),
    name: o.organization?.name || 'Organization',
    type: o.organization?.type || '',
    email: o.email,
    isVerified: Boolean(o.organization?.isBlueTickVerified),
  }));
}

function flattenTreePreOrder(rawNodes = []) {
  const byId = new Map();
  const childrenByParent = new Map();

  for (const n of rawNodes) {
    const id = n._id ? n._id.toString() : String(n.id);
    const parentId = n.parent ? n.parent.toString() : n.parentId ? String(n.parentId) : null;
    const item = {
      id,
      nodeId: n.nodeId,
      parentId,
      depth: n.depth || 0,
      order: n.order || 0,
      title: n.title,
      label: n.label || '',
      code: n.code || '',
      ancestorIds: [],
    };
    byId.set(id, item);
  }

  for (const item of byId.values()) {
    const key = item.parentId && byId.has(item.parentId) ? item.parentId : '__root__';
    if (!childrenByParent.has(key)) childrenByParent.set(key, []);
    childrenByParent.get(key).push(item);
  }

  const sortSiblings = (arr) =>
    arr.sort((a, b) => a.order - b.order || a.title.localeCompare(b.title));

  const ordered = [];
  const visited = new Set();

  function walk(parentKey, ancestors, depth) {
    const siblings = sortSiblings(childrenByParent.get(parentKey) || []);
    for (const node of siblings) {
      if (visited.has(node.id)) continue;
      visited.add(node.id);
      node.depth = depth;
      node.ancestorIds = ancestors.slice();
      ordered.push(node);
      walk(node.id, [...ancestors, node.id], depth + 1);
    }
  }

  walk('__root__', [], 0);
  return ordered;
}

async function getOrgSyllabiWithNodes(orgId) {
  const syllabi = await Syllabus.find({
    ownerType: 'organization',
    organization: orgId,
    status: { $ne: 'archived' },
  })
    .sort({ updatedAt: -1 })
    .populate('globalExam', 'name code')
    .select('_id title status globalExam nodeCount')
    .lean();

  const syllabusIds = syllabi.map((s) => s._id);
  const nodes = syllabusIds.length
    ? await SyllabusNode.find({ syllabus: { $in: syllabusIds } })
        .sort({ order: 1, title: 1 })
        .select('_id nodeId syllabus parent depth order title label code')
        .lean()
    : [];

  const rawBySyllabus = new Map();
  for (const n of nodes) {
    const sid = n.syllabus.toString();
    if (!rawBySyllabus.has(sid)) rawBySyllabus.set(sid, []);
    rawBySyllabus.get(sid).push(n);
  }

  return syllabi.map((s) => ({
    id: s._id.toString(),
    title: s.title,
    status: s.status,
    globalExam: s.globalExam ? { id: s.globalExam._id.toString(), name: s.globalExam.name } : null,
    nodes: flattenTreePreOrder(rawBySyllabus.get(s._id.toString()) || []),
  }));
}

async function listQuestionSets(orgId) {
  const sets = await Question.distinct('questionSet', {
    organization: orgId,
    status: { $ne: 'archived' },
    questionSet: { $ne: '' },
  });
  return sets.filter(Boolean).sort((a, b) => a.localeCompare(b));
}

async function listAvailableGlobalExams() {
  const exams = await GlobalExam.find({ isActive: { $ne: false } })
    .sort({ name: 1 })
    .select('_id name code')
    .lean();
  return exams.map((e) => ({
    id: e._id.toString(),
    name: e.name,
    code: e.code || '',
  }));
}

module.exports = {
  normalizeOptionsAndAnswer,
  resolveOrgSyllabusAndNodes,
  validateSharingPayload,
  serializeQuestion,
  listQuestionsForOrg,
  getStatsForOrg,
  listAvailableGlobalExams,
  getQuestionByIdForOrg,
  createQuestion,
  updateQuestion,
  changeQuestionStatus,
  updateSharingPermissions,
  cloneQuestionToOrg,
  deleteQuestion,
  bulkAction,
  listShareableOrganizations,
  flattenTreePreOrder,
  getOrgSyllabiWithNodes,
  listQuestionSets,
};
