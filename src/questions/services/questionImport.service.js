const { parse: parseCsvSync } = require('csv-parse/sync');
const env = require('../../config/env');
const ApiError = require('../../utils/ApiError');
const Question = require('../models/Question');
const QuestionImportJob = require('../models/QuestionImportJob');
const { createQuestionSchema } = require('../validators/question.validators');
const { sanitizeHtmlContent, htmlToPlainText } = require('../utils/sanitize');
const {
  normalizeOptionsAndAnswer,
  resolveOrgSyllabusAndNodes,
  validateSharingPayload,
} = require('./question.service');

function normalizeRowFromCsv(raw) {
  const type = String(raw.type || 'mcq_single').trim().toLowerCase();
  const stemHtml = raw.stem || raw.stemHtml || raw.question || '';
  const explanationHtml = raw.explanation || raw.explanationHtml || '';
  const difficulty = String(raw.difficulty || 'medium').trim().toLowerCase();
  const tags = String(raw.tags || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  const marks = raw.marks !== undefined && raw.marks !== '' ? Number(raw.marks) : 1;
  const negativeMarks =
    raw.negativeMarks !== undefined && raw.negativeMarks !== '' ? Number(raw.negativeMarks) : 0;
  const estimatedTimeSeconds =
    raw.estimatedTimeSeconds !== undefined && raw.estimatedTimeSeconds !== ''
      ? Number(raw.estimatedTimeSeconds)
      : 60;

  let options = [];
  let correctAnswer = {};

  if (type === 'mcq_single' || type === 'mcq_multi' || type === 'true_false') {
    const correctRaw = String(raw.correct || raw.correctAnswer || '')
      .toUpperCase()
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const correctSet = new Set(correctRaw);

    if (type === 'true_false' && !raw.optionA && !raw.optionB) {
      const tfCorrect = correctSet.has('TRUE') || correctSet.has('A') || correctSet.has('T');
      options = [
        { key: 'A', textHtml: 'True', isCorrect: tfCorrect },
        { key: 'B', textHtml: 'False', isCorrect: !tfCorrect },
      ];
    } else {
      const letters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
      for (const letter of letters) {
        const val = raw[`option${letter}`] ?? raw[`option_${letter.toLowerCase()}`];
        if (val !== undefined && String(val).trim() !== '') {
          options.push({
            key: letter,
            textHtml: String(val).trim(),
            isCorrect: correctSet.has(letter),
          });
        }
      }
    }
  } else if (type === 'numerical') {
    correctAnswer = {
      numericValue: raw.correct !== undefined && raw.correct !== '' ? Number(raw.correct) : null,
      numericTolerance:
        raw.tolerance !== undefined && raw.tolerance !== '' ? Number(raw.tolerance) : 0,
    };
  } else if (type === 'short_answer') {
    const answers = String(raw.correct || raw.correctAnswer || '')
      .split('|')
      .map((s) => s.trim())
      .filter(Boolean);
    correctAnswer = {
      textAnswers: answers,
      caseSensitive: String(raw.caseSensitive || '').toLowerCase() === 'true',
    };
  }

  return {
    type,
    stemHtml: String(stemHtml),
    options,
    correctAnswer,
    explanationHtml: String(explanationHtml),
    difficulty,
    tags,
    language: String(raw.language || 'en').trim().toLowerCase(),
    marks,
    negativeMarks,
    estimatedTimeSeconds,
  };
}

function normalizeRowFromJson(raw) {
  const type = String(raw.type || 'mcq_single').trim().toLowerCase();
  const options = Array.isArray(raw.options)
    ? raw.options.map((o, idx) =>
        typeof o === 'string'
          ? {
              key: String.fromCharCode(65 + idx),
              textHtml: o,
              isCorrect: Array.isArray(raw.correctKeys)
                ? raw.correctKeys.includes(String.fromCharCode(65 + idx))
                : false,
            }
          : {
              key: o.key || String.fromCharCode(65 + idx),
              textHtml: String(o.textHtml ?? o.text ?? ''),
              isCorrect: Boolean(o.isCorrect),
            }
      )
    : [];

  return {
    type,
    stemHtml: String(raw.stemHtml ?? raw.stem ?? raw.question ?? ''),
    options,
    correctAnswer: raw.correctAnswer || {},
    explanationHtml: String(raw.explanationHtml ?? raw.explanation ?? ''),
    difficulty: String(raw.difficulty || 'medium').trim().toLowerCase(),
    tags: Array.isArray(raw.tags)
      ? raw.tags.map((t) => String(t).trim()).filter(Boolean)
      : [],
    language: String(raw.language || 'en').trim().toLowerCase(),
    marks: raw.marks !== undefined ? Number(raw.marks) : 1,
    negativeMarks: raw.negativeMarks !== undefined ? Number(raw.negativeMarks) : 0,
    estimatedTimeSeconds:
      raw.estimatedTimeSeconds !== undefined ? Number(raw.estimatedTimeSeconds) : 60,
  };
}

function parseImportBuffer(buffer, filename) {
  const text = buffer.toString('utf8').replace(/^\uFEFF/, '').trim();
  if (!text) {
    throw new ApiError(400, 'The uploaded file is empty.');
  }

  const lowerName = String(filename || '').toLowerCase();
  const isJson = lowerName.endsWith('.json') || text.startsWith('[') || text.startsWith('{');

  if (isJson) {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new ApiError(400, 'Invalid JSON syntax in uploaded file.');
    }
    const items = Array.isArray(parsed) ? parsed : Array.isArray(parsed.questions) ? parsed.questions : null;
    if (!items) {
      throw new ApiError(400, 'JSON must be an array of questions or an object with a "questions" array.');
    }
    if (items.length > env.questions.maxImportRows) {
      throw new ApiError(400, `Maximum ${env.questions.maxImportRows} rows per import.`);
    }
    return { format: 'json', rows: items.map(normalizeRowFromJson) };
  }

  let records;
  try {
    records = parseCsvSync(text, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    });
  } catch (err) {
    throw new ApiError(400, `Invalid CSV format: ${err.message}`);
  }

  if (records.length > env.questions.maxImportRows) {
    throw new ApiError(400, `Maximum ${env.questions.maxImportRows} rows per import.`);
  }
  return { format: 'csv', rows: records.map(normalizeRowFromCsv) };
}

async function analyzeImportRows(rows, defaults = {}) {
  const analyzed = [];

  for (let idx = 0; idx < rows.length; idx += 1) {
    const rowNum = idx + 1;
    const candidate = {
      ...rows[idx],
      status: defaults.defaultStatus || 'draft',
    };

    const parsed = createQuestionSchema.safeParse(candidate);
    if (!parsed.success) {
      const firstMsg = parsed.error.issues[0]?.message || 'Validation error';
      analyzed.push({
        row: rowNum,
        status: 'error',
        reason: firstMsg,
        type: candidate.type || '',
        snippet: candidate.stemHtml ? candidate.stemHtml.slice(0, 100) : '',
      });
      continue;
    }

    const stemHtml = sanitizeHtmlContent(parsed.data.stemHtml);
    if (!stemHtml) {
      analyzed.push({
        row: rowNum,
        status: 'error',
        reason: 'Question prompt is empty after sanitization.',
        type: parsed.data.type,
        snippet: '',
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

    analyzed.push({
      row: rowNum,
      status: 'ready',
      reason: 'Ready to import',
      type: parsed.data.type,
      snippet: stemText.slice(0, 120),
      data: parsed.data,
      stemHtml,
      stemText,
      explanationHtml,
      explanationText,
      options,
      correctAnswer,
    });
  }

  return analyzed;
}

async function previewImport({ buffer, filename, defaults = {} }) {
  const { format, rows } = parseImportBuffer(buffer, filename);
  const analyzed = await analyzeImportRows(rows, defaults);

  const summary = {
    format,
    filename,
    totalRows: analyzed.length,
    readyCount: analyzed.filter((r) => r.status === 'ready').length,
    errorCount: analyzed.filter((r) => r.status === 'error').length,
  };

  return {
    summary,
    rows: analyzed.slice(0, 200).map((r) => ({
      row: r.row,
      status: r.status,
      reason: r.reason,
      type: r.type,
      snippet: r.snippet,
    })),
  };
}

async function commitImport({ orgId, buffer, filename, defaults = {} }) {
  const { format, rows } = parseImportBuffer(buffer, filename);
  const analyzed = await analyzeImportRows(rows, defaults);

  const syl = await resolveOrgSyllabusAndNodes(orgId, defaults.syllabus, defaults.syllabusNodes);
  const sharing = await validateSharingPayload(orgId, {
    visibility: defaults.defaultVisibility || 'private',
    publicAfter: defaults.publicAfter || null,
  });

  const job = await QuestionImportJob.create({
    organization: orgId,
    createdBy: orgId,
    format,
    originalFilename: String(filename || 'import').slice(0, 255),
    totalRows: analyzed.length,
    validRows: analyzed.filter((r) => r.status === 'ready').length,
    errorCount: analyzed.filter((r) => r.status === 'error').length,
    status: 'completed',
    rowErrors: [],
  });

  let importedCount = 0;
  const rowErrors = [];

  for (const item of analyzed) {
    if (item.status === 'error') {
      rowErrors.push({ row: item.row, code: 'VALIDATION_ERROR', reason: item.reason });
      continue;
    }

    try {
      await Question.create({
        organization: orgId,
        createdBy: orgId,
        updatedBy: orgId,
        syllabus: syl.syllabus,
        syllabusNodes: syl.nodeObjectIds,
        syllabusTags: syl.syllabusTags,
        questionSet: String(defaults.questionSet || item.data.questionSet || '').trim(),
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
        status: defaults.defaultStatus || 'draft',
        importJob: job._id,
      });
      importedCount += 1;
    } catch (err) {
      rowErrors.push({ row: item.row, code: 'INSERT_ERROR', reason: err.message || 'Save failed' });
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

function generateCsvTemplate() {
  return [
    'type,stem,optionA,optionB,optionC,optionD,correct,tolerance,explanation,difficulty,tags,marks,negativeMarks,estimatedTimeSeconds',
    '"mcq_single","What is the SI unit of force?","Newton","Joule","Watt","Pascal","A","","Force is measured in Newtons (kg·m/s²).","easy","physics,mechanics",1,0.25,45',
    '"mcq_multi","Which of the following are prime numbers?","2","3","4","5","A,B,D","","2, 3, and 5 are prime numbers.","easy","math,number-theory",2,0.5,60',
    '"true_false","Water boils at 100°C at standard atmospheric pressure.","True","False","","","A","","At 1 atm, pure water boils at 100°C.","easy","chemistry",1,0,30',
    '"numerical","Calculate the area of a square with side 5 cm (in cm²).","","","","","25","0.01","Area = side² = 5² = 25 cm².","medium","math,geometry",2,0,60',
    '"short_answer","What is the chemical symbol for Gold?","","","","","Au|AU","","Au comes from Latin Aurum.","easy","chemistry",1,0,30',
  ].join('\n');
}

function generateJsonTemplate() {
  return JSON.stringify(
    {
      questions: [
        {
          type: 'mcq_single',
          stemHtml: '<p>What is the SI unit of force?</p>',
          options: [
            { key: 'A', textHtml: 'Newton', isCorrect: true },
            { key: 'B', textHtml: 'Joule', isCorrect: false },
            { key: 'C', textHtml: 'Watt', isCorrect: false },
            { key: 'D', textHtml: 'Pascal', isCorrect: false },
          ],
          explanationHtml: '<p>Force is measured in Newtons (kg·m/s²).</p>',
          difficulty: 'easy',
          tags: ['physics', 'mechanics'],
          marks: 1,
          negativeMarks: 0.25,
          estimatedTimeSeconds: 45,
        },
        {
          type: 'numerical',
          stemHtml: '<p>Calculate the area of a square with side 5 cm (in cm²).</p>',
          correctAnswer: { numericValue: 25, numericTolerance: 0.01 },
          explanationHtml: '<p>Area = 5² = 25 cm².</p>',
          difficulty: 'medium',
          tags: ['math', 'geometry'],
          marks: 2,
          negativeMarks: 0,
          estimatedTimeSeconds: 60,
        },
      ],
    },
    null,
    2
  );
}

module.exports = {
  parseImportBuffer,
  previewImport,
  commitImport,
  generateCsvTemplate,
  generateJsonTemplate,
};
