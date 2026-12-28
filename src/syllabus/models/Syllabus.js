const mongoose = require('mongoose');

const SYLLABUS_OWNER_TYPES = Object.freeze(['global', 'organization']);
const SYLLABUS_STATUSES = Object.freeze(['draft', 'active', 'archived']);

const syllabusSchema = new mongoose.Schema(
  {
    ownerType: {
      type: String,
      enum: SYLLABUS_OWNER_TYPES,
      required: true,
      index: true,
    },
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
      index: true,
    },
    globalExam: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'GlobalExam',
      default: null,
      index: true,
    },
    sourceSyllabus: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
      default: null,
      index: true,
    },
    importedFromVersion: {
      type: Number,
      default: null,
      min: 1,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 140,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    status: {
      type: String,
      enum: SYLLABUS_STATUSES,
      default: 'draft',
      index: true,
    },
    version: {
      type: Number,
      default: 1,
      min: 1,
    },
    isCustomized: {
      type: Boolean,
      default: false,
    },
    // Denormalized summary counts kept in sync on tree mutations (avoids $group scans on list pages)
    nodeCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    rootCount: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxDepth: {
      type: Number,
      default: 0,
      min: 0,
    },
    createdByType: {
      type: String,
      enum: ['superadmin', 'organization'],
      required: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      default: null,
    },
  },
  { timestamps: true }
);

// At most one canonical global template syllabus per global exam
syllabusSchema.index(
  { ownerType: 1, globalExam: 1 },
  {
    unique: true,
    partialFilterExpression: { ownerType: 'global', globalExam: { $type: 'objectId' } },
  }
);

syllabusSchema.index({ organization: 1, status: 1, updatedAt: -1 });

module.exports = mongoose.model('Syllabus', syllabusSchema);
module.exports.SYLLABUS_OWNER_TYPES = SYLLABUS_OWNER_TYPES;
module.exports.SYLLABUS_STATUSES = SYLLABUS_STATUSES;
