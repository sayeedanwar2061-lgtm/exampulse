const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');
const Syllabus = require('../../syllabus/models/Syllabus');
const SyllabusNode = require('../../syllabus/models/SyllabusNode');
const Question = require('../models/Question');
const QuestionImportJob = require('../models/QuestionImportJob');
const { createQuestionSchema } = require('../validators/question.validators');
const { sanitizeHtmlContent, htmlToPlainText } = require('../utils/sanitize');
const { normalizeOptionsAndAnswer, validateSharingPayload } = require('./question.service');

/**
 * Find the first balanced JSON object or array in a string, respecting JSON string literals.
 */
function findBalancedJsonSubstring(text) {
  const startObj = text.indexOf('{');
  const startArr = text.indexOf('[');
  let start = -1;

  if (startObj !== -1 && startArr !== -1) {
    start = Math.min(startObj, startArr);
  } else {
    start = Math.max(startObj, startArr);
  }

  if (start === -1) return null;

  const openChar = text[start];
  const closeChar = openChar === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === openChar) {
      depth += 1;
    } else if (ch === closeChar) {
      depth -= 1;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }

  return null;
}

/**
 * Repairs common AI JSON glitches (trailing commas, unescaped double quotes inside HTML strings).
 */
function tryParseWithRepair(jsonStr) {
  try {
    return JSON.parse(jsonStr);
  } catch {
    const noTrailing = jsonStr.replace(/,\s*([\]}])/g, '$1');
    try {
      return JSON.parse(noTrailing);
    } catch {
      let out = '';
      let inString = false;
      let escaped = false;
      for (let i = 0; i < noTrailing.length; i += 1) {
        const ch = noTrailing[i];
        if (escaped) {
          out += ch;
          escaped = false;
          continue;
        }
        if (ch === '\\') {
          out += ch;
          escaped = true;
          continue;
        }
        if (ch === '"') {
          if (!inString) {
            inString = true;
            out += ch;
          } else {
            let j = i + 1;
            while (j < noTrailing.length && /\s/.test(noTrailing[j])) j += 1;
            const next = noTrailing[j];
            if (next === ':' || next === ',' || next === '}' || next === ']' || j >= noTrailing.length) {
              inString = false;
              out += ch;
            } else {
              out += '\\"';
            }
          }
        } else {
          out += ch;
        }
      }
      return JSON.parse(out);
    }
  }
}

/**
 * Safely extract a JSON array of questions from raw AI text (supports markdown fences,
 * surrounding prose, prompt+response pastes, and minor AI JSON quote glitches).
 */
function extractJsonFromAiResponse(rawText) {
  const cleaned = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .trim();

  if (!cleaned) {
    throw new ApiError(400, 'Paste the AI JSON response first.');
  }

  const candidates = [];

  // 1. Check from the last `"questions"` block (handles prompt+response pasted together)
  const lastQIdx = cleaned.lastIndexOf('"questions"');
  if (lastQIdx !== -1) {
    const braceStart = cleaned.lastIndexOf('{', lastQIdx);
    const braceEnd = cleaned.lastIndexOf('}');
    if (braceStart !== -1 && braceEnd > braceStart) {
      candidates.push(cleaned.slice(braceStart, braceEnd + 1));
    }
  }

  // 2. Extract any markdown fenced code blocks (last-to-first)
  const fenceRegex = /```(?:json)?\s*([\s\S]*?)```/gi;
  const fenced = [];
  let match;
  while ((match = fenceRegex.exec(cleaned)) !== null) {
    if (match[1] && match[1].trim()) {
      fenced.push(match[1].trim());
    }
  }
  for (let i = fenced.length - 1; i >= 0; i -= 1) {
    candidates.push(fenced[i]);
  }

  // 3. Fallback to raw cleaned text and balanced JSON extraction
  candidates.push(cleaned);
  const balanced = findBalancedJsonSubstring(cleaned);
  if (balanced) {
    candidates.push(balanced);
  }

  let parsed = null;
  for (const candidate of candidates) {
    try {
      const attempt = tryParseWithRepair(candidate);
      const arr = Array.isArray(attempt) ? attempt : attempt && (attempt.questions || attempt.items);
      if (Array.isArray(arr) && arr.length > 0) {
        const isPlaceholder =
          arr.length === 1 && String(arr[0]?.syllabusNodeId || '').includes('<exact syllabusNodeId');
        if (!isPlaceholder) {
          parsed = attempt;
          break;
        }
        if (!parsed) parsed = attempt;
      }
    } catch {
      const innerBalanced = findBalancedJsonSubstring(candidate);
      if (innerBalanced && innerBalanced !== candidate) {
        try {
          parsed = tryParseWithRepair(innerBalanced);
          break;
        } catch {
          // continue trying remaining candidates
        }
      }
    }
  }

  if (!parsed) {
    throw new ApiError(
      400,
      'Could not find valid JSON in the AI response. Make sure the AI returned a JSON object with a "questions" array.'
    );
  }

  const items = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.questions)
      ? parsed.questions
      : Array.isArray(parsed.items)
        ? parsed.items
        : null;

  if (!items || items.length === 0) {
    throw new ApiError(400, 'The AI JSON response must contain a non-empty "questions" array.');
  }

  const maxRows = (env.questions && env.questions.maxImportRows) || 500;
  if (items.length > maxRows) {
    throw new ApiError(400, `Maximum ${maxRows} questions can be imported at once.`);
  }

  return items;
}

function normalizeAiQuestionItem(raw = {}, defaults = {}) {
  const type = String(raw.type || 'mcq_single').trim().toLowerCase();
  const stemHtml = String(raw.stemHtml ?? raw.stem ?? raw.question ?? raw.prompt ?? '');
  const explanationHtml = String(raw.explanationHtml ?? raw.explanation ?? '');

  const rawDifficulty = String(raw.difficulty || 'medium').trim().toLowerCase();
  const difficulty = ['easy', 'medium', 'hard'].includes(rawDifficulty) ? rawDifficulty : 'medium';

  let tags = [];
  if (Array.isArray(raw.tags)) {
    tags = raw.tags.map((t) => String(t).trim()).filter(Boolean);
  } else if (typeof raw.tags === 'string') {
    tags = raw.tags.split(',').map((t) => t.trim()).filter(Boolean);
  }

  const marks =
    raw.marks !== undefined && raw.marks !== null && raw.marks !== ''
      ? Number(raw.marks)
      : Number(defaults.defaultMarks ?? 1);
  const negativeMarks =
    raw.negativeMarks !== undefined && raw.negativeMarks !== null && raw.negativeMarks !== ''
      ? Number(raw.negativeMarks)
      : Number(defaults.defaultNegativeMarks ?? 0);
  const estimatedTimeSeconds =
    raw.estimatedTimeSeconds !== undefined && raw.estimatedTimeSeconds !== null && raw.estimatedTimeSeconds !== ''
      ? Number(raw.estimatedTimeSeconds)
      : 60;

  let options = [];
  if (Array.isArray(raw.options)) {
    const correctKeysSet = new Set(
      Array.isArray(raw.correctKeys)
        ? raw.correctKeys.map((k) => String(k).trim().toUpperCase())
        : raw.correctKey
          ? [String(raw.correctKey).trim().toUpperCase()]
          : []
    );

    options = raw.options.map((o, idx) => {
      const fallbackKey = String.fromCharCode(65 + idx);
      if (typeof o === 'string') {
        return {
          key: fallbackKey,
          textHtml: o,
          isCorrect: correctKeysSet.has(fallbackKey),
        };
      }
      const key = String(o.key || fallbackKey).trim().toUpperCase();
      return {
        key,
        textHtml: String(o.textHtml ?? o.text ?? ''),
        isCorrect: o.isCorrect !== undefined ? Boolean(o.isCorrect) : correctKeysSet.has(key),
      };
    });
  } else if (type === 'true_false') {
    const ans = String(raw.correct ?? raw.answer ?? raw.correctAnswer ?? 'true')
      .trim()
      .toLowerCase();
    const isTrue = ans === 'true' || ans === 'a' || ans === 't' || ans === '1';
    options = [
      { key: 'A', textHtml: 'True', isCorrect: isTrue },
      { key: 'B', textHtml: 'False', isCorrect: !isTrue },
    ];
  }

  let correctAnswer = {};
  if (type === 'numerical') {
    const src = raw.correctAnswer && typeof raw.correctAnswer === 'object' ? raw.correctAnswer : {};
    const numericValue =
      src.numericValue !== undefined
        ? src.numericValue
        : raw.numericValue !== undefined
          ? raw.numericValue
          : raw.answer ?? raw.correct ?? null;
    const numericTolerance =
      src.numericTolerance !== undefined
        ? Number(src.numericTolerance)
        : Number(raw.numericTolerance ?? raw.tolerance ?? 0);
    correctAnswer = {
      numericValue,
      numericTolerance: Number.isFinite(numericTolerance) ? numericTolerance : 0,
    };
  } else if (type === 'short_answer') {
    const src = raw.correctAnswer && typeof raw.correctAnswer === 'object' ? raw.correctAnswer : {};
    let textAnswers = [];
    if (Array.isArray(src.textAnswers)) {
      textAnswers = src.textAnswers.map((t) => String(t).trim()).filter(Boolean);
    } else if (Array.isArray(raw.textAnswers)) {
      textAnswers = raw.textAnswers.map((t) => String(t).trim()).filter(Boolean);
    } else if (Array.isArray(raw.answer)) {
      textAnswers = raw.answer.map((t) => String(t).trim()).filter(Boolean);
    } else if (typeof raw.answer === 'string' && raw.answer.trim()) {
      textAnswers = [raw.answer.trim()];
    }
    correctAnswer = {
      textAnswers,
      caseSensitive: Boolean(src.caseSensitive ?? raw.caseSensitive ?? false),
    };
  }

  const rawPyq = raw.pyq && typeof raw.pyq === 'object' ? raw.pyq : {};
  const defPyq = defaults.pyq && typeof defaults.pyq === 'object' ? defaults.pyq : {};
  const pyqIsPyq =
    rawPyq.isPyq !== undefined
      ? Boolean(rawPyq.isPyq)
      : raw.isPyq !== undefined
      ? Boolean(raw.isPyq)
      : Boolean(defPyq.isPyq);
  const pyqExamName = String(rawPyq.examName ?? raw.pyqExam ?? defPyq.examName ?? '').trim();
  const rawYr = rawPyq.year ?? raw.pyqYear ?? defPyq.year ?? null;
  const pyqYear = rawYr !== null && rawYr !== '' && Number.isFinite(Number(rawYr)) ? Number(rawYr) : null;
  const pyqSession = String(rawPyq.session ?? raw.pyqSession ?? defPyq.session ?? '').trim();

  return {
    candidate: {
      type,
      stemHtml,
      options,
      correctAnswer,
      explanationHtml,
      difficulty,
      tags,
      pyq: {
        isPyq: pyqIsPyq,
        examName: pyqIsPyq ? pyqExamName : '',
        year: pyqIsPyq ? pyqYear : null,
        session: pyqIsPyq ? pyqSession : '',
      },
      language: String(raw.language || 'en').trim().toLowerCase(),
      marks: Number.isFinite(marks) ? marks : 1,
      negativeMarks: Number.isFinite(negativeMarks) ? negativeMarks : 0,
      estimatedTimeSeconds: Number.isFinite(estimatedTimeSeconds) ? estimatedTimeSeconds : 60,
      status: defaults.defaultStatus || 'active',
    },
    syllabusNodeId: String(raw.syllabusNodeId ?? raw.nodeId ?? '').trim(),
    chapterTitle: String(raw.chapterTitle ?? raw.chapter ?? raw.topic ?? '').trim(),
  };
}

function buildSyllabusNodeLookup(nodes = []) {
  const byObjectId = new Map();
  const byNodeId = new Map();
  const byTitleLower = new Map();

  for (const node of nodes) {
    byObjectId.set(node._id.toString(), node);
    if (node.nodeId) {
      byNodeId.set(String(node.nodeId).trim(), node);
    }
    if (node.title) {
      const key = node.title.trim().toLowerCase();
      if (!byTitleLower.has(key)) {
        byTitleLower.set(key, node);
      }
    }
  }

  return { byObjectId, byNodeId, byTitleLower };
}

function resolveMatchedNodeWithAncestors(syllabusDoc, nodeLookup, { syllabusNodeId, chapterTitle }) {
  if (!syllabusDoc) {
    return {
      nodeObjectIds: [],
      syllabusTags: [],
      matchedTitle: chapterTitle || '',
    };
  }

  const tagsSet = new Set();
  if (syllabusDoc.title && syllabusDoc.title.trim()) {
    tagsSet.add(syllabusDoc.title.trim());
  }

  let matched = null;
  if (syllabusNodeId) {
    matched =
      nodeLookup.byNodeId.get(syllabusNodeId) ||
      nodeLookup.byObjectId.get(syllabusNodeId) ||
      null;
  }
  if (!matched && chapterTitle) {
    matched = nodeLookup.byTitleLower.get(chapterTitle.toLowerCase()) || null;
  }

  if (!matched) {
    return {
      nodeObjectIds: [],
      syllabusTags: Array.from(tagsSet),
      matchedTitle: chapterTitle || '',
    };
  }

  // Collect matched node + all parent/ancestor nodes in root -> leaf order
  const chain = [];
  const visited = new Set();
  let cursor = matched;
  while (cursor && !visited.has(cursor._id.toString())) {
    visited.add(cursor._id.toString());
    chain.push(cursor);
    cursor = cursor.parent ? nodeLookup.byObjectId.get(cursor.parent.toString()) : null;
  }
  chain.reverse();

  const nodeObjectIds = [];
  for (const node of chain) {
    nodeObjectIds.push(node._id);
    if (node.title && node.title.trim()) {
      tagsSet.add(node.title.trim());
    }
  }

  return {
    nodeObjectIds,
    syllabusTags: Array.from(tagsSet),
    matchedTitle: matched.title || chapterTitle || '',
  };
}

async function analyzeAiQuestions({ orgId, rawResponse, syllabusId = null, defaults = {} }) {
  const rawItems = extractJsonFromAiResponse(rawResponse);

  let syllabusDoc = null;
  let nodeLookup = buildSyllabusNodeLookup([]);

  if (syllabusId) {
    syllabusDoc = await Syllabus.findOne({
      _id: syllabusId,
      ownerType: 'organization',
      organization: orgId,
    })
      .select('_id title')
      .lean();

    if (!syllabusDoc) {
      throw new ApiError(404, 'Selected syllabus not found in your organization.', {
        code: 'SYLLABUS_NOT_FOUND',
      });
    }

    const nodes = await SyllabusNode.find({ syllabus: syllabusDoc._id })
      .select('_id nodeId parent title')
      .lean();
    nodeLookup = buildSyllabusNodeLookup(nodes);
  }

  const rows = [];

  for (let idx = 0; idx < rawItems.length; idx += 1) {
    const index = idx + 1;
    const raw = rawItems[idx];

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      rows.push({
        index,
        status: 'error',
        reason: 'Each item must be a JSON object.',
        type: '',
        chapter: '',
        snippet: '',
        syllabusTags: [],
      });
      continue;
    }

    const { candidate, syllabusNodeId, chapterTitle } = normalizeAiQuestionItem(raw, defaults);
    const resolvedSyl = resolveMatchedNodeWithAncestors(syllabusDoc, nodeLookup, {
      syllabusNodeId,
      chapterTitle,
    });

    const parsed = createQuestionSchema.safeParse(candidate);
    if (!parsed.success) {
      const firstMsg = parsed.error.issues[0]?.message || 'Validation error';
      rows.push({
        index,
        status: 'error',
        reason: firstMsg,
        type: candidate.type || '',
        chapter: resolvedSyl.matchedTitle || chapterTitle || '',
        snippet: htmlToPlainText(candidate.stemHtml || '').slice(0, 110),
        syllabusTags: resolvedSyl.syllabusTags,
      });
      continue;
    }

    const stemHtml = sanitizeHtmlContent(parsed.data.stemHtml);
    if (!stemHtml) {
      rows.push({
        index,
        status: 'error',
        reason: 'Question prompt is empty after sanitization.',
        type: parsed.data.type,
        chapter: resolvedSyl.matchedTitle || chapterTitle || '',
        snippet: '',
        syllabusTags: resolvedSyl.syllabusTags,
      });
      continue;
    }

    const stemText = htmlToPlainText(stemHtml) || '(Media question)';
    const explanationHtml = sanitizeHtmlContent(parsed.data.explanationHtml || '');
    const explanationText = htmlToPlainText(explanationHtml);
    const { options, correctAnswer } = normalizeOptionsAndAnswer(
      parsed.data.type,
      parsed.data.options,
      parsed.data.correctAnswer
    );

    rows.push({
      index,
      status: 'ready',
      reason: 'Ready to import',
      type: parsed.data.type,
      chapter: resolvedSyl.matchedTitle || chapterTitle || (syllabusDoc ? syllabusDoc.title : 'General'),
      snippet: stemText.slice(0, 120),
      syllabusNodeIds: resolvedSyl.nodeObjectIds,
      syllabusTags: resolvedSyl.syllabusTags,
      data: parsed.data,
      stemHtml,
      stemText,
      explanationHtml,
      explanationText,
      options,
      correctAnswer,
    });
  }

  return {
    syllabusId: syllabusDoc ? syllabusDoc._id : null,
    summary: {
      total: rows.length,
      readyCount: rows.filter((r) => r.status === 'ready').length,
      errorCount: rows.filter((r) => r.status === 'error').length,
    },
    rows,
  };
}

async function commitAiQuestions({
  orgId,
  rawResponse,
  syllabusId = null,
  defaults = {},
  questionSet = '',
  sharingInput = {},
  selectedIndices = null,
}) {
  const analysis = await analyzeAiQuestions({ orgId, rawResponse, syllabusId, defaults });
  const sharing = await validateSharingPayload(orgId, sharingInput || {});

  const selectedSet =
    Array.isArray(selectedIndices) && selectedIndices.length > 0
      ? new Set(selectedIndices.map((n) => Number(n)))
      : null;

  const job = await QuestionImportJob.create({
    organization: orgId,
    createdBy: orgId,
    format: 'json',
    originalFilename: 'ai-generated-import.json',
    totalRows: analysis.summary.total,
    validRows: analysis.summary.readyCount,
    errorCount: analysis.summary.errorCount,
    status: 'completed',
    rowErrors: [],
  });

  let importedCount = 0;
  const rowErrors = [];

  for (const item of analysis.rows) {
    if (item.status !== 'ready') {
      rowErrors.push({ row: item.index, code: 'VALIDATION_ERROR', reason: item.reason });
      continue;
    }

    if (selectedSet && !selectedSet.has(item.index)) {
      continue;
    }

    try {
      await Question.create({
        organization: orgId,
        createdBy: orgId,
        updatedBy: orgId,
        syllabus: analysis.syllabusId,
        syllabusNodes: item.syllabusNodeIds || [],
        syllabusTags: item.syllabusTags || [],
        questionSet: String(questionSet || item.data.questionSet || '').trim(),
        pyq: {
          isPyq: Boolean(item.data.pyq?.isPyq),
          examName: item.data.pyq?.isPyq ? String(item.data.pyq.examName || '').trim() : '',
          year: item.data.pyq?.isPyq && item.data.pyq.year ? Number(item.data.pyq.year) : null,
          session: item.data.pyq?.isPyq ? String(item.data.pyq.session || '').trim() : '',
        },
        type: item.data.type,
        difficulty: item.data.difficulty || 'medium',
        tags: item.data.tags || [],
        language: item.data.language || 'en',
        marks: item.data.marks ?? 1,
        negativeMarks: item.data.negativeMarks ?? 0,
        estimatedTimeSeconds: item.data.estimatedTimeSeconds ?? 60,
        stemHtml: item.stemHtml,
        stemText: item.stemText,
        options: item.options,
        correctAnswer: item.correctAnswer,
        explanationHtml: item.explanationHtml || '',
        explanationText: item.explanationText || '',
        sharing: {
          ...sharing,
          examLocks: [],
        },
        status: defaults.defaultStatus || 'active',
        importJob: job._id,
      });
      importedCount += 1;
    } catch (err) {
      rowErrors.push({
        row: item.index,
        code: 'INSERT_ERROR',
        reason: err.message || 'Save failed',
      });
    }
  }

  job.importedCount = importedCount;
  job.rowErrors = rowErrors.slice(0, 200);
  await job.save();

  return {
    jobId: job._id.toString(),
    totalRows: job.totalRows,
    importedCount: job.importedCount,
    errorCount: job.errorCount,
    rowErrors: job.rowErrors,
  };
}

module.exports = {
  extractJsonFromAiResponse,
  analyzeAiQuestions,
  commitAiQuestions,
};
