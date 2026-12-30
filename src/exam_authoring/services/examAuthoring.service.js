const crypto = require('crypto');
const mongoose = require('mongoose');
const Exam = require('../models/Exam');
const ExamAttempt = require('../../exam_runner/models/ExamAttempt');
const { gradeAndFinalizeAttempt, isAttemptExpired } = require('../../exam_runner/services/examRunner.service');
const Question = require('../../questions/models/Question');
const Syllabus = require('../../syllabus/models/Syllabus');
const ApiError = require('../../utils/ApiError');
const { canOrgReadQuestion } = require('../../questions/services/questionAccess.service');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractAllQuestionIds(sections = []) {
  const ids = [];
  for (const sec of sections) {
    for (const item of sec.questions || []) {
      if (item && item.question) {
        ids.push(String(item.question._id || item.question));
      }
    }
  }
  return Array.from(new Set(ids));
}

async function resolveSyllabusTags(orgId, syllabusId) {
  if (!syllabusId) return { syllabus: null, syllabusTags: [] };
  const syl = await Syllabus.findOne({
    _id: syllabusId,
    ownerType: 'organization',
    organization: orgId,
  })
    .select('_id title')
    .lean();
  if (!syl) {
    throw new ApiError(404, 'Selected syllabus not found in your organization.');
  }
  return {
    syllabus: syl._id,
    syllabusTags: syl.title ? [syl.title.trim()] : [],
  };
}

async function validateSectionsAndComputeTotals(orgId, rawSections = [], scoring = {}) {
  const seenQuestionIds = new Set();
  const allQuestionIds = [];

  for (const sec of rawSections) {
    for (const qItem of sec.questions || []) {
      const qId = String(qItem.question);
      if (seenQuestionIds.has(qId)) {
        throw new ApiError(
          400,
          'The same question cannot be included more than once in an exam.',
          { code: 'DUPLICATE_QUESTION_IN_EXAM' }
        );
      }
      seenQuestionIds.add(qId);
      allQuestionIds.push(qId);
    }
  }

  const questionDocs = allQuestionIds.length
    ? await Question.find({ _id: { $in: allQuestionIds }, status: { $ne: 'archived' } })
        .select('_id organization status sharing marks negativeMarks')
        .lean()
    : [];

  const qMap = new Map(questionDocs.map((q) => [q._id.toString(), q]));

  for (const qId of allQuestionIds) {
    const qDoc = qMap.get(qId);
    if (!qDoc) {
      throw new ApiError(404, `Question ${qId} was not found or is archived.`);
    }
    if (!canOrgReadQuestion(orgId, qDoc)) {
      throw new ApiError(403, 'You do not have permission to use one of the selected questions.');
    }
  }

  let questionCount = 0;
  let effectiveQuestionCount = 0;
  let totalMarks = 0;
  const isUniform = scoring.markingMode === 'uniform';

  const normalizedSections = rawSections.map((sec, sIdx) => {
    const questions = (sec.questions || []).map((qItem, qIdx) => {
      const qId = String(qItem.question);
      const qDoc = qMap.get(qId);
      const marks = isUniform
        ? Number(scoring.uniformMarks ?? 1)
        : Number(qItem.marks ?? qDoc?.marks ?? 1);
      const negativeMarks = isUniform
        ? Number(scoring.uniformNegativeMarks ?? 0)
        : Number(qItem.negativeMarks ?? qDoc?.negativeMarks ?? 0);

      return {
        question: new mongoose.Types.ObjectId(qId),
        order: qIdx,
        marks,
        negativeMarks,
      };
    });

    const drawCount = Number(sec.drawCount || 0);
    const effCount = drawCount > 0 ? Math.min(drawCount, questions.length) : questions.length;
    questionCount += questions.length;
    effectiveQuestionCount += effCount;

    if (isUniform) {
      totalMarks += effCount * Number(scoring.uniformMarks ?? 1);
    } else if (drawCount > 0 && questions.length > 0) {
      const avgMarks = questions.reduce((sum, q) => sum + q.marks, 0) / questions.length;
      totalMarks += effCount * avgMarks;
    } else {
      totalMarks += questions.reduce((sum, q) => sum + q.marks, 0);
    }

    return {
      sectionId: sec.sectionId || crypto.randomUUID(),
      title: sec.title.trim(),
      description: sec.description || '',
      order: sIdx,
      durationMinutes: sec.durationMinutes || null,
      drawCount,
      questions,
    };
  });

  return {
    sections: normalizedSections,
    questionCount,
    effectiveQuestionCount,
    totalMarks: Number(totalMarks.toFixed(2)),
  };
}

/**
 * Synchronizes Question.sharing.examLocks[] with this exam's status & schedule.
 * - Draft/archived exams remove their lock from all questions.
 * - Scheduled/active/completed exams upsert their lock on org-owned
 *   `private_until_exam` or `public` questions used in the exam.
 */
async function syncQuestionExamLocks(exam, previousQuestionIds = []) {
  const examId = exam._id;
  const currentIds = extractAllQuestionIds(exam.sections);
  const currentSet = new Set(currentIds);

  const removedIds = previousQuestionIds.filter((id) => !currentSet.has(id));
  const idsToClear =
    exam.status === 'draft' || exam.status === 'archived'
      ? Array.from(new Set([...previousQuestionIds, ...currentIds]))
      : removedIds;

  if (idsToClear.length > 0) {
    await Question.updateMany(
      { _id: { $in: idsToClear }, organization: exam.organization },
      { $pull: { 'sharing.examLocks': { examId } } }
    );
  }

  if (!['scheduled', 'active', 'completed'].includes(exam.status) || currentIds.length === 0) {
    return;
  }

  const now = new Date();
  const lockEndsAt =
    exam.timing?.endsAt
      ? new Date(exam.timing.endsAt)
      : exam.status === 'completed'
      ? now
      : new Date(now.getTime() + 5 * 24 * 60 * 60 * 1000);

  const lockEntry = {
    examId,
    examTitle: exam.title,
    startsAt: exam.timing?.startsAt ? new Date(exam.timing.startsAt) : null,
    endsAt: lockEndsAt,
    status: exam.status,
  };

  // Remove any stale entry for this examId then push the updated lock atomically
  const targetFilter = {
    _id: { $in: currentIds },
    organization: exam.organization,
    'sharing.visibility': { $in: ['private_until_exam', 'public'] },
  };

  await Question.updateMany(targetFilter, { $pull: { 'sharing.examLocks': { examId } } });
  await Question.updateMany(targetFilter, { $push: { 'sharing.examLocks': lockEntry } });
}

function serializeExam(doc, { includeQuestions = false } = {}) {
  return {
    id: doc._id.toString(),
    examId: doc.examId,
    title: doc.title,
    description: doc.description || '',
    examType: doc.examType,
    syllabus: doc.syllabus
      ? {
          id: String(doc.syllabus._id || doc.syllabus),
          title: doc.syllabus.title || '',
        }
      : null,
    syllabusTags: doc.syllabusTags || [],
    instructions: doc.instructions || '',
    status: doc.status,
    timing: doc.timing || {},
    questionCount: doc.questionCount || 0,
    effectiveQuestionCount: doc.effectiveQuestionCount || 0,
    totalMarks: doc.totalMarks || 0,
    shuffle: doc.shuffle || {},
    navigation: doc.navigation || {},
    scoring: doc.scoring || {},
    resultRules: doc.resultRules || {},
    access: doc.access || {},
    integrity: doc.integrity || {},
    sections: includeQuestions
      ? (doc.sections || []).map((sec) => ({
          sectionId: sec.sectionId,
          title: sec.title,
          description: sec.description || '',
          order: sec.order || 0,
          durationMinutes: sec.durationMinutes || null,
          drawCount: sec.drawCount || 0,
          questions: (sec.questions || [])
            .filter((item) => item && item.question)
            .map((item) => {
              const q = item.question;
              const isPopulated = Boolean(q && q.stemText);
              return {
                id: String(q._id || q),
                questionId: isPopulated ? q.questionId : '',
                type: isPopulated ? q.type : '',
                difficulty: isPopulated ? q.difficulty : '',
                stemText: isPopulated ? q.stemText : '',
                visibility: isPopulated ? q.sharing?.visibility || 'private' : 'private',
                syllabusTags: isPopulated ? q.syllabusTags || [] : [],
                marks: item.marks,
                negativeMarks: item.negativeMarks,
                order: item.order,
              };
            }),
        }))
      : (doc.sections || []).map((sec) => ({
          sectionId: sec.sectionId,
          title: sec.title,
          durationMinutes: sec.durationMinutes || null,
          drawCount: sec.drawCount || 0,
          questionCount: (sec.questions || []).length,
        })),
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

async function listExamsForOrg(orgId, query = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(1, Number.parseInt(query.limit, 10) || 20));
  const filter = { organization: orgId };

  if (query.status && query.status !== 'all') {
    filter.status = query.status;
  } else {
    filter.status = { $ne: 'archived' };
  }

  if (query.examType && query.examType !== 'all') {
    filter.examType = query.examType;
  }
  if (query.search && String(query.search).trim()) {
    const rx = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    filter.$or = [{ title: rx }, { description: rx }, { syllabusTags: rx }];
  }

  const [total, docs] = await Promise.all([
    Exam.countDocuments(filter),
    Exam.find(filter)
      .sort({ updatedAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('syllabus', 'title')
      .lean(),
  ]);

  return {
    items: docs.map((d) => serializeExam(d, { includeQuestions: false })),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

async function getStatsForOrg(orgId) {
  const [total, draft, scheduled, active, completed] = await Promise.all([
    Exam.countDocuments({ organization: orgId, status: { $ne: 'archived' } }),
    Exam.countDocuments({ organization: orgId, status: 'draft' }),
    Exam.countDocuments({ organization: orgId, status: 'scheduled' }),
    Exam.countDocuments({ organization: orgId, status: 'active' }),
    Exam.countDocuments({ organization: orgId, status: 'completed' }),
  ]);
  return { total, draft, scheduled, active, completed };
}

async function getExamByIdForOrg(orgId, id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Exam not found.');
  }
  const doc = await Exam.findOne({ _id: id, organization: orgId })
    .populate('syllabus', 'title')
    .populate({
      path: 'sections.questions.question',
      select: '_id questionId type difficulty stemText sharing.visibility syllabusTags marks negativeMarks',
    })
    .lean();

  if (!doc) {
    throw new ApiError(404, 'Exam not found.');
  }
  return serializeExam(doc, { includeQuestions: true });
}

function normalizeTimingInput(timing = {}) {
  return {
    startsAt: timing.startsAt ? new Date(timing.startsAt) : null,
    endsAt: timing.endsAt ? new Date(timing.endsAt) : null,
    timerMode: timing.timerMode || 'overall',
    durationMinutes: Number(timing.durationMinutes || 60),
    perQuestionSeconds: Number(timing.perQuestionSeconds || 60),
    lateEntryCutoffMinutes: Number(timing.lateEntryCutoffMinutes || 0),
    hardCutoffAtEnd: timing.hardCutoffAtEnd !== false,
    graceSeconds: Number(timing.graceSeconds ?? 10),
  };
}

function normalizeResultRulesInput(rules = {}) {
  return {
    visibility: rules.visibility || 'after_exam_ends',
    publishAt: rules.visibility === 'scheduled_date' && rules.publishAt ? new Date(rules.publishAt) : null,
    showScore: rules.showScore !== false,
    showRankAndPercentile: rules.showRankAndPercentile !== false,
    showCorrectAnswers: rules.showCorrectAnswers !== false,
    showExplanations: rules.showExplanations !== false,
    showCandidateResponses: rules.showCandidateResponses !== false,
    allowMistakeAnalyser: rules.allowMistakeAnalyser !== false,
    allowCertificate: Boolean(rules.allowCertificate),
  };
}

async function createExam(orgId, data) {
  const syl = await resolveSyllabusTags(orgId, data.syllabus);
  const computed = await validateSectionsAndComputeTotals(orgId, data.sections, data.scoring || {});

  const exam = await Exam.create({
    organization: orgId,
    createdBy: orgId,
    updatedBy: orgId,
    title: data.title,
    description: data.description || '',
    examType: data.examType || 'scheduled',
    syllabus: syl.syllabus,
    syllabusTags: syl.syllabusTags,
    instructions: data.instructions || '',
    status: data.status || 'draft',
    timing: normalizeTimingInput(data.timing),
    sections: computed.sections,
    questionCount: computed.questionCount,
    effectiveQuestionCount: computed.effectiveQuestionCount,
    totalMarks: computed.totalMarks,
    shuffle: data.shuffle || {},
    navigation: data.navigation || {},
    scoring: data.scoring || {},
    resultRules: normalizeResultRulesInput(data.resultRules),
    access: data.access || {},
    integrity: data.integrity || {},
  });

  await syncQuestionExamLocks(exam, []);
  return getExamByIdForOrg(orgId, exam._id.toString());
}

async function updateExam(orgId, id, data) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Exam not found.');
  }
  const exam = await Exam.findOne({ _id: id, organization: orgId });
  if (!exam) {
    throw new ApiError(404, 'Exam not found.');
  }

  const prevQuestionIds = extractAllQuestionIds(exam.sections);
  const syl = await resolveSyllabusTags(orgId, data.syllabus);
  const computed = await validateSectionsAndComputeTotals(orgId, data.sections, data.scoring || {});

  exam.title = data.title;
  exam.description = data.description || '';
  exam.examType = data.examType || 'scheduled';
  exam.syllabus = syl.syllabus;
  exam.syllabusTags = syl.syllabusTags;
  exam.instructions = data.instructions || '';
  exam.status = data.status || exam.status;
  exam.timing = normalizeTimingInput(data.timing);
  exam.sections = computed.sections;
  exam.questionCount = computed.questionCount;
  exam.effectiveQuestionCount = computed.effectiveQuestionCount;
  exam.totalMarks = computed.totalMarks;
  exam.shuffle = data.shuffle || exam.shuffle;
  exam.navigation = data.navigation || exam.navigation;
  exam.scoring = data.scoring || exam.scoring;
  exam.resultRules = normalizeResultRulesInput(data.resultRules);
  exam.access = data.access || exam.access;
  exam.integrity = data.integrity || exam.integrity;
  exam.updatedBy = orgId;

  await exam.save();
  await syncQuestionExamLocks(exam, prevQuestionIds);
  return getExamByIdForOrg(orgId, exam._id.toString());
}

async function changeExamStatus(orgId, id, status) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Exam not found.');
  }
  const exam = await Exam.findOne({ _id: id, organization: orgId });
  if (!exam) {
    throw new ApiError(404, 'Exam not found.');
  }

  if (['scheduled', 'active'].includes(status) && exam.questionCount < 1) {
    throw new ApiError(400, 'Add at least 1 question before publishing this exam.');
  }

  const prevQuestionIds = extractAllQuestionIds(exam.sections);
  exam.status = status;

  const now = new Date();
  if (status === 'active' && !exam.timing.startsAt) {
    exam.timing.startsAt = now;
  }
  if (status === 'completed' && (!exam.timing.endsAt || new Date(exam.timing.endsAt) > now)) {
    exam.timing.endsAt = now;
  }

  exam.updatedBy = orgId;
  await exam.save();
  await syncQuestionExamLocks(exam, prevQuestionIds);
  return getExamByIdForOrg(orgId, exam._id.toString());
}

async function duplicateExam(orgId, id) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Exam not found.');
  }
  const src = await Exam.findOne({ _id: id, organization: orgId }).lean();
  if (!src) {
    throw new ApiError(404, 'Exam not found.');
  }

  const copy = await Exam.create({
    organization: orgId,
    createdBy: orgId,
    updatedBy: orgId,
    title: `${src.title} (Copy)`.slice(0, 160),
    description: src.description,
    examType: src.examType,
    syllabus: src.syllabus,
    syllabusTags: src.syllabusTags || [],
    instructions: src.instructions,
    status: 'draft',
    timing: {
      ...src.timing,
      startsAt: null,
      endsAt: null,
    },
    sections: (src.sections || []).map((s) => ({
      sectionId: crypto.randomUUID(),
      title: s.title,
      description: s.description,
      order: s.order,
      durationMinutes: s.durationMinutes,
      drawCount: s.drawCount,
      questions: s.questions || [],
    })),
    questionCount: src.questionCount,
    effectiveQuestionCount: src.effectiveQuestionCount,
    totalMarks: src.totalMarks,
    shuffle: src.shuffle,
    navigation: src.navigation,
    scoring: src.scoring,
    resultRules: src.resultRules,
    access: src.access,
    integrity: src.integrity,
  });

  return getExamByIdForOrg(orgId, copy._id.toString());
}

async function deleteExam(orgId, id, { hard = false } = {}) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(404, 'Exam not found.');
  }
  const exam = await Exam.findOne({ _id: id, organization: orgId });
  if (!exam) {
    throw new ApiError(404, 'Exam not found.');
  }

  const prevQuestionIds = extractAllQuestionIds(exam.sections);

  if (hard && ['draft', 'archived'].includes(exam.status)) {
    exam.status = 'archived';
    await syncQuestionExamLocks(exam, prevQuestionIds);
    await Exam.deleteOne({ _id: exam._id });
    return { deleted: true, permanent: true };
  }

  exam.status = 'archived';
  exam.updatedBy = orgId;
  await exam.save();
  await syncQuestionExamLocks(exam, prevQuestionIds);
  return { deleted: true, permanent: false };
}

async function listExamResponsesForOrg(orgId, examId, query = {}) {
  if (!mongoose.Types.ObjectId.isValid(examId)) {
    throw new ApiError(404, 'Exam not found.');
  }
  const exam = await Exam.findOne({ _id: examId, organization: orgId })
    .select('_id title examType totalMarks questionCount effectiveQuestionCount timing scoring')
    .lean();
  if (!exam) throw new ApiError(404, 'Exam not found.');

  const now = new Date();
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(50, Math.max(5, parseInt(query.limit, 10) || 20));

  // Auto-finalize any expired in_progress attempts so org sees graded scores immediately
  const openAttempts = await ExamAttempt.find({ exam: exam._id, status: 'in_progress' });
  const examEnded = Boolean(exam.timing?.endsAt && new Date(exam.timing.endsAt) <= now);
  for (const openDoc of openAttempts) {
    if (examEnded || isAttemptExpired(openDoc, exam, now)) {
      await gradeAndFinalizeAttempt(openDoc, exam, {
        auto: true,
        now: openDoc.expiresAt || exam.timing?.endsAt || now,
      });
    }
  }

  const attempts = await ExamAttempt.find({ exam: exam._id })
    .sort({ 'score.obtained': -1, submittedAt: -1, createdAt: -1 })
    .select('candidate attemptNumber status startedAt submittedAt timeSpentSeconds score responses integrity.tabSwitchCount integrity.fullscreenExitCount')
    .populate('candidate', 'fullName email')
    .lean();

  let submittedCount = 0;
  let inProgressCount = 0;
  let passedCount = 0;
  let sumObtained = 0;
  let sumPct = 0;
  let highestScore = null;

  const mapped = attempts.map((a) => {
    const isSub = a.status !== 'in_progress';
    const respList = a.responses || [];
    const answeredCount = respList.filter(
      (r) =>
        (Array.isArray(r.selectedOptionKeys) && r.selectedOptionKeys.length > 0) ||
        (r.numericAnswer !== null && r.numericAnswer !== undefined) ||
        Boolean(String(r.textAnswer || '').trim())
    ).length;

    if (isSub) {
      submittedCount += 1;
      const obt = Number(a.score?.obtained ?? 0);
      const pct = Number(a.score?.percentage ?? 0);
      sumObtained += obt;
      sumPct += pct;
      if (highestScore === null || obt > highestScore) highestScore = obt;
      if (a.score?.passed) passedCount += 1;
    } else {
      inProgressCount += 1;
    }

    const elapsedLive =
      !isSub && a.startedAt
        ? Math.max(0, Math.round((now.getTime() - new Date(a.startedAt).getTime()) / 1000))
        : 0;

    return {
      id: a._id.toString(),
      candidateName: a.candidate?.fullName || 'Candidate',
      candidateEmail: a.candidate?.email || '',
      attemptNumber: a.attemptNumber || 1,
      status: a.status,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
      timeSpentSeconds: isSub ? a.timeSpentSeconds || 0 : elapsedLive,
      answeredCount,
      questionCount: respList.length || exam.effectiveQuestionCount || exam.questionCount || 0,
      score: isSub
        ? a.score || { obtained: 0, total: exam.totalMarks || 0, percentage: 0, passed: false }
        : { obtained: 0, total: exam.totalMarks || 0, percentage: 0, passed: false },
      tabSwitches: a.integrity?.tabSwitchCount || 0,
      fullscreenExits: a.integrity?.fullscreenExitCount || 0,
    };
  });

  const search = String(query.search || query.q || '').trim().toLowerCase();
  const statusFilter = query.status || 'all';
  const outcomeFilter = query.outcome || query.passed || 'all';
  const sortMode = query.sort || 'recent';

  let filtered = mapped.filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (outcomeFilter === 'passed' && (r.status === 'in_progress' || !r.score?.passed)) return false;
    if (outcomeFilter === 'failed' && (r.status === 'in_progress' || r.score?.passed)) return false;
    if (search && !r.candidateName.toLowerCase().includes(search) && !r.candidateEmail.toLowerCase().includes(search)) {
      return false;
    }
    return true;
  });

  if (sortMode === 'score_desc') {
    filtered = filtered.slice().sort((a, b) => (b.score?.obtained ?? 0) - (a.score?.obtained ?? 0));
  } else if (sortMode === 'score_asc') {
    filtered = filtered.slice().sort((a, b) => (a.score?.obtained ?? 0) - (b.score?.obtained ?? 0));
  } else if (sortMode === 'time_asc') {
    filtered = filtered.slice().sort((a, b) => a.timeSpentSeconds - b.timeSpentSeconds);
  } else {
    filtered = filtered.slice().sort((a, b) => new Date(b.submittedAt || b.startedAt) - new Date(a.submittedAt || a.startedAt));
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;

  return {
    exam: {
      id: exam._id.toString(),
      title: exam.title,
      examType: exam.examType,
      totalMarks: exam.totalMarks || 0,
      questionCount: exam.effectiveQuestionCount || exam.questionCount || 0,
      passingPercentage: exam.scoring?.passingPercentage ?? 40,
    },
    stats: {
      totalAttempts: mapped.length,
      submittedCount,
      inProgressCount,
      passedCount,
      passRate: submittedCount > 0 ? Number(((passedCount / submittedCount) * 100).toFixed(1)) : 0,
      avgScore: submittedCount > 0 ? Number((sumObtained / submittedCount).toFixed(2)) : 0,
      avgPercentage: submittedCount > 0 ? Number((sumPct / submittedCount).toFixed(1)) : 0,
      highestScore: highestScore ?? 0,
    },
    attempts: filtered.slice(start, start + limit),
    pagination: { page: safePage, limit, total, totalPages },
  };
}

async function getExamAttemptDetailForOrg(orgId, examId, attemptId) {
  if (!mongoose.Types.ObjectId.isValid(examId) || !mongoose.Types.ObjectId.isValid(attemptId)) {
    throw new ApiError(404, 'Attempt not found.');
  }
  const exam = await Exam.findOne({ _id: examId, organization: orgId })
    .select('_id title timing scoring')
    .lean();
  if (!exam) throw new ApiError(404, 'Exam not found.');

  let attempt = await ExamAttempt.findOne({ _id: attemptId, exam: exam._id })
    .populate('candidate', 'fullName email');
  if (!attempt) throw new ApiError(404, 'Attempt not found.');

  const now = new Date();
  if (
    attempt.status === 'in_progress' &&
    ((exam.timing?.endsAt && new Date(exam.timing.endsAt) <= now) || isAttemptExpired(attempt, exam, now))
  ) {
    await gradeAndFinalizeAttempt(attempt, exam, {
      auto: true,
      now: attempt.expiresAt || exam.timing?.endsAt || now,
    });
    attempt = await ExamAttempt.findOne({ _id: attemptId, exam: exam._id })
      .populate('candidate', 'fullName email');
  }
  attempt = attempt.toObject ? attempt.toObject() : attempt;

  const qIds = (attempt.responses || []).map((r) => r.question).filter(Boolean);
  const qDocs = await Question.find({ _id: { $in: qIds } })
    .select('_id type difficulty stemHtml options correctAnswer explanationHtml')
    .lean();
  const qMap = new Map(qDocs.map((q) => [q._id.toString(), q]));

  const questions = (attempt.responses || []).map((r, idx) => {
    const q = r.question ? qMap.get(r.question.toString()) : null;
    const correctKeys = Array.isArray(q?.correctAnswer?.optionKeys) ? q.correctAnswer.optionKeys : [];
    return {
      index: idx + 1,
      type: q?.type || 'mcq_single',
      difficulty: q?.difficulty || 'medium',
      stemHtml: q?.stemHtml || '<p>Question unavailable</p>',
      options: (q?.options || []).map((o) => ({
        key: o.key,
        textHtml: o.textHtml,
        isCorrect: Boolean(o.isCorrect || correctKeys.includes(o.key)),
      })),
      correctAnswer: q?.correctAnswer || {},
      explanationHtml: q?.explanationHtml || '',
      selectedOptionKeys: r.selectedOptionKeys || [],
      numericAnswer: r.numericAnswer ?? null,
      textAnswer: r.textAnswer || '',
      isCorrect: r.isCorrect ?? null,
      marks: r.marks ?? 0,
      marksAwarded: r.marksAwarded ?? 0,
      timeSpentSeconds: r.timeSpentSeconds || 0,
    };
  });

  return {
    attemptId: attempt._id.toString(),
    candidateName: attempt.candidate?.fullName || 'Candidate',
    candidateEmail: attempt.candidate?.email || '',
    status: attempt.status,
    submittedAt: attempt.submittedAt,
    timeSpentSeconds: attempt.timeSpentSeconds || 0,
    score: attempt.score,
    questions,
  };
}

module.exports = {
  validateSectionsAndComputeTotals,
  syncQuestionExamLocks,
  listExamsForOrg,
  listExamResponsesForOrg,
  getExamAttemptDetailForOrg,
  getStatsForOrg,
  getExamByIdForOrg,
  createExam,
  updateExam,
  changeExamStatus,
  duplicateExam,
  deleteExam,
};
