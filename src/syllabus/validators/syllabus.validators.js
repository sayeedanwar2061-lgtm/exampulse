const { z } = require('zod');
const { EXAM_STATUSES } = require('../models/GlobalExam');
const { SYLLABUS_STATUSES } = require('../models/Syllabus');

const optionalObjectId = z
  .union([z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid reference ID.'), z.literal(''), z.null()])
  .optional()
  .transform((v) => (v ? v : null));

const globalExamSchema = z.object({
  name: z
    .string({ required_error: 'Exam name is required.' })
    .trim()
    .min(2, 'Exam name must be at least 2 characters.')
    .max(120, 'Exam name cannot exceed 120 characters.'),
  code: z.string().trim().max(30, 'Code cannot exceed 30 characters.').optional().default(''),
  category: z.string().trim().max(80, 'Category cannot exceed 80 characters.').optional().default(''),
  description: z
    .string()
    .trim()
    .max(1000, 'Description cannot exceed 1000 characters.')
    .optional()
    .default(''),
  status: z.enum(EXAM_STATUSES).optional().default('active'),
});

const updateGlobalExamSchema = globalExamSchema.partial().refine(
  (obj) => Object.keys(obj).length > 0,
  'Provide at least one field to update.'
);

const examStatusSchema = z.object({
  status: z.enum(EXAM_STATUSES, { required_error: 'Choose a valid exam status.' }),
});

const createOrgSyllabusSchema = z.object({
  title: z
    .string({ required_error: 'Syllabus title is required.' })
    .trim()
    .min(2, 'Title must be at least 2 characters.')
    .max(140, 'Title cannot exceed 140 characters.'),
  description: z
    .string()
    .trim()
    .max(1000, 'Description cannot exceed 1000 characters.')
    .optional()
    .default(''),
  globalExamId: z
    .string({ required_error: 'Please select an existing exam first, or request a new exam.' })
    .regex(/^[0-9a-fA-F]{24}$/, 'Please select a valid existing exam.'),
  status: z.enum(['draft', 'active']).optional().default('draft'),
});

const updateSyllabusMetaSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(2, 'Title must be at least 2 characters.')
      .max(140, 'Title cannot exceed 140 characters.')
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000, 'Description cannot exceed 1000 characters.')
      .optional(),
    bumpVersion: z.boolean().optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, 'Provide at least one field to update.');

const syllabusStatusSchema = z.object({
  status: z.enum(SYLLABUS_STATUSES, { required_error: 'Choose a valid syllabus status.' }),
});

const importTemplateSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, 'Title must be at least 2 characters.')
    .max(140, 'Title cannot exceed 140 characters.')
    .optional(),
});

const createNodeSchema = z.object({
  title: z
    .string({ required_error: 'Node name is required.' })
    .trim()
    .min(1, 'Node name cannot be empty.')
    .max(160, 'Node name cannot exceed 160 characters.'),
  parentId: optionalObjectId,
  label: z.string().trim().max(50, 'Label cannot exceed 50 characters.').optional().default(''),
  code: z.string().trim().max(40, 'Code cannot exceed 40 characters.').optional().default(''),
  description: z
    .string()
    .trim()
    .max(1000, 'Description cannot exceed 1000 characters.')
    .optional()
    .default(''),
  order: z.number().int().min(0).optional(),
});

const updateNodeSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Node name cannot be empty.')
      .max(160, 'Node name cannot exceed 160 characters.')
      .optional(),
    label: z.string().trim().max(50, 'Label cannot exceed 50 characters.').optional(),
    code: z.string().trim().max(40, 'Code cannot exceed 40 characters.').optional(),
    description: z.string().trim().max(1000, 'Description cannot exceed 1000 characters.').optional(),
  })
  .refine((obj) => Object.keys(obj).length > 0, 'Provide at least one field to update.');

const moveNodeSchema = z.object({
  newParentId: optionalObjectId,
  newOrder: z.number().int().min(0, 'Order cannot be negative.').optional().default(0),
});

const examRequestSchema = z.object({
  requestedName: z
    .string({ required_error: 'Exam name is required.' })
    .trim()
    .min(2, 'Exam name must be at least 2 characters.')
    .max(120, 'Exam name cannot exceed 120 characters.'),
  code: z
    .string({ required_error: 'Short code is required.' })
    .trim()
    .min(2, 'Short code must be at least 2 characters.')
    .max(30, 'Code cannot exceed 30 characters.'),
  category: z
    .string({ required_error: 'Category is required.' })
    .trim()
    .min(2, 'Category must be at least 2 characters.')
    .max(80, 'Category cannot exceed 80 characters.'),
  description: z
    .string({ required_error: 'Overview / scope is required.' })
    .trim()
    .min(5, 'Please provide a brief overview (at least 5 characters).')
    .max(1000, 'Description cannot exceed 1000 characters.'),
  rationale: z
    .string()
    .trim()
    .max(1000, 'Rationale cannot exceed 1000 characters.')
    .optional()
    .default(''),
  autoImportTemplate: z.boolean().optional().default(true),
});

const approveRequestSchema = z.object({
  createGlobalExam: z.boolean().optional().default(true),
  name: z.string().trim().min(2).max(120).optional(),
  code: z.string().trim().max(30).optional().default(''),
  category: z.string().trim().max(80).optional().default(''),
  description: z.string().trim().max(1000).optional().default(''),
  reviewNote: z.string().trim().max(600).optional().default(''),
});

const rejectRequestSchema = z.object({
  reviewNote: z
    .string({ required_error: 'Please provide a brief rejection reason.' })
    .trim()
    .min(3, 'Please provide at least 3 characters explaining the rejection.')
    .max(600, 'Review note cannot exceed 600 characters.'),
});

module.exports = {
  globalExamSchema,
  updateGlobalExamSchema,
  examStatusSchema,
  createOrgSyllabusSchema,
  updateSyllabusMetaSchema,
  syllabusStatusSchema,
  importTemplateSchema,
  createNodeSchema,
  updateNodeSchema,
  moveNodeSchema,
  examRequestSchema,
  approveRequestSchema,
  rejectRequestSchema,
};
