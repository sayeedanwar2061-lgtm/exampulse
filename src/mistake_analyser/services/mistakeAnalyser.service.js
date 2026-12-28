const ExamAttempt = require('../../exam_runner/models/ExamAttempt');
const Question = require('../../questions/models/Question');
const { isResultReleased } = require('../../exam_runner/services/examRunner.service');

/**
 * Analyze all released exam attempts for a candidate to identify weak syllabus nodes
 * and build a filterable, paginated list of wrong/skipped questions.
 */
async function getMistakeAnalytics(userId, query = {}) {
  const now = new Date();
  const page = Math.max(1, parseInt(query.page, 10) || 1);
  const limit = Math.min(25, Math.max(5, parseInt(query.limit, 10) || 10));

  const attempts = await ExamAttempt.find({
    candidate: userId,
    status: { $ne: 'in_progress' },
  })
    .sort({ submittedAt: -1, createdAt: -1 })
    .select('exam submittedAt attemptNumber responses')
    .populate('exam', 'title examType status timing resultRules syllabusTags')
    .lean();

  let eligibleAttempts = attempts.filter((att) => {
    const exam = att.exam;
    if (!exam) return false;
    if (!isResultReleased(exam, now)) return false;
    if (exam.resultRules?.allowMistakeAnalyser === false) return false;
    if (exam.resultRules?.showCorrectAnswers === false) return false;
    return true;
  });

  const examTypeFilter = String(query.examType || 'all');
  if (examTypeFilter !== 'all') {
    eligibleAttempts = eligibleAttempts.filter((att) => att.exam?.examType === examTypeFilter);
  }

  const range = String(query.range || 'all');
  if (['6m', '3m', '2m', '1m'].includes(range)) {
    const months = Number(range.replace('m', ''));
    const cutoff = new Date(now);
    cutoff.setMonth(cutoff.getMonth() - months);
    eligibleAttempts = eligibleAttempts.filter(
      (att) => att.submittedAt && new Date(att.submittedAt) >= cutoff
    );
  } else if (range === 'last_10') {
    eligibleAttempts = eligibleAttempts.slice(0, 10);
  } else if (range === 'last_5') {
    eligibleAttempts = eligibleAttempts.slice(0, 5);
  }

  const qIdSet = new Set();
  for (const att of eligibleAttempts) {
    for (const resp of att.responses || []) {
      if (resp.question) qIdSet.add(resp.question.toString());
    }
  }

  const qDocs =
    qIdSet.size > 0
      ? await Question.find({ _id: { $in: Array.from(qIdSet) } })
          .select(
            '_id type difficulty stemHtml stemText options correctAnswer explanationHtml syllabusTags pyq'
          )
          .lean()
      : [];
  const qMap = new Map(qDocs.map((q) => [q._id.toString(), q]));

  let totalQuestionsFaced = 0;
  let correctCount = 0;
  let wrongCount = 0;
  let unattemptedCount = 0;
  let totalMarksPossible = 0;
  let totalMarksObtained = 0;
  let negativeMarksLost = 0;

  const nodeMap = new Map();
  const diffMap = new Map([
    ['easy', { difficulty: 'easy', faced: 0, correct: 0, wrong: 0, unattempted: 0, marksLost: 0 }],
    ['medium', { difficulty: 'medium', faced: 0, correct: 0, wrong: 0, unattempted: 0, marksLost: 0 }],
    ['hard', { difficulty: 'hard', faced: 0, correct: 0, wrong: 0, unattempted: 0, marksLost: 0 }],
  ]);

  const examOptionsMap = new Map();
  const allMistakes = [];

  for (const att of eligibleAttempts) {
    const exam = att.exam;
    const examId = exam._id.toString();
    if (!examOptionsMap.has(examId)) {
      examOptionsMap.set(examId, { id: examId, title: exam.title });
    }
    const showExplanations = exam.resultRules?.showExplanations !== false;

    for (const resp of att.responses || []) {
      const qId = resp.question ? resp.question.toString() : '';
      const q = qMap.get(qId);
      const maxMarks = Number(resp.marks ?? 1);
      const awarded = Number(resp.marksAwarded ?? 0);
      const marksLost = Math.max(0, Number((maxMarks - awarded).toFixed(2)));
      const diff = q?.difficulty || 'medium';

      // Prefer syllabusTags snapshotted on attempt response; fall back to Question / Exam tags
      const rawTags =
        Array.isArray(resp.syllabusTags) && resp.syllabusTags.length > 0
          ? resp.syllabusTags
          : Array.isArray(q?.syllabusTags) && q.syllabusTags.length > 0
          ? q.syllabusTags
          : Array.isArray(exam.syllabusTags) && exam.syllabusTags.length > 0
          ? exam.syllabusTags
          : ['General / Untagged'];
      const tags = Array.from(new Set(rawTags.map((t) => String(t || '').trim()).filter(Boolean)));
      if (tags.length === 0) tags.push('General / Untagged');

      totalQuestionsFaced += 1;
      totalMarksPossible += maxMarks;
      totalMarksObtained += awarded;

      const isCorrect = resp.isCorrect === true;
      const isWrong = resp.isCorrect === false;
      const isUnattempted = resp.isCorrect === null || resp.isCorrect === undefined;

      if (isCorrect) correctCount += 1;
      else if (isWrong) {
        wrongCount += 1;
        if (awarded < 0) negativeMarksLost += Math.abs(awarded);
      } else {
        unattemptedCount += 1;
      }

      // Difficulty aggregation
      const dStat = diffMap.get(diff) || diffMap.get('medium');
      dStat.faced += 1;
      if (isCorrect) dStat.correct += 1;
      else if (isWrong) {
        dStat.wrong += 1;
        dStat.marksLost = Number((dStat.marksLost + marksLost).toFixed(2));
      } else {
        dStat.unattempted += 1;
        dStat.marksLost = Number((dStat.marksLost + marksLost).toFixed(2));
      }

      // Aggregate by specific leaf syllabus node (avoids repeating identical parent/root rows)
      const leafNode = tags[tags.length - 1];
      const parentPath = tags.length > 1 ? tags.slice(0, -1).join(' › ') : '';
      const leafKey = `${parentPath}::${leafNode}`;
      if (!nodeMap.has(leafKey)) {
        nodeMap.set(leafKey, {
          node: leafNode,
          parentPath,
          faced: 0,
          correct: 0,
          wrong: 0,
          unattempted: 0,
          marksLost: 0,
        });
      }
      const nStat = nodeMap.get(leafKey);
      nStat.faced += 1;
      if (isCorrect) nStat.correct += 1;
      else if (isWrong) {
        nStat.wrong += 1;
        nStat.marksLost = Number((nStat.marksLost + marksLost).toFixed(2));
      } else {
        nStat.unattempted += 1;
        nStat.marksLost = Number((nStat.marksLost + marksLost).toFixed(2));
      }

      // Collect wrong & unattempted items for the Mistake Explorer
      if (isWrong || isUnattempted) {
        allMistakes.push({
          attemptId: att._id.toString(),
          attemptNumber: att.attemptNumber || 1,
          submittedAt: att.submittedAt,
          examId,
          examTitle: exam.title,
          questionId: qId,
          type: q?.type || 'mcq_single',
          difficulty: diff,
          isPyq: Boolean(q?.pyq?.isPyq),
          pyqLabel: q?.pyq?.isPyq
            ? `${q.pyq.examName || ''} ${q.pyq.year || ''} ${q.pyq.session || ''}`.trim()
            : '',
          syllabusTags: tags,
          stemHtml: q?.stemHtml || '<p>Question unavailable</p>',
          stemText: q?.stemText || '',
          options: (q?.options || []).map((o) => ({
            key: o.key,
            textHtml: o.textHtml,
            isCorrect: Boolean(o.isCorrect),
          })),
          correctAnswer: q?.correctAnswer || {},
          explanationHtml: showExplanations ? q?.explanationHtml || '' : '',
          mistakeType: isWrong ? 'wrong' : 'unattempted',
          selectedOptionKeys: resp.selectedOptionKeys || [],
          numericAnswer: resp.numericAnswer ?? null,
          textAnswer: resp.textAnswer || '',
          marks: maxMarks,
          negativeMarks: Number(resp.negativeMarks ?? 0),
          marksAwarded: awarded,
          marksLost,
          timeSpentSeconds: Number(resp.timeSpentSeconds || 0),
        });
      }
    }
  }

  const overallAccuracy =
    totalQuestionsFaced > 0 ? Number(((correctCount / totalQuestionsFaced) * 100).toFixed(1)) : 0;
  const totalMarksLost = Math.max(0, Number((totalMarksPossible - totalMarksObtained).toFixed(2)));

  // Weakest leaf syllabus nodes sorted by lowest accuracy, then highest marksLost
  const nodeStats = Array.from(nodeMap.values())
    .map((n) => {
      const accuracy = n.faced > 0 ? Number(((n.correct / n.faced) * 100).toFixed(1)) : 0;
      const status = accuracy < 50 ? 'weak' : accuracy < 75 ? 'average' : 'strong';
      return { ...n, accuracy, status };
    })
    .sort((a, b) => a.accuracy - b.accuracy || b.marksLost - a.marksLost || b.faced - a.faced);

  // Group leaf nodes by parent path (Subject / Syllabus) for the Tree View
  const groupMap = new Map();
  for (const n of nodeStats) {
    const gKey = n.parentPath || 'General';
    if (!groupMap.has(gKey)) {
      groupMap.set(gKey, {
        group: gKey,
        faced: 0,
        correct: 0,
        wrong: 0,
        unattempted: 0,
        marksLost: 0,
        children: [],
      });
    }
    const g = groupMap.get(gKey);
    g.faced += n.faced;
    g.correct += n.correct;
    g.wrong += n.wrong;
    g.unattempted += n.unattempted;
    g.marksLost = Number((g.marksLost + n.marksLost).toFixed(2));
    g.children.push(n);
  }
  const nodeGroups = Array.from(groupMap.values())
    .map((g) => {
      const accuracy = g.faced > 0 ? Number(((g.correct / g.faced) * 100).toFixed(1)) : 0;
      const status = accuracy < 50 ? 'weak' : accuracy < 75 ? 'average' : 'strong';
      return { ...g, accuracy, status };
    })
    .sort((a, b) => a.accuracy - b.accuracy || b.marksLost - a.marksLost);

  const difficultyStats = Array.from(diffMap.values()).map((d) => ({
    ...d,
    accuracy: d.faced > 0 ? Number(((d.correct / d.faced) * 100).toFixed(1)) : 0,
  }));

  // Apply Filters to Mistakes Explorer
  const search = String(query.search || '').trim().toLowerCase();
  const examFilter = query.examId || 'all';
  const nodeFilter = query.node || 'all';
  const mistakeTypeFilter = query.mistakeType || 'all';
  const diffFilter = query.difficulty || 'all';
  const qTypeFilter = query.questionType || 'all';
  const speedFilter = query.timeBehavior || 'all';
  const pyqFilter = query.pyqOnly || 'all';
  const sortMode = query.sort || 'recent';

  let filtered = allMistakes.filter((m) => {
    if (examFilter !== 'all' && m.examId !== examFilter) return false;
    if (nodeFilter !== 'all' && !m.syllabusTags.includes(nodeFilter)) return false;
    if (mistakeTypeFilter !== 'all' && m.mistakeType !== mistakeTypeFilter) return false;
    if (diffFilter !== 'all' && m.difficulty !== diffFilter) return false;
    if (qTypeFilter !== 'all' && m.type !== qTypeFilter) return false;
    if (pyqFilter === 'pyq' && !m.isPyq) return false;
    if (pyqFilter === 'non_pyq' && m.isPyq) return false;
    if (speedFilter === 'rushed' && !(m.timeSpentSeconds > 0 && m.timeSpentSeconds < 15)) return false;
    if (speedFilter === 'normal' && !(m.timeSpentSeconds >= 15 && m.timeSpentSeconds <= 90)) return false;
    if (speedFilter === 'overthinking' && !(m.timeSpentSeconds > 90)) return false;
    if (search) {
      const hay = `${m.stemText} ${m.examTitle} ${m.syllabusTags.join(' ')} ${m.pyqLabel}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  if (sortMode === 'marks_lost') {
    filtered = filtered.slice().sort((a, b) => b.marksLost - a.marksLost);
  } else if (sortMode === 'time_spent') {
    filtered = filtered.slice().sort((a, b) => b.timeSpentSeconds - a.timeSpentSeconds);
  } else if (sortMode === 'time_asc') {
    filtered = filtered.slice().sort((a, b) => a.timeSpentSeconds - b.timeSpentSeconds);
  }

  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  const mistakes = filtered.slice(start, start + limit);

  return {
    summary: {
      attemptsAnalyzed: eligibleAttempts.length,
      totalQuestionsFaced,
      correctCount,
      wrongCount,
      unattemptedCount,
      overallAccuracy,
      totalMarksLost,
      negativeMarksLost: Number(negativeMarksLost.toFixed(2)),
      weakNodesCount: nodeStats.filter((n) => n.status === 'weak').length,
    },
    nodeStats,
    nodeGroups,
    difficultyStats,
    filterOptions: {
      exams: Array.from(examOptionsMap.values()),
      nodes: Array.from(new Set(nodeStats.map((n) => n.node))),
    },
    mistakes,
    pagination: {
      page: safePage,
      limit,
      total,
      totalPages,
    },
  };
}

module.exports = {
  getMistakeAnalytics,
};
