const { z } = require('zod');
const {
  EXAM_TYPES,
  EXAM_STATUSES,
  TIMER_MODES,
  MARKING_MODES,
  ROUND_SCORE_OPTIONS,
  RESULT_VISIBILITIES,
  ACCESS_MODES,
  CERTIFICATE_THEMES,
  CERTIFICATE_CRITERIA,
} = require('../models/Exam');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const objectIdSchema = z.string().trim().regex(objectIdRegex, 'Invalid ID format.');

const sectionQuestionSchema = z.object({
  question: objectIdSchema,
  order: z.coerce.number().int().min(0).default(0),
  marks: z.coerce.number().min(0).max(1000).default(1),
  negativeMarks: z.coerce.number().min(0).max(1000).default(0),
});

const sectionSchema = z.object({
  sectionId: z.string().trim().max(64).optional(),
  title: z.string().trim().min(1, 'Section title is required.').max(120),
  description: z.string().trim().max(500).optional().default(''),
  order: z.coerce.number().int().min(0).default(0),
  durationMinutes: z.union([z.coerce.number().int().min(1).max(600), z.null()]).optional().default(null),
  drawCount: z.coerce.number().int().min(0).max(500).default(0),
  questions: z.array(sectionQuestionSchema).max(500).default([]),
});

const timingSchema = z.object({
  startsAt: z.union([z.string().trim(), z.date(), z.null()]).optional().default(null),
  endsAt: z.union([z.string().trim(), z.date(), z.null()]).optional().default(null),
  timerMode: z.enum(TIMER_MODES).default('overall'),
  durationMinutes: z.coerce.number().int().min(1).max(600).default(60),
  perQuestionSeconds: z.coerce.number().int().min(5).max(3600).default(60),
  lateEntryCutoffMinutes: z.coerce.number().int().min(0).max(600).default(0),
  hardCutoffAtEnd: z.boolean().default(true),
  graceSeconds: z.coerce.number().int().min(0).max(300).default(10),
});

const shuffleSchema = z.object({
  sections: z.boolean().default(false),
  questions: z.boolean().default(false),
  options: z.boolean().default(false),
});

const navigationSchema = z.object({
  allowSectionSwitch: z.boolean().default(true),
  allowBackNavigation: z.boolean().default(true),
  allowQuestionSkip: z.boolean().default(true),
  showQuestionPalette: z.boolean().default(true),
  markForReview: z.boolean().default(true),
});

const scoringSchema = z.object({
  markingMode: z.enum(MARKING_MODES).default('per_question'),
  uniformMarks: z.coerce.number().min(0).max(1000).default(1),
  uniformNegativeMarks: z.coerce.number().min(0).max(1000).default(0),
  partialMarkingForMulti: z.boolean().default(false),
  passingPercentage: z.coerce.number().min(0).max(100).default(40),
  roundScoreTo: z.enum(ROUND_SCORE_OPTIONS).default('none'),
});

const resultRulesSchema = z.object({
  visibility: z.enum(RESULT_VISIBILITIES).default('after_exam_ends'),
  publishAt: z.union([z.string().trim(), z.date(), z.null()]).optional().default(null),
  showScore: z.boolean().default(true),
  showRankAndPercentile: z.boolean().default(true),
  showCorrectAnswers: z.boolean().default(true),
  showExplanations: z.boolean().default(true),
  showCandidateResponses: z.boolean().default(true),
  allowMistakeAnalyser: z.boolean().default(true),
  allowCertificate: z.boolean().default(true),
});

const accessSchema = z.object({
  mode: z.enum(ACCESS_MODES).default('org_candidates'),
  accessCode: z.string().trim().max(40).optional().default(''),
  attemptsAllowed: z.coerce.number().int().min(0).max(100).default(1),
  cooldownMinutes: z.coerce.number().int().min(0).max(43200).default(0),
});

const integritySchema = z.object({
  requireFullscreen: z.boolean().default(false),
  tabSwitchLimit: z.coerce.number().int().min(0).max(50).default(0),
  disableCopyPaste: z.boolean().default(false),
  showCalculator: z.boolean().default(false),
});

const certificateSchema = z.object({
  criteria: z.enum(CERTIFICATE_CRITERIA).default('all_submitted'),
  title: z.string().trim().max(120).optional().default('Certificate of Achievement'),
  signatoryName: z.string().trim().max(100).optional().default(''),
  signatoryTitle: z.string().trim().max(100).optional().default('Controller of Examinations'),
  theme: z.enum(CERTIFICATE_THEMES).default('navy_gold'),
});

function validateExamRules(data, ctx) {
  const sAt = data.timing?.startsAt ? new Date(data.timing.startsAt) : null;
  const eAt = data.timing?.endsAt ? new Date(data.timing.endsAt) : null;
  if (sAt && Number.isNaN(sAt.getTime())) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['timing', 'startsAt'], message: 'Invalid start date/time.' });
  }
  if (eAt && Number.isNaN(eAt.getTime())) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['timing', 'endsAt'], message: 'Invalid end date/time.' });
  }
  if (sAt && eAt && eAt <= sAt) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['timing', 'endsAt'],
      message: 'Exam end time must be after start time.',
    });
  }

  if (data.timing?.timerMode === 'sectional') {
    for (let i = 0; i < (data.sections || []).length; i += 1) {
      if (!data.sections[i].durationMinutes || data.sections[i].durationMinutes < 1) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['sections', i, 'durationMinutes'],
          message: `Section "${data.sections[i].title}" requires a duration when using sectional timing.`,
        });
      }
    }
  }

  if (data.access?.mode === 'access_code' && !String(data.access.accessCode || '').trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['access', 'accessCode'],
      message: 'Access code is required when Access Mode is set to Access Code.',
    });
  }

  if (data.resultRules?.visibility === 'scheduled_date') {
    const pAt = data.resultRules.publishAt ? new Date(data.resultRules.publishAt) : null;
    if (!pAt || Number.isNaN(pAt.getTime())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['resultRules', 'publishAt'],
        message: 'Result publish date/time is required for scheduled result visibility.',
      });
    }
  }
}

const baseExamSchema = z.object({
  title: z.string().trim().min(2, 'Exam title must be at least 2 characters.').max(160),
  description: z.string().trim().max(2000).optional().default(''),
  examType: z.enum(EXAM_TYPES).default('scheduled'),
  syllabus: z.union([objectIdSchema, z.literal(''), z.null()]).optional().default(null),
  instructions: z.string().trim().max(5000).optional().default(''),
  status: z.enum(EXAM_STATUSES).default('draft'),
  timing: timingSchema.default({}),
  sections: z.array(sectionSchema).min(1, 'At least 1 section is required.').max(30),
  shuffle: shuffleSchema.default({}),
  navigation: navigationSchema.default({}),
  scoring: scoringSchema.default({}),
  resultRules: resultRulesSchema.default({}),
  access: accessSchema.default({}),
  integrity: integritySchema.default({}),
  certificate: certificateSchema.default({}),
});

const createExamSchema = baseExamSchema.superRefine(validateExamRules);
const updateExamSchema = baseExamSchema.superRefine(validateExamRules);

const updateExamStatusSchema = z.object({
  status: z.enum(EXAM_STATUSES),
});

module.exports = {
  createExamSchema,
  updateExamSchema,
  updateExamStatusSchema,
};
