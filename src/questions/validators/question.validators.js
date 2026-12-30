const { z } = require('zod');
const {
  QUESTION_TYPES,
  QUESTION_DIFFICULTIES,
  QUESTION_STATUSES,
  SHARING_VISIBILITIES,
} = require('../models/Question');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const objectIdSchema = z.string().trim().regex(objectIdRegex, 'Invalid ID format.');

const optionInputSchema = z.object({
  key: z.string().trim().min(1).max(4).optional(),
  textHtml: z.string().trim().min(1, 'Option text is required.').max(10000),
  isCorrect: z.boolean().default(false),
});

const sharingInputSchema = z
  .object({
    visibility: z.enum(SHARING_VISIBILITIES).default('private'),
    allowClone: z.boolean().default(true),
    publicAfter: z.union([z.string().trim(), z.date(), z.null()]).optional().default(null),
  })
  .superRefine((val, ctx) => {
    if (val.visibility === 'private_until_exam' && val.publicAfter) {
      const dt = new Date(val.publicAfter);
      if (Number.isNaN(dt.getTime())) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['publicAfter'],
          message: 'Invalid auto-public date/time.',
        });
      }
    }
  });

const correctAnswerInputSchema = z.object({
  numericValue: z.union([z.number(), z.string().trim(), z.null()]).optional().default(null),
  numericTolerance: z.coerce.number().min(0).max(100000).default(0),
  textAnswers: z.array(z.string().trim().min(1).max(300)).max(20).default([]),
  caseSensitive: z.boolean().default(false),
});

function validateQuestionStructure(data, ctx) {
  if (data.type === 'mcq_single' || data.type === 'mcq_multi') {
    const opts = data.options || [];
    if (opts.length < 2) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'Provide at least 2 options.',
      });
      return;
    }
    if (opts.length > 8) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'Maximum 8 options are allowed.',
      });
      return;
    }
    const correctCount = opts.filter((o) => Boolean(o.isCorrect)).length;
    if (data.type === 'mcq_single' && correctCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'Single-choice MCQ must have exactly 1 correct option.',
      });
    }
    if (data.type === 'mcq_multi' && correctCount < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'Multi-select MCQ must have at least 1 correct option.',
      });
    }
  } else if (data.type === 'true_false') {
    const opts = data.options || [];
    const correctCount = opts.filter((o) => Boolean(o.isCorrect)).length;
    if (opts.length !== 2 || correctCount !== 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['options'],
        message: 'True/False question must have 2 options with exactly 1 correct.',
      });
    }
  } else if (data.type === 'numerical') {
    const raw = data.correctAnswer ? data.correctAnswer.numericValue : null;
    const parsed = raw === '' || raw === null || raw === undefined ? Number.NaN : Number(raw);
    if (!Number.isFinite(parsed)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['correctAnswer', 'numericValue'],
        message: 'A valid numeric answer is required.',
      });
    }
  } else if (data.type === 'short_answer') {
    const answers = (data.correctAnswer && data.correctAnswer.textAnswers) || [];
    if (answers.length < 1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['correctAnswer', 'textAnswers'],
        message: 'Provide at least 1 accepted short answer.',
      });
    }
  }
}

const baseQuestionSchema = z.object({
  type: z.enum(QUESTION_TYPES),
  stemHtml: z.string().trim().min(1, 'Question prompt is required.').max(30000),
  options: z.array(optionInputSchema).max(8).default([]),
  correctAnswer: correctAnswerInputSchema.default({}),
  explanationHtml: z.string().trim().max(30000).optional().default(''),
  globalExam: z.union([objectIdSchema, z.literal(''), z.null()]).optional().default(null),
  syllabus: z.union([objectIdSchema, z.literal(''), z.null()]).optional().default(null),
  questionSet: z.string().trim().max(100).optional().default(''),
  pyq: z
    .object({
      isPyq: z.boolean().default(false),
      examName: z.string().trim().max(100).optional().default(''),
      year: z.coerce.number().int().min(1950).max(2100).nullable().optional().default(null),
      session: z.string().trim().max(80).optional().default(''),
    })
    .optional(),
  syllabusNodes: z.array(objectIdSchema).max(30).default([]),
  questionSet: z.string().trim().max(100).optional().default(''),
  pyq: z
    .object({
      isPyq: z.boolean().default(false),
      examName: z.string().trim().max(100).optional().default(''),
      year: z.coerce.number().int().min(1950).max(2100).nullable().optional().default(null),
      session: z.string().trim().max(80).optional().default(''),
    })
    .optional(),
  difficulty: z.enum(QUESTION_DIFFICULTIES).default('medium'),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  language: z.string().trim().min(2).max(16).default('en'),
  marks: z.coerce.number().min(0).max(1000).default(1),
  negativeMarks: z.coerce.number().min(0).max(1000).default(0),
  estimatedTimeSeconds: z.coerce.number().int().min(5).max(7200).default(60),
  status: z.enum(QUESTION_STATUSES).default('draft'),
  sharing: sharingInputSchema.optional(),
});

const createQuestionSchema = baseQuestionSchema.superRefine(validateQuestionStructure);
const updateQuestionSchema = baseQuestionSchema.superRefine(validateQuestionStructure);

const updateStatusSchema = z.object({
  status: z.enum(QUESTION_STATUSES),
});

const updateSharingSchema = sharingInputSchema;

const bulkActionSchema = z
  .object({
    action: z.enum(['activate', 'draft', 'archive', 'assign_syllabus', 'add_tags', 'set_visibility']),
    ids: z.array(objectIdSchema).max(200).optional().default([]),
    syllabus: z.union([objectIdSchema, z.literal(''), z.null()]).optional().default(null),
    questionSet: z.string().trim().max(100).optional().default(''),
  pyq: z
    .object({
      isPyq: z.boolean().default(false),
      examName: z.string().trim().max(100).optional().default(''),
      year: z.coerce.number().int().min(1950).max(2100).nullable().optional().default(null),
      session: z.string().trim().max(80).optional().default(''),
    })
    .optional(),
    syllabusNodes: z.array(objectIdSchema).max(30).optional().default([]),
    tags: z.array(z.string().trim().min(1).max(40)).max(20).optional().default([]),
    sharing: sharingInputSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if ((!val.ids || val.ids.length === 0) && !val.questionSet) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ids'],
        message: 'Select at least one question or choose an Exam Set.',
      });
    }
  });

const importCommitSchema = z.object({
  defaultStatus: z.enum(['draft', 'active']).default('draft'),
  defaultVisibility: z.enum(SHARING_VISIBILITIES).default('private'),
  publicAfter: z.union([z.string().trim(), z.null()]).optional().default(null),
  syllabus: z.union([objectIdSchema, z.literal(''), z.null()]).optional().default(null),
  questionSet: z.string().trim().max(100).optional().default(''),
  pyq: z
    .object({
      isPyq: z.boolean().default(false),
      examName: z.string().trim().max(100).optional().default(''),
      year: z.coerce.number().int().min(1950).max(2100).nullable().optional().default(null),
      session: z.string().trim().max(80).optional().default(''),
    })
    .optional(),
  syllabusNodes: z
    .union([z.array(objectIdSchema), z.string()])
    .transform((v) => (Array.isArray(v) ? v : v ? v.split(',').map((s) => s.trim()).filter(Boolean) : []))
    .default([]),
});

const aiPyqSchema = z
  .object({
    isPyq: z.boolean().default(false),
    examName: z.string().trim().max(100).optional().default(''),
    year: z.coerce.number().int().min(1950).max(2100).nullable().optional().default(null),
    session: z.string().trim().max(80).optional().default(''),
  })
  .optional();

const aiPreviewSchema = z.object({
  rawResponse: z.string().trim().min(2, 'Paste the AI JSON response first.').max(1000000),
  syllabus: z.union([objectIdSchema, z.literal(''), z.null()]).optional().default(null),
  defaultStatus: z.enum(['draft', 'active']).default('active'),
  defaultMarks: z.coerce.number().min(0).max(1000).default(1),
  defaultNegativeMarks: z.coerce.number().min(0).max(1000).default(0),
  pyq: aiPyqSchema,
});

const aiCommitSchema = aiPreviewSchema.extend({
  questionSet: z.string().trim().max(100).optional().default(''),
  pyq: aiPyqSchema,
  sharing: sharingInputSchema.optional(),
  selectedIndices: z.array(z.coerce.number().int().min(1)).max(500).optional(),
});

module.exports = {
  createQuestionSchema,
  updateQuestionSchema,
  updateStatusSchema,
  updateSharingSchema,
  bulkActionSchema,
  importCommitSchema,
  aiPreviewSchema,
  aiCommitSchema,
};
