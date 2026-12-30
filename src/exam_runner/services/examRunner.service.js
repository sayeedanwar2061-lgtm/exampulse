const mongoose = require('mongoose');
const Exam = require('../../exam_authoring/models/Exam');
const ExamAttempt = require('../models/ExamAttempt');
const Question = require('../../questions/models/Question');
const ApiError = require('../../utils/ApiError');

function shuffleArray(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatPyqLabel(pyq) {
  if (!pyq || !pyq.isPyq) return '';
  return [pyq.examName, pyq.year, pyq.session].filter(Boolean).join(' ').trim();
}

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function computeTotalSecondsForExam(exam) {
  const t = exam.timing || {};
  if (t.timerMode === 'sectional') {
    const sumMin = (exam.sections || []).reduce((acc, s) => acc + Number(s.durationMinutes || 30), 0);
    return Math.max(60, sumMin * 60);
  }
  if (t.timerMode === 'per_question') {
    const qCount = exam.effectiveQuestionCount || exam.questionCount || 1;
    return Math.max(30, qCount * Number(t.perQuestionSeconds || 60));
  }
  return Math.max(60, Number(t.durationMinutes || 60) * 60);
}

function isAttemptExpired(attempt, exam, now = new Date()) {
  if (!attempt.expiresAt) return false;
  const graceMs = Number(exam?.timing?.graceSeconds ?? 10) * 1000;
  return now.getTime() > new Date(attempt.expiresAt).getTime() + graceMs;
}

async function listAvailableExamsForUser(userId, query = {}) {
  const now = new Date();
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(24, Math.max(3, parseInt(query.limit, 10) || 9));
  const skip = (page - 1) * limit;

  const baseFilter = { status: { $in: ['active', 'scheduled'] } };
  const andConditions = [];

  if (query.examType && query.examType !== 'all') {
    baseFilter.examType = query.examType;
  }
  if (query.accessMode && query.accessMode !== 'all') {
    baseFilter['access.mode'] = query.accessMode;
  }
  if (query.search && String(query.search).trim()) {
    const rx = new RegExp(escapeRegex(String(query.search).trim()), 'i');
    andConditions.push({ $or: [{ title: rx }, { description: rx }, { syllabusTags: rx }] });
  }

  const avail = query.availability || 'all';
  if (avail === 'live') {
    andConditions.push({
      $or: [{ 'timing.startsAt': null }, { 'timing.startsAt': { $lte: now } }],
    });
    andConditions.push({
      $or: [{ 'timing.endsAt': null }, { 'timing.endsAt': { $gt: now } }],
    });
  } else if (avail === 'upcoming') {
    andConditions.push({ 'timing.startsAt': { $gt: now } });
  } else if (avail === 'closed') {
    andConditions.push({ 'timing.endsAt': { $lte: now } });
  }

  const filter = andConditions.length > 0 ? { ...baseFilter, $and: andConditions } : baseFilter;

  const sortMode = query.sort || 'live_first';
  let sortSpec = { createdAt: -1 };
  if (sortMode === 'ending_soon') sortSpec = { 'timing.endsAt': 1, createdAt: -1 };
  else if (sortMode === 'duration_asc') sortSpec = { 'timing.durationMinutes': 1, createdAt: -1 };
  else if (sortMode === 'marks_desc') sortSpec = { totalMarks: -1, createdAt: -1 };

  let examsPromise;
  let totalPromise;

  if (sortMode === 'live_first') {
    const matchedMeta = await Exam.find(filter)
      .select('_id timing.startsAt timing.endsAt createdAt')
      .lean();
    const getBucket = (m) => {
      const sAt = m.timing?.startsAt ? new Date(m.timing.startsAt) : null;
      const eAt = m.timing?.endsAt ? new Date(m.timing.endsAt) : null;
      if (eAt && eAt <= now) return 2; // closed
      if (sAt && sAt > now) return 1; // upcoming
      return 0; // live
    };
    matchedMeta.sort((a, b) => {
      const diff = getBucket(a) - getBucket(b);
      if (diff !== 0) return diff;
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
    const pageIds = matchedMeta.slice(skip, skip + limit).map((m) => m._id);
    const idOrder = new Map(pageIds.map((id, idx) => [id.toString(), idx]));
    totalPromise = Promise.resolve(matchedMeta.length);
    examsPromise = pageIds.length
      ? Exam.find({ _id: { $in: pageIds } })
          .select(
            'title description examType status organization syllabus questionCount effectiveQuestionCount totalMarks timing access.mode access.attemptsAllowed scoring.passingPercentage createdAt'
          )
          .populate('organization', 'fullName organization.name organization.isBlueTickVerified')
          .populate('syllabus', 'title')
          .lean()
          .then((docs) => docs.sort((a, b) => idOrder.get(a._id.toString()) - idOrder.get(b._id.toString())))
      : Promise.resolve([]);
  } else {
    totalPromise = Exam.countDocuments(filter);
    examsPromise = Exam.find(filter)
      .select(
        'title description examType status organization syllabus questionCount effectiveQuestionCount totalMarks timing access.mode access.attemptsAllowed scoring.passingPercentage createdAt'
      )
      .sort(sortSpec)
      .skip(skip)
      .limit(limit)
      .populate('organization', 'fullName organization.name organization.isBlueTickVerified')
      .populate('syllabus', 'title')
      .lean();
  }

  const [exams, total, allOpenMeta, userAttempts] = await Promise.all([
    examsPromise,
    totalPromise,
    Exam.find({ status: { $in: ['active', 'scheduled'] } })
      .select('timing.startsAt timing.endsAt')
      .lean(),
    ExamAttempt.find({ candidate: userId })
      .sort({ createdAt: -1 })
      .select('_id exam status')
      .lean(),
  ]);

  let liveCount = 0;
  let upcomingCount = 0;
  for (const m of allOpenMeta) {
    const sAt = m.timing?.startsAt ? new Date(m.timing.startsAt) : null;
    const eAt = m.timing?.endsAt ? new Date(m.timing.endsAt) : null;
    if (sAt && sAt > now) upcomingCount += 1;
    else if (!eAt || eAt > now) liveCount += 1;
  }

  const attemptsByExam = new Map();
  let inProgressCount = 0;
  for (const att of userAttempts) {
    if (att.status === 'in_progress') inProgressCount += 1;
    const eid = att.exam.toString();
    if (!attemptsByExam.has(eid)) attemptsByExam.set(eid, []);
    attemptsByExam.get(eid).push(att);
  }

  const items = exams.map((ex) => {
    const eid = ex._id.toString();
    const myAtts = attemptsByExam.get(eid) || [];
    const inProgress = myAtts.find((a) => a.status === 'in_progress');
    const submittedAtts = myAtts.filter((a) => a.status !== 'in_progress');
    const latestSubmitted = submittedAtts[0] || null;

    const startsAt = ex.timing?.startsAt ? new Date(ex.timing.startsAt) : null;
    const endsAt = ex.timing?.endsAt ? new Date(ex.timing.endsAt) : null;
    const notStartedYet = Boolean(startsAt && startsAt > now);
    const windowClosed = Boolean(endsAt && endsAt <= now);
    const isLive = (ex.status === 'active' || ex.status === 'scheduled') && !notStartedYet && !windowClosed;
    const maxAttempts = Number(ex.access?.attemptsAllowed ?? 1);
    const attemptsExhausted = maxAttempts > 0 && submittedAtts.length >= maxAttempts;

    return {
      id: eid,
      title: ex.title,
      description: ex.description || '',
      examType: ex.examType,
      status: isLive ? 'active' : ex.status,
      organization: {
        name: ex.organization?.organization?.name || ex.organization?.fullName || 'Organization',
        isVerified: Boolean(ex.organization?.organization?.isBlueTickVerified),
      },
      syllabus: ex.syllabus ? ex.syllabus.title : '',
      questionCount: ex.effectiveQuestionCount || ex.questionCount || 0,
      totalMarks: ex.totalMarks || 0,
      timing: {
        startsAt: ex.timing?.startsAt || null,
        endsAt: ex.timing?.endsAt || null,
        timerMode: ex.timing?.timerMode || 'overall',
        durationMinutes: ex.timing?.durationMinutes || 60,
      },
      accessMode: ex.access?.mode || 'org_candidates',
      passingPercentage: ex.scoring?.passingPercentage ?? 40,
      postedAt: ex.createdAt || null,
      attemptsAllowed: maxAttempts,
      attemptsUsed: submittedAtts.length,
      attemptsExhausted,
      inProgressAttemptId: isLive && inProgress ? inProgress._id.toString() : null,
      latestSubmittedAttemptId: latestSubmitted ? latestSubmitted._id.toString() : null,
      canStart: isLive && (Boolean(inProgress) || !attemptsExhausted),
      notStartedYet,
      windowClosed,
    };
  });

  return {
    exams: items,
    stats: {
      totalAvailable: allOpenMeta.length,
      liveCount,
      upcomingCount,
      inProgressCount,
    },
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  };
}

async function getExamPreviewForUser(userId, examId) {
  if (!mongoose.Types.ObjectId.isValid(examId)) {
    throw new ApiError(404, 'Exam not found.');
  }
  const exam = await Exam.findById(examId)
    .populate('organization', 'fullName organization.name organization.isBlueTickVerified')
    .populate('syllabus', 'title')
    .lean();

  if (!exam || ['draft', 'archived'].includes(exam.status)) {
    throw new ApiError(404, 'Exam is not available.');
  }

  const attempts = await ExamAttempt.find({ candidate: userId, exam: exam._id })
    .sort({ createdAt: -1 })
    .lean();

  const inProgress = attempts.find((a) => a.status === 'in_progress');
  const submittedCount = attempts.filter((a) => a.status !== 'in_progress').length;

  return {
    id: exam._id.toString(),
    serverNow: new Date().toISOString(),
    title: exam.title,
    description: exam.description || '',
    instructions: exam.instructions || '',
    examType: exam.examType,
    status: exam.status,
    organization: {
      name: exam.organization?.organization?.name || exam.organization?.fullName || 'Organization',
      isVerified: Boolean(exam.organization?.organization?.isBlueTickVerified),
    },
    syllabus: exam.syllabus ? exam.syllabus.title : '',
    questionCount: exam.effectiveQuestionCount || exam.questionCount || 0,
    totalMarks: exam.totalMarks || 0,
    timing: exam.timing,
    shuffle: exam.shuffle,
    navigation: exam.navigation,
    scoring: exam.scoring,
    integrity: exam.integrity,
    access: {
      mode: exam.access?.mode || 'org_candidates',
      attemptsAllowed: exam.access?.attemptsAllowed ?? 1,
      cooldownMinutes: exam.access?.cooldownMinutes ?? 0,
    },
    sections: (exam.sections || []).map((s) => ({
      title: s.title,
      durationMinutes: s.durationMinutes,
      questionCount: s.drawCount > 0 ? Math.min(s.drawCount, (s.questions || []).length) : (s.questions || []).length,
    })),
    attemptsUsed: submittedCount,
    inProgressAttemptId: inProgress ? inProgress._id.toString() : null,
  };
}

async function startOrResumeAttempt(userId, examId, { accessCode = '' } = {}) {
  if (!mongoose.Types.ObjectId.isValid(examId)) {
    throw new ApiError(404, 'Exam not found.');
  }
  const exam = await Exam.findById(examId).lean();
  if (!exam || ['draft', 'archived', 'completed'].includes(exam.status)) {
    throw new ApiError(404, 'This exam is not currently open.');
  }

  const now = new Date();

  if (exam.timing?.startsAt && new Date(exam.timing.startsAt) > now) {
    throw new ApiError(400, 'This exam window has not opened yet.');
  }
  if (exam.timing?.endsAt && new Date(exam.timing.endsAt) <= now) {
    throw new ApiError(400, 'This exam window has already closed.');
  }
  if (!['active', 'scheduled'].includes(exam.status)) {
    throw new ApiError(400, 'This exam has not started yet.');
  }

  // Check existing in_progress attempt (only resumable inside active schedule window)
  const existing = await ExamAttempt.findOne({
    candidate: userId,
    exam: exam._id,
    status: 'in_progress',
  });
  if (existing) {
    if (!isAttemptExpired(existing, exam, now)) {
      return { attemptId: existing._id.toString(), resumed: true };
    }
    // Auto-submit expired in-progress attempt before checking new attempt
    await gradeAndFinalizeAttempt(existing, exam, { auto: true, now: existing.expiresAt || now });
  }
  if (exam.timing?.endsAt && exam.timing?.lateEntryCutoffMinutes > 0) {
    const cutoff = new Date(
      new Date(exam.timing.endsAt).getTime() - exam.timing.lateEntryCutoffMinutes * 60000
    );
    if (now > cutoff) {
      throw new ApiError(400, 'Late entry cutoff for this exam has passed.');
    }
  }

  if (exam.access?.mode === 'access_code') {
    if (String(accessCode || '').trim() !== String(exam.access.accessCode || '').trim()) {
      throw new ApiError(403, 'Invalid exam access code.', { code: 'INVALID_ACCESS_CODE' });
    }
  }

  const priorAttempts = await ExamAttempt.find({
    candidate: userId,
    exam: exam._id,
    status: { $ne: 'in_progress' },
  })
    .sort({ submittedAt: -1 })
    .lean();

  const maxAttempts = Number(exam.access?.attemptsAllowed ?? 1);
  if (maxAttempts > 0 && priorAttempts.length >= maxAttempts) {
    throw new ApiError(403, 'You have used all allowed attempts for this exam.');
  }

  if (priorAttempts.length > 0 && exam.access?.cooldownMinutes > 0 && priorAttempts[0].submittedAt) {
    const nextAllowedAt = new Date(
      new Date(priorAttempts[0].submittedAt).getTime() + exam.access.cooldownMinutes * 60000
    );
    if (now < nextAllowedAt) {
      throw new ApiError(429, `Please wait until ${nextAllowedAt.toLocaleTimeString()} before retrying.`);
    }
  }

  // Load questions to build shuffled option orders
  const allQIds = [];
  (exam.sections || []).forEach((s) => (s.questions || []).forEach((q) => allQIds.push(q.question)));
  const qDocs = await Question.find({ _id: { $in: allQIds } })
    .select('_id type options syllabusTags')
    .lean();
  const qMap = new Map(qDocs.map((q) => [q._id.toString(), q]));

  let orderedSections = (exam.sections || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  if (exam.shuffle?.sections) {
    orderedSections = shuffleArray(orderedSections);
  }

  const isUniform = exam.scoring?.markingMode === 'uniform';
  const attemptSections = [];
  const attemptResponses = [];

  for (let sIdx = 0; sIdx < orderedSections.length; sIdx += 1) {
    const sec = orderedSections[sIdx];
    let secQuestions = (sec.questions || []).slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    if (sec.drawCount > 0 && sec.drawCount < secQuestions.length) {
      secQuestions = shuffleArray(secQuestions).slice(0, sec.drawCount);
    } else if (exam.shuffle?.questions) {
      secQuestions = shuffleArray(secQuestions);
    }

    const qIdsForSection = [];
    for (const sq of secQuestions) {
      const qIdStr = sq.question.toString();
      const qDoc = qMap.get(qIdStr);
      if (!qDoc) continue;

      qIdsForSection.push(sq.question);
      const optKeys = (qDoc.options || []).map((o) => o.key);
      const optionOrder =
        exam.shuffle?.options && qDoc.type !== 'true_false' && optKeys.length > 1
          ? shuffleArray(optKeys)
          : optKeys;

      attemptResponses.push({
        question: sq.question,
        sectionId: sec.sectionId,
        syllabusTags:
          Array.isArray(qDoc.syllabusTags) && qDoc.syllabusTags.length > 0
            ? qDoc.syllabusTags
            : Array.isArray(exam.syllabusTags)
            ? exam.syllabusTags
            : [],
        optionOrder,
        selectedOptionKeys: [],
        numericAnswer: null,
        textAnswer: '',
        markedForReview: false,
        visited: attemptResponses.length === 0,
        timeSpentSeconds: 0,
        marks: isUniform ? Number(exam.scoring?.uniformMarks ?? 1) : Number(sq.marks ?? 1),
        negativeMarks: isUniform
          ? Number(exam.scoring?.uniformNegativeMarks ?? 0)
          : Number(sq.negativeMarks ?? 0),
      });
    }

    attemptSections.push({
      sectionId: sec.sectionId,
      title: sec.title,
      order: sIdx,
      durationMinutes: sec.durationMinutes || null,
      questionIds: qIdsForSection,
    });
  }

  if (!attemptResponses.length) {
    throw new ApiError(400, 'This exam has no active questions.');
  }

  const totalDurationMs = computeTotalSecondsForExam(exam) * 1000;
  let expiresAt = new Date(now.getTime() + totalDurationMs);
  if (exam.timing?.hardCutoffAtEnd && exam.timing?.endsAt) {
    const windowEnd = new Date(exam.timing.endsAt);
    if (windowEnd < expiresAt) expiresAt = windowEnd;
  }

  const attempt = await ExamAttempt.create({
    exam: exam._id,
    candidate: userId,
    organization: exam.organization,
    attemptNumber: priorAttempts.length + 1,
    status: 'in_progress',
    startedAt: now,
    expiresAt,
    sections: attemptSections,
    responses: attemptResponses,
  });

  return { attemptId: attempt._id.toString(), resumed: false };
}

async function getAttemptRunnerPayload(userId, attemptId) {
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    throw new ApiError(404, 'Exam attempt not found.');
  }
  const attempt = await ExamAttempt.findOne({ _id: attemptId, candidate: userId }).lean();
  if (!attempt) {
    throw new ApiError(404, 'Exam attempt not found.');
  }
  const exam = await Exam.findById(attempt.exam)
    .populate('organization', 'fullName organization.name')
    .lean();
  if (!exam) {
    throw new ApiError(404, 'Exam not found.');
  }

  if (attempt.status !== 'in_progress') {
    return {
      completed: true,
      attemptId: attempt._id.toString(),
      redirectTo: `/exams/attempts/${attempt._id.toString()}/result`,
    };
  }

  const now = new Date();
  if (exam.timing?.startsAt && new Date(exam.timing.startsAt) > now) {
    throw new ApiError(403, 'This exam window has not opened yet.');
  }
  if ((exam.timing?.endsAt && new Date(exam.timing.endsAt) <= now) || isAttemptExpired(attempt, exam, now)) {
    const doc = await ExamAttempt.findById(attempt._id);
    await gradeAndFinalizeAttempt(doc, exam, { auto: true, now });
    return {
      completed: true,
      attemptId: attempt._id.toString(),
      redirectTo: `/exams/attempts/${attempt._id.toString()}/result`,
    };
  }

  const qIds = attempt.responses.map((r) => r.question);
  const qDocs = await Question.find({ _id: { $in: qIds } })
    .select('_id type difficulty stemHtml options syllabusTags pyq')
    .lean();
  const qMap = new Map(qDocs.map((q) => [q._id.toString(), q]));

  const respMap = new Map(attempt.responses.map((r) => [r.question.toString(), r]));

  const questions = [];
  for (const sec of attempt.sections) {
    for (const qObjId of sec.questionIds) {
      const qId = qObjId.toString();
      const q = qMap.get(qId);
      const r = respMap.get(qId);
      if (!q || !r) continue;

      const optByKey = new Map((q.options || []).map((o) => [o.key, o]));
      const orderedKeys = r.optionOrder && r.optionOrder.length ? r.optionOrder : (q.options || []).map((o) => o.key);

      // SECURITY: Strip isCorrect, correctAnswer, and explanationHtml completely!
      const safeOptions = orderedKeys
        .map((k, idx) => {
          const opt = optByKey.get(k);
          if (!opt) return null;
          return {
            key: opt.key,
            displayLabel: String.fromCharCode(65 + idx),
            textHtml: opt.textHtml,
          };
        })
        .filter(Boolean);

      questions.push({
        id: qId,
        sectionId: sec.sectionId,
        type: q.type,
        difficulty: q.difficulty,
        pyq: q.pyq?.isPyq ? { isPyq: true, label: formatPyqLabel(q.pyq) } : null,
        stemHtml: q.stemHtml,
        options: safeOptions,
        marks: r.marks,
        negativeMarks: r.negativeMarks,
        response: {
          selectedOptionKeys: r.selectedOptionKeys || [],
          numericAnswer: r.numericAnswer ?? null,
          textAnswer: r.textAnswer || '',
          markedForReview: Boolean(r.markedForReview),
          visited: Boolean(r.visited),
        },
      });
    }
  }

  return {
    completed: false,
    attemptId: attempt._id.toString(),
    serverNow: now.toISOString(),
    startedAt: attempt.startedAt,
    expiresAt: attempt.expiresAt,
    exam: {
      id: exam._id.toString(),
      title: exam.title,
      organizationName: exam.organization?.organization?.name || exam.organization?.fullName || '',
      timing: exam.timing,
      navigation: exam.navigation,
      integrity: exam.integrity,
      sections: attempt.sections.map((s) => ({
        sectionId: s.sectionId,
        title: s.title,
        durationMinutes: s.durationMinutes,
        questionCount: (s.questionIds || []).length,
      })),
    },
    integrityState: {
      tabSwitchCount: attempt.integrity?.tabSwitchCount || 0,
      fullscreenExitCount: attempt.integrity?.fullscreenExitCount || 0,
    },
    questions,
  };
}

async function saveAttemptAnswer(userId, attemptId, data) {
  const attempt = await ExamAttempt.findOne({ _id: attemptId, candidate: userId });
  if (!attempt) throw new ApiError(404, 'Attempt not found.');
  if (attempt.status !== 'in_progress') {
    throw new ApiError(409, 'This exam has already been submitted.', { code: 'ALREADY_SUBMITTED' });
  }

  const exam = await Exam.findById(attempt.exam).lean();
  const now = new Date();
  if (exam.timing?.startsAt && new Date(exam.timing.startsAt) > now) {
    throw new ApiError(403, 'This exam window has not opened yet.');
  }
  if ((exam.timing?.endsAt && new Date(exam.timing.endsAt) <= now) || isAttemptExpired(attempt, exam, now)) {
    await gradeAndFinalizeAttempt(attempt, exam, { auto: true, now });
    throw new ApiError(409, 'Time expired. Your exam was auto-submitted.', { code: 'TIME_EXPIRED' });
  }

  const setFields = {};
  if (data.selectedOptionKeys !== undefined) setFields['responses.$.selectedOptionKeys'] = data.selectedOptionKeys;
  if (data.numericAnswer !== undefined) {
    setFields['responses.$.numericAnswer'] =
      data.numericAnswer === '' || data.numericAnswer === null ? null : Number(data.numericAnswer);
  }
  if (data.textAnswer !== undefined) setFields['responses.$.textAnswer'] = data.textAnswer;
  if (data.markedForReview !== undefined) setFields['responses.$.markedForReview'] = data.markedForReview;
  if (data.visited !== undefined) setFields['responses.$.visited'] = data.visited;

  const updateDoc = {};
  if (Object.keys(setFields).length > 0) updateDoc.$set = setFields;
  if (data.timeDeltaSeconds && Number(data.timeDeltaSeconds) > 0) {
    updateDoc.$inc = { 'responses.$.timeSpentSeconds': Number(data.timeDeltaSeconds) };
  }

  if (Object.keys(updateDoc).length > 0) {
    const result = await ExamAttempt.updateOne(
      {
        _id: attemptId,
        candidate: userId,
        status: 'in_progress',
        'responses.question': data.questionId,
      },
      updateDoc
    );
    if (!result.matchedCount) {
      throw new ApiError(404, 'Question not in this attempt or attempt already submitted.');
    }
  }
  return { saved: true };
}

async function recordViolation(userId, attemptId, type) {
  const attempt = await ExamAttempt.findOne({ _id: attemptId, candidate: userId });
  if (!attempt || attempt.status !== 'in_progress') {
    return { autoSubmitted: false };
  }
  const exam = await Exam.findById(attempt.exam).lean();
  if (!attempt.integrity) attempt.integrity = { tabSwitchCount: 0, fullscreenExitCount: 0, events: [] };

  if (type === 'tab_switch' || type === 'window_blur') {
    attempt.integrity.tabSwitchCount += 1;
  } else if (type === 'fullscreen_exit') {
    attempt.integrity.fullscreenExitCount += 1;
  }
  attempt.integrity.events.push({ type, at: new Date() });

  const limit = Number(exam?.integrity?.tabSwitchLimit || 0);
  if (limit > 0 && attempt.integrity.tabSwitchCount >= limit) {
    await gradeAndFinalizeAttempt(attempt, exam, { auto: true, now: new Date() });
    return {
      autoSubmitted: true,
      tabSwitchCount: attempt.integrity.tabSwitchCount,
      redirectTo: `/exams/attempts/${attempt._id.toString()}/result`,
    };
  }

  await attempt.save();
  return {
    autoSubmitted: false,
    tabSwitchCount: attempt.integrity.tabSwitchCount,
    fullscreenExitCount: attempt.integrity.fullscreenExitCount,
  };
}

async function gradeAndFinalizeAttempt(attempt, exam, { auto = false, now = new Date() } = {}) {
  const qIds = attempt.responses.map((r) => r.question);
  const qDocs = await Question.find({ _id: { $in: qIds } }).lean();
  const qMap = new Map(qDocs.map((q) => [q._id.toString(), q]));

  let obtained = 0;
  let total = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unattemptedCount = 0;

  for (const resp of attempt.responses) {
    const q = qMap.get(resp.question.toString());
    const maxMarks = Number(resp.marks ?? 1);
    const negMarks = Number(resp.negativeMarks ?? 0);
    total += maxMarks;

    if (!q) {
      unattemptedCount += 1;
      continue;
    }

    let attempted = false;
    let isCorrect = false;
    let awarded = 0;

    if (q.type === 'mcq_single' || q.type === 'true_false') {
      const sel = resp.selectedOptionKeys || [];
      attempted = sel.length > 0;
      if (attempted) {
        const correctKeys = q.correctAnswer?.optionKeys || [];
        isCorrect = sel.length === 1 && correctKeys.includes(sel[0]);
        awarded = isCorrect ? maxMarks : -negMarks;
      }
    } else if (q.type === 'mcq_multi') {
      const sel = Array.from(new Set(resp.selectedOptionKeys || []));
      attempted = sel.length > 0;
      if (attempted) {
        const correctSet = new Set(q.correctAnswer?.optionKeys || []);
        const hasWrong = sel.some((k) => !correctSet.has(k));
        if (!hasWrong && sel.length === correctSet.size) {
          isCorrect = true;
          awarded = maxMarks;
        } else if (!hasWrong && exam.scoring?.partialMarkingForMulti && correctSet.size > 0) {
          isCorrect = false;
          awarded = Number(((maxMarks * sel.length) / correctSet.size).toFixed(2));
        } else {
          isCorrect = false;
          awarded = -negMarks;
        }
      }
    } else if (q.type === 'numerical') {
      attempted = resp.numericAnswer !== null && resp.numericAnswer !== undefined && Number.isFinite(resp.numericAnswer);
      if (attempted) {
        const target = Number(q.correctAnswer?.numericValue);
        const tol = Number(q.correctAnswer?.numericTolerance || 0);
        isCorrect = Math.abs(Number(resp.numericAnswer) - target) <= tol + 1e-9;
        awarded = isCorrect ? maxMarks : -negMarks;
      }
    } else if (q.type === 'short_answer') {
      const ans = String(resp.textAnswer || '').trim();
      attempted = ans.length > 0;
      if (attempted) {
        const cs = Boolean(q.correctAnswer?.caseSensitive);
        const accepted = (q.correctAnswer?.textAnswers || []).map((a) => (cs ? a : a.toLowerCase()));
        isCorrect = accepted.includes(cs ? ans : ans.toLowerCase());
        awarded = isCorrect ? maxMarks : -negMarks;
      }
    }

    if (!attempted) {
      unattemptedCount += 1;
      resp.isCorrect = null;
      resp.marksAwarded = 0;
    } else {
      if (isCorrect) correctCount += 1;
      else incorrectCount += 1;
      resp.isCorrect = isCorrect;
      resp.marksAwarded = awarded;
      obtained += awarded;
    }
  }

  const finalObtained = Number(obtained.toFixed(2));
  const percentage = total > 0 ? Number(((finalObtained / total) * 100).toFixed(2)) : 0;
  const passingPct = Number(exam.scoring?.passingPercentage ?? 40);

  attempt.status = auto ? 'auto_submitted' : 'submitted';
  attempt.submittedAt = now;
  attempt.timeSpentSeconds = Math.max(
    0,
    Math.round((now.getTime() - new Date(attempt.startedAt).getTime()) / 1000)
  );
  attempt.score = {
    obtained: finalObtained,
    total: Number(total.toFixed(2)),
    percentage,
    passed: percentage >= passingPct,
    correctCount,
    incorrectCount,
    unattemptedCount,
  };

  await attempt.save();
  return attempt;
}

async function submitAttempt(userId, attemptId, { auto = false, responses } = {}) {
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    throw new ApiError(404, 'Attempt not found.');
  }
  const attempt = await ExamAttempt.findOne({ _id: attemptId, candidate: userId });
  if (!attempt) throw new ApiError(404, 'Attempt not found.');

  if (attempt.status === 'in_progress' && Array.isArray(responses) && responses.length > 0) {
    const respMap = new Map(attempt.responses.map((r) => [r.question.toString(), r]));
    for (const item of responses) {
      if (!item || !item.questionId) continue;
      const target = respMap.get(String(item.questionId));
      if (!target) continue;
      if (Array.isArray(item.selectedOptionKeys)) target.selectedOptionKeys = item.selectedOptionKeys;
      if (item.numericAnswer !== undefined) {
        target.numericAnswer =
          item.numericAnswer === '' || item.numericAnswer === null ? null : Number(item.numericAnswer);
      }
      if (item.textAnswer !== undefined) target.textAnswer = String(item.textAnswer || '');
      if (item.markedForReview !== undefined) target.markedForReview = Boolean(item.markedForReview);
      if (item.visited !== undefined) target.visited = Boolean(item.visited);
    }
  }

  if (attempt.status !== 'in_progress') {
    return {
      attemptId: attempt._id.toString(),
      redirectTo: `/exams/attempts/${attempt._id.toString()}/result`,
    };
  }

  const exam = await Exam.findById(attempt.exam).lean();
  await gradeAndFinalizeAttempt(attempt, exam, { auto, now: new Date() });
  return {
    attemptId: attempt._id.toString(),
    redirectTo: `/exams/attempts/${attempt._id.toString()}/result`,
  };
}

function isResultReleased(exam, now = new Date()) {
  const vis = exam?.resultRules?.visibility || 'after_exam_ends';
  if (vis === 'immediate') return true;
  if (vis === 'manual') return false;
  if (vis === 'scheduled_date') {
    return Boolean(exam.resultRules.publishAt && new Date(exam.resultRules.publishAt) <= now);
  }
  // 'after_exam_ends'
  if (exam.status === 'completed') return true;
  if (exam.timing?.endsAt && new Date(exam.timing.endsAt) <= now) return true;
  return false;
}

async function getAttemptResult(userId, attemptId) {
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    throw new ApiError(404, 'Attempt not found.');
  }
  const attempt = await ExamAttempt.findOne({ _id: attemptId, candidate: userId }).lean();
  if (!attempt) throw new ApiError(404, 'Attempt not found.');
  if (attempt.status === 'in_progress') {
    throw new ApiError(400, 'This attempt is still in progress.');
  }

  const exam = await Exam.findById(attempt.exam)
    .populate('organization', 'fullName organization.name')
    .lean();
  if (!exam) throw new ApiError(404, 'Exam not found.');

  const released = isResultReleased(exam, new Date());
  const rr = exam.resultRules || {};

  let rankInfo = null;
  if (released && rr.showRankAndPercentile) {
    const [totalParticipants, betterCount] = await Promise.all([
      ExamAttempt.countDocuments({ exam: exam._id, status: { $ne: 'in_progress' } }),
      ExamAttempt.countDocuments({
        exam: exam._id,
        status: { $ne: 'in_progress' },
        'score.obtained': { $gt: attempt.score.obtained },
      }),
    ]);
    const rank = betterCount + 1;
    const percentile =
      totalParticipants > 1
        ? Number((((totalParticipants - rank) / (totalParticipants - 1)) * 100).toFixed(1))
        : 100;
    rankInfo = { rank, totalParticipants, percentile };
  }

  let reviewQuestions = [];
  if (released && (rr.showCandidateResponses || rr.showCorrectAnswers || rr.showExplanations)) {
    const qIds = attempt.responses.map((r) => r.question);
    const qDocs = await Question.find({ _id: { $in: qIds } }).lean();
    const qMap = new Map(qDocs.map((q) => [q._id.toString(), q]));

    reviewQuestions = attempt.responses.map((r, idx) => {
      const q = qMap.get(r.question.toString());
      return {
        index: idx + 1,
        type: q?.type || '',
        pyq: q?.pyq?.isPyq ? { isPyq: true, label: formatPyqLabel(q.pyq) } : null,
        stemHtml: q?.stemHtml || '',
        syllabusTags: q?.syllabusTags || [],
        marks: r.marks,
        negativeMarks: r.negativeMarks,
        marksAwarded: r.marksAwarded,
        isCorrect: r.isCorrect,
        selectedOptionKeys: rr.showCandidateResponses ? r.selectedOptionKeys : [],
        numericAnswer: rr.showCandidateResponses ? r.numericAnswer : null,
        textAnswer: rr.showCandidateResponses ? r.textAnswer : '',
        options: (q?.options || []).map((o) => ({
          key: o.key,
          textHtml: o.textHtml,
          isCorrect: rr.showCorrectAnswers ? o.isCorrect : undefined,
        })),
        correctAnswer: rr.showCorrectAnswers ? q?.correctAnswer : null,
        explanationHtml: rr.showExplanations ? q?.explanationHtml || '' : '',
      };
    });
  }

  const certEnabled = Boolean(rr.allowCertificate);
  const certCriteria = exam.certificate?.criteria || 'all_submitted';
  const certificateEligible = Boolean(
    released && certEnabled && (certCriteria === 'all_submitted' || attempt.score?.passed)
  );

  return {
    attemptId: attempt._id.toString(),
    exam: {
      id: exam._id.toString(),
      title: exam.title,
      organizationName: exam.organization?.organization?.name || exam.organization?.fullName || '',
      passingPercentage: exam.scoring?.passingPercentage ?? 40,
      endsAt: exam.timing?.endsAt || null,
    },
    status: attempt.status,
    submittedAt: attempt.submittedAt,
    timeSpentSeconds: attempt.timeSpentSeconds,
    released,
    certificateEligible,
    resultVisibility: rr.visibility || 'after_exam_ends',
    publishAt: rr.publishAt || null,
    rules: {
      showScore: rr.showScore !== false,
      showRankAndPercentile: Boolean(rr.showRankAndPercentile),
      showCorrectAnswers: Boolean(rr.showCorrectAnswers),
      showExplanations: Boolean(rr.showExplanations),
      showCandidateResponses: Boolean(rr.showCandidateResponses),
    },
    score: released && rr.showScore !== false ? attempt.score : null,
    rankInfo,
    reviewQuestions,
  };
}

async function listUserResults(userId, query = {}) {
  const now = new Date();
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(25, Math.max(5, parseInt(query.limit, 10) || 10));

  const attempts = await ExamAttempt.find({
    candidate: userId,
    status: { $ne: 'in_progress' },
  })
    .sort({ submittedAt: -1, createdAt: -1 })
    .select('exam organization attemptNumber status submittedAt timeSpentSeconds score')
    .populate('exam', 'title examType status timing resultRules certificate')
    .populate('organization', 'fullName organization.name organization.isBlueTickVerified')
    .lean();

  let passedCount = 0;
  let releasedScoreCount = 0;
  let sumPercentage = 0;
  let bestPercentage = 0;

  const allMapped = attempts.map((att) => {
    const exam = att.exam || {};
    const released = isResultReleased(exam, now);
    const showScore = released && exam.resultRules?.showScore !== false;
    const pct = showScore ? Number(att.score?.percentage ?? 0) : null;
    const passed = showScore ? Boolean(att.score?.passed) : null;
    const outcome = !released ? 'pending' : passed ? 'passed' : 'failed';
    const certEnabled = Boolean(exam.resultRules?.allowCertificate);
    const certCriteria = exam.certificate?.criteria || 'all_submitted';
    const certificateEligible = Boolean(
      released && certEnabled && (certCriteria === 'all_submitted' || att.score?.passed)
    );

    if (showScore) {
      releasedScoreCount += 1;
      sumPercentage += pct;
      if (pct > bestPercentage) bestPercentage = pct;
      if (passed) passedCount += 1;
    }

    return {
      id: att._id.toString(),
      examId: exam._id ? exam._id.toString() : '',
      examTitle: exam.title || 'Exam',
      examType: exam.examType || 'scheduled',
      organization: {
        name: att.organization?.organization?.name || att.organization?.fullName || 'Organization',
        isVerified: Boolean(att.organization?.organization?.isBlueTickVerified),
      },
      attemptNumber: att.attemptNumber || 1,
      status: att.status,
      submittedAt: att.submittedAt,
      timeSpentSeconds: att.timeSpentSeconds || 0,
      released,
      showScore,
      outcome,
      certificateEligible,
      score: showScore ? att.score : null,
    };
  });

  const search = String(query.search || '').trim().toLowerCase();
  const examType = query.examType || 'all';
  const outcomeFilter = query.outcome || 'all';
  const sortMode = query.sort || 'recent';

  let filtered = allMapped.filter((r) => {
    if (examType !== 'all' && r.examType !== examType) return false;
    if (outcomeFilter !== 'all' && r.outcome !== outcomeFilter) return false;
    if (search && !r.examTitle.toLowerCase().includes(search) && !r.organization.name.toLowerCase().includes(search)) {
      return false;
    }
    return true;
  });

  if (sortMode === 'score_desc') {
    filtered = filtered.slice().sort((a, b) => (b.score?.percentage ?? -1) - (a.score?.percentage ?? -1));
  } else if (sortMode === 'score_asc') {
    filtered = filtered.slice().sort((a, b) => (a.score?.percentage ?? 999) - (b.score?.percentage ?? 999));
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  const items = filtered.slice(start, start + limit);

  return {
    results: items,
    stats: {
      totalSubmitted: allMapped.length,
      passedCount,
      avgPercentage: releasedScoreCount > 0 ? Number((sumPercentage / releasedScoreCount).toFixed(1)) : 0,
      bestPercentage: Number(bestPercentage.toFixed(1)),
    },
    pagination: {
      page: safePage,
      limit,
      total,
      totalPages,
    },
  };
}

module.exports = {
  isResultReleased,
  isAttemptExpired,
  gradeAndFinalizeAttempt,
  listAvailableExamsForUser,
  listUserResults,
  getExamPreviewForUser,
  startOrResumeAttempt,
  getAttemptRunnerPayload,
  saveAttemptAnswer,
  recordViolation,
  submitAttempt,
  getAttemptResult,
};
