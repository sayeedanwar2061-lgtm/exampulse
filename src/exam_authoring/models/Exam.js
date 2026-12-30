const crypto = require('crypto');
const mongoose = require('mongoose');

const EXAM_TYPES = Object.freeze(['scheduled', 'mock', 'practice']);
const EXAM_STATUSES = Object.freeze(['draft', 'scheduled', 'active', 'completed', 'archived']);
const TIMER_MODES = Object.freeze(['overall', 'sectional', 'per_question']);
const MARKING_MODES = Object.freeze(['per_question', 'uniform']);
const ROUND_SCORE_OPTIONS = Object.freeze(['none', '0.25', '0.5', '1']);
const RESULT_VISIBILITIES = Object.freeze(['immediate', 'after_exam_ends', 'scheduled_date', 'manual']);
const ACCESS_MODES = Object.freeze(['org_candidates', 'public', 'access_code']);
const CERTIFICATE_THEMES = Object.freeze(['navy_gold', 'emerald_slate', 'royal_indigo']);
const CERTIFICATE_CRITERIA = Object.freeze(['passed_only', 'all_submitted']);

const sectionQuestionSchema = new mongoose.Schema(
  {
    question: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Question',
      required: true,
    },
    order: {
      type: Number,
      default: 0,
      min: 0,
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
  },
  { _id: false }
);

const sectionSchema = new mongoose.Schema(
  {
    sectionId: {
      type: String,
      required: true,
      default: () => crypto.randomUUID(),
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    order: {
      type: Number,
      default: 0,
      min: 0,
    },
    // Used when timing.timerMode === 'sectional'
    durationMinutes: {
      type: Number,
      default: null,
      min: 1,
      max: 600,
    },
    // 0 = include all questions in this section; >0 = randomly draw N questions per attempt
    drawCount: {
      type: Number,
      default: 0,
      min: 0,
      max: 500,
    },
    questions: {
      type: [sectionQuestionSchema],
      default: [],
    },
  },
  { _id: false }
);

const examSchema = new mongoose.Schema(
  {
    examId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      default: () => crypto.randomUUID(),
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

    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 2000,
      default: '',
    },
    examType: {
      type: String,
      enum: EXAM_TYPES,
      default: 'scheduled',
      index: true,
    },
    syllabus: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
      default: null,
      index: true,
    },
    syllabusTags: {
      type: [String],
      default: [],
      index: true,
    },
    instructions: {
      type: String,
      trim: true,
      maxlength: 5000,
      default: '',
    },
    status: {
      type: String,
      enum: EXAM_STATUSES,
      default: 'draft',
      index: true,
    },

    // Timing & Availability Window
    timing: {
      startsAt: {
        type: Date,
        default: null,
      },
      endsAt: {
        type: Date,
        default: null,
      },
      timerMode: {
        type: String,
        enum: TIMER_MODES,
        default: 'overall',
      },
      durationMinutes: {
        type: Number,
        default: 60,
        min: 1,
        max: 600,
      },
      perQuestionSeconds: {
        type: Number,
        default: 60,
        min: 5,
        max: 3600,
      },
      lateEntryCutoffMinutes: {
        type: Number,
        default: 0,
        min: 0,
        max: 600,
      },
      hardCutoffAtEnd: {
        type: Boolean,
        default: true,
      },
      graceSeconds: {
        type: Number,
        default: 10,
        min: 0,
        max: 300,
      },
    },

    // Sections & Questions
    sections: {
      type: [sectionSchema],
      default: [],
    },
    questionCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    effectiveQuestionCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    totalMarks: {
      type: Number,
      default: 0,
      min: 0,
    },

    // Shuffle Rules
    shuffle: {
      sections: { type: Boolean, default: false },
      questions: { type: Boolean, default: false },
      options: { type: Boolean, default: false },
    },

    // Navigation Rules
    navigation: {
      allowSectionSwitch: { type: Boolean, default: true },
      allowBackNavigation: { type: Boolean, default: true },
      allowQuestionSkip: { type: Boolean, default: true },
      showQuestionPalette: { type: Boolean, default: true },
      markForReview: { type: Boolean, default: true },
    },

    // Scoring Rules
    scoring: {
      markingMode: {
        type: String,
        enum: MARKING_MODES,
        default: 'per_question',
      },
      uniformMarks: {
        type: Number,
        default: 1,
        min: 0,
        max: 1000,
      },
      uniformNegativeMarks: {
        type: Number,
        default: 0,
        min: 0,
        max: 1000,
      },
      partialMarkingForMulti: {
        type: Boolean,
        default: false,
      },
      passingPercentage: {
        type: Number,
        default: 40,
        min: 0,
        max: 100,
      },
      roundScoreTo: {
        type: String,
        enum: ROUND_SCORE_OPTIONS,
        default: 'none',
      },
    },

    // Result & Review Rules
    resultRules: {
      visibility: {
        type: String,
        enum: RESULT_VISIBILITIES,
        default: 'after_exam_ends',
      },
      publishAt: {
        type: Date,
        default: null,
      },
      showScore: { type: Boolean, default: true },
      showRankAndPercentile: { type: Boolean, default: true },
      showCorrectAnswers: { type: Boolean, default: true },
      showExplanations: { type: Boolean, default: true },
      showCandidateResponses: { type: Boolean, default: true },
      allowMistakeAnalyser: { type: Boolean, default: true },
      allowCertificate: { type: Boolean, default: true },
    },

    // Access & Attempts
    access: {
      mode: {
        type: String,
        enum: ACCESS_MODES,
        default: 'org_candidates',
      },
      accessCode: {
        type: String,
        trim: true,
        maxlength: 40,
        default: '',
      },
      // 0 = unlimited attempts
      attemptsAllowed: {
        type: Number,
        default: 1,
        min: 0,
        max: 100,
      },
      cooldownMinutes: {
        type: Number,
        default: 0,
        min: 0,
        max: 43200,
      },
    },

    // Integrity / Proctoring Rules
    integrity: {
      requireFullscreen: { type: Boolean, default: false },
      tabSwitchLimit: { type: Number, default: 0, min: 0, max: 50 },
      disableCopyPaste: { type: Boolean, default: false },
      showCalculator: { type: Boolean, default: false },
    },

    // Certificate Customization
    certificate: {
      criteria: {
        type: String,
        enum: CERTIFICATE_CRITERIA,
        default: 'all_submitted',
      },
      title: {
        type: String,
        trim: true,
        maxlength: 120,
        default: 'Certificate of Achievement',
      },
      signatoryName: {
        type: String,
        trim: true,
        maxlength: 100,
        default: '',
      },
      signatoryTitle: {
        type: String,
        trim: true,
        maxlength: 100,
        default: 'Controller of Examinations',
      },
      theme: {
        type: String,
        enum: CERTIFICATE_THEMES,
        default: 'navy_gold',
      },
    },
  },
  { timestamps: true }
);

examSchema.index({ organization: 1, status: 1, updatedAt: -1 });
examSchema.index({ 'access.mode': 1, status: 1, 'timing.startsAt': 1, 'timing.endsAt': 1 });

module.exports = mongoose.model('Exam', examSchema);
module.exports.EXAM_TYPES = EXAM_TYPES;
module.exports.EXAM_STATUSES = EXAM_STATUSES;
module.exports.TIMER_MODES = TIMER_MODES;
module.exports.MARKING_MODES = MARKING_MODES;
module.exports.ROUND_SCORE_OPTIONS = ROUND_SCORE_OPTIONS;
module.exports.RESULT_VISIBILITIES = RESULT_VISIBILITIES;
module.exports.ACCESS_MODES = ACCESS_MODES;
module.exports.CERTIFICATE_THEMES = CERTIFICATE_THEMES;
module.exports.CERTIFICATE_CRITERIA = CERTIFICATE_CRITERIA;
