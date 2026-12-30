const mongoose = require('mongoose');

const CERTIFICATE_STATUSES = Object.freeze(['issued', 'revoked']);
const CERTIFICATE_THEMES = Object.freeze(['navy_gold', 'emerald_slate', 'royal_indigo']);
const CERTIFICATE_CRITERIA = Object.freeze(['passed_only', 'all_submitted']);

const sectionScoreSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    obtained: { type: Number, default: 0 },
    total: { type: Number, default: 0 },
    correct: { type: Number, default: 0 },
    totalQuestions: { type: Number, default: 0 },
  },
  { _id: false }
);

const certificateSchema = new mongoose.Schema(
  {
    certificateCode: {
      type: String,
      required: true,
      unique: true,
      uppercase: true,
      trim: true,
      index: true,
    },
    attempt: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ExamAttempt',
      required: true,
      unique: true,
      index: true,
    },
    exam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Exam',
      required: true,
      index: true,
    },
    candidate: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
      index: true,
    },
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
      index: true,
    },

    // Immutable Credential Snapshots
    candidateName: { type: String, required: true, trim: true },
    candidateEmail: { type: String, trim: true, default: '' },
    examTitle: { type: String, required: true, trim: true },
    examType: { type: String, trim: true, default: 'scheduled' },
    organizationName: { type: String, required: true, trim: true },
    isOrgVerified: { type: Boolean, default: false },
    syllabusTitle: { type: String, trim: true, default: '' },

    certificateTitle: { type: String, trim: true, default: 'Certificate of Achievement' },
    signatoryName: { type: String, trim: true, default: '' },
    signatoryTitle: { type: String, trim: true, default: 'Controller of Examinations' },
    theme: { type: String, enum: CERTIFICATE_THEMES, default: 'navy_gold' },

    // Performance Details
    scoreObtained: { type: Number, default: 0 },
    scoreTotal: { type: Number, default: 0 },
    percentage: { type: Number, default: 0 },
    passed: { type: Boolean, default: false },
    passingPercentage: { type: Number, default: 40 },
    gradeLabel: { type: String, trim: true, default: 'Qualified' },
    rank: { type: Number, default: null },
    totalParticipants: { type: Number, default: null },
    percentile: { type: Number, default: null },
    correctCount: { type: Number, default: 0 },
    incorrectCount: { type: Number, default: 0 },
    unattemptedCount: { type: Number, default: 0 },
    timeSpentSeconds: { type: Number, default: 0 },
    examSubmittedAt: { type: Date, default: null },
    sectionBreakdown: { type: [sectionScoreSchema], default: [] },

    status: {
      type: String,
      enum: CERTIFICATE_STATUSES,
      default: 'issued',
      index: true,
    },
    issuedAt: { type: Date, default: Date.now },
    revokedAt: { type: Date, default: null },
    revokeReason: { type: String, trim: true, maxlength: 300, default: '' },
  },
  { timestamps: true }
);

certificateSchema.index({ candidate: 1, issuedAt: -1 });
certificateSchema.index({ organization: 1, exam: 1, issuedAt: -1 });

module.exports = mongoose.model('Certificate', certificateSchema);
module.exports.CERTIFICATE_STATUSES = CERTIFICATE_STATUSES;
module.exports.CERTIFICATE_THEMES = CERTIFICATE_THEMES;
module.exports.CERTIFICATE_CRITERIA = CERTIFICATE_CRITERIA;
