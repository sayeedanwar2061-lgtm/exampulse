const mongoose = require('mongoose');

const EXAM_REQUEST_STATUSES = Object.freeze(['pending', 'approved', 'rejected']);

const examRequestSchema = new mongoose.Schema(
  {
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
      index: true,
    },
    requestedName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    code: {
      type: String,
      trim: true,
      uppercase: true,
      maxlength: 30,
      default: '',
    },
    category: {
      type: String,
      trim: true,
      maxlength: 80,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    rationale: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    autoImportTemplate: {
      type: Boolean,
      default: true,
    },
    status: {
      type: String,
      enum: EXAM_REQUEST_STATUSES,
      default: 'pending',
      index: true,
    },
    reviewNote: {
      type: String,
      trim: true,
      maxlength: 600,
      default: '',
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SuperAdmin',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
    createdGlobalExam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'GlobalExam',
      default: null,
    },
  },
  { timestamps: true }
);

examRequestSchema.index({ status: 1, createdAt: -1 });
examRequestSchema.index({ organization: 1, createdAt: -1 });

module.exports = mongoose.model('ExamRequest', examRequestSchema);
module.exports.EXAM_REQUEST_STATUSES = EXAM_REQUEST_STATUSES;
