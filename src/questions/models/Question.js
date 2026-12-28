const crypto = require('crypto');
const mongoose = require('mongoose');

const QUESTION_TYPES = Object.freeze([
  'mcq_single',
  'mcq_multi',
  'true_false',
  'numerical',
  'short_answer',
]);

const QUESTION_DIFFICULTIES = Object.freeze(['easy', 'medium', 'hard']);
const QUESTION_STATUSES = Object.freeze(['draft', 'active', 'archived']);
const SHARING_VISIBILITIES = Object.freeze(['private', 'public', 'private_until_exam']);
const EXAM_LOCK_STATUSES = Object.freeze(['scheduled', 'active', 'completed']);

const optionSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
      maxlength: 4,
    },
    textHtml: {
      type: String,
      required: true,
      maxlength: 10000,
    },
    textPlain: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    isCorrect: {
      type: Boolean,
      default: false,
    },
    order: {
      type: Number,
      default: 0,
      min: 0,
    },
  },
  { _id: false }
);

const examLockSchema = new mongoose.Schema(
  {
    examId: {
      type: mongoose.Schema.Types.ObjectId,
      required: true,
    },
    examTitle: {
      type: String,
      trim: true,
      maxlength: 160,
      default: '',
    },
    startsAt: {
      type: Date,
      default: null,
    },
    endsAt: {
      type: Date,
      required: true,
    },
    status: {
      type: String,
      enum: EXAM_LOCK_STATUSES,
      default: 'scheduled',
    },
  },
  { _id: false }
);

const questionSchema = new mongoose.Schema(
  {
    questionId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      default: () => crypto.randomUUID(),
    },
    // Lineage pointer when cloned from another org's public/shared question
    sourceQuestionId: {
      type: String,
      default: null,
      index: true,
    },
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
    },

    // Dynamic Syllabus Mapping + Immutable Plain-Text Syllabus Tags
    syllabus: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
      default: null,
      index: true,
    },
    syllabusNodes: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'SyllabusNode',
      default: [],
      index: true,
    },
    // Stored as plain text (e.g. ["JEE Physics", "Mechanics > Laws of Motion"])
    // Survives syllabus edits/deletions & powers Mistake Analyser + Mock Test filtering
    syllabusTags: {
      type: [String],
      default: [],
      index: true,
    },
    // Optional lightweight grouping label (e.g. "Midterm Physics 2026", "5-Day Scholarship Exam")
    questionSet: {
      type: String,
      trim: true,
      maxlength: 100,
      default: '',
      index: true,
    },
    // Previous Year Question (PYQ) metadata
    pyq: {
      isPyq: { type: Boolean, default: false, index: true },
      examName: { type: String, trim: true, maxlength: 100, default: '' },
      year: { type: Number, default: null, min: 1950, max: 2100 },
      session: { type: String, trim: true, maxlength: 80, default: '' },
    },

    // Classification & Scoring Defaults
    type: {
      type: String,
      enum: QUESTION_TYPES,
      required: true,
      index: true,
    },
    difficulty: {
      type: String,
      enum: QUESTION_DIFFICULTIES,
      default: 'medium',
      index: true,
    },
    tags: {
      type: [String],
      default: [],
      index: true,
    },
    language: {
      type: String,
      trim: true,
      lowercase: true,
      maxlength: 16,
      default: 'en',
    },
    marks: {
      type: Number,
      default: 1,
      min: 0,
      max: 1000,
    },
    negativeMarks: {
      type: Number,
      default: 0,
      min: 0,
      max: 1000,
    },
    estimatedTimeSeconds: {
      type: Number,
      default: 60,
      min: 5,
      max: 7200,
    },

    // Content (sanitized HTML + plain text)
    stemHtml: {
      type: String,
      required: true,
      maxlength: 30000,
    },
    stemText: {
      type: String,
      required: true,
      trim: true,
      maxlength: 15000,
    },
    options: {
      type: [optionSchema],
      default: [],
    },
    correctAnswer: {
      optionKeys: {
        type: [String],
        default: [],
      },
      numericValue: {
        type: Number,
        default: null,
      },
      numericTolerance: {
        type: Number,
        default: 0,
        min: 0,
      },
      textAnswers: {
        type: [String],
        default: [],
      },
      caseSensitive: {
        type: Boolean,
        default: false,
      },
    },
    explanationHtml: {
      type: String,
      default: '',
      maxlength: 30000,
    },
    explanationText: {
      type: String,
      default: '',
      trim: true,
      maxlength: 15000,
    },

    // 3-Type Visibility & Auto-Public Exam Embargo Lifecycle
    sharing: {
      visibility: {
        type: String,
        enum: SHARING_VISIBILITIES,
        default: 'private',
        index: true,
      },
      allowClone: {
        type: Boolean,
        default: true,
      },
      publicAfter: {
        type: Date,
        default: null,
        index: true,
      },
      examLocks: {
        type: [examLockSchema],
        default: [],
      },
    },

    // Lifecycle
    status: {
      type: String,
      enum: QUESTION_STATUSES,
      default: 'draft',
      index: true,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    importJob: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QuestionImportJob',
      default: null,
    },
  },
  { timestamps: true }
);

questionSchema.index({ organization: 1, status: 1, updatedAt: -1 });
questionSchema.index({ 'sharing.visibility': 1, status: 1, 'sharing.publicAfter': 1 });
questionSchema.index({ syllabus: 1, syllabusNodes: 1, status: 1 });

module.exports = mongoose.model('Question', questionSchema);
module.exports.QUESTION_TYPES = QUESTION_TYPES;
module.exports.QUESTION_DIFFICULTIES = QUESTION_DIFFICULTIES;
module.exports.QUESTION_STATUSES = QUESTION_STATUSES;
module.exports.SHARING_VISIBILITIES = SHARING_VISIBILITIES;
module.exports.EXAM_LOCK_STATUSES = EXAM_LOCK_STATUSES;
