const { z } = require('zod');
const { VIOLATION_TYPES } = require('../models/ExamAttempt');

const objectIdRegex = /^[0-9a-fA-F]{24}$/;
const objectIdSchema = z.string().trim().regex(objectIdRegex, 'Invalid ID format.');

const startAttemptSchema = z.object({
  accessCode: z.string().trim().max(40).optional().default(''),
});

const saveAnswerSchema = z.object({
  questionId: objectIdSchema,
  selectedOptionKeys: z.array(z.string().trim().max(4)).max(8).optional(),
  numericAnswer: z.union([z.number(), z.string().trim(), z.null()]).optional(),
  textAnswer: z.string().trim().max(2000).optional(),
  markedForReview: z.boolean().optional(),
  visited: z.boolean().optional(),
  timeDeltaSeconds: z.coerce.number().int().min(0).max(3600).optional().default(0),
});

const recordViolationSchema = z.object({
  type: z.enum(VIOLATION_TYPES),
});

module.exports = {
  startAttemptSchema,
  saveAnswerSchema,
  recordViolationSchema,
};
