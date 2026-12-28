const crypto = require('crypto');
const mongoose = require('mongoose');

/**
 * Fully dynamic hierarchical syllabus node.
 * ZERO hardcoded node types (no fixed Subject -> Unit -> Chapter -> Topic enum).
 * Supports unlimited nesting depth, arbitrary titles, optional free-text label/code,
 * stable immutable nodeId (UUID), and materialized ancestors[] for fast cycle checks
 * and safe subtree operations.
 */
const syllabusNodeSchema = new mongoose.Schema(
  {
    nodeId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      default: () => crypto.randomUUID(),
    },
    syllabus: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Syllabus',
      required: true,
      index: true,
    },
    ownerType: {
      type: String,
      enum: ['global', 'organization'],
      required: true,
      index: true,
    },
    organization: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      default: null,
      index: true,
    },
    parent: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SyllabusNode',
      default: null,
      index: true,
    },
    ancestors: {
      type: [mongoose.Schema.Types.ObjectId],
      default: [],
      index: true,
    },
    depth: {
      type: Number,
      default: 0,
      min: 0,
    },
    order: {
      type: Number,
      default: 0,
      min: 0,
    },
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 160,
    },
    // Normalized lowercase title for O(log N) indexed sibling uniqueness checks
    titleLower: {
      type: String,
      trim: true,
      lowercase: true,
      default: '',
    },
    // Optional user-defined free-text label (never restricted to an enum)
    label: {
      type: String,
      trim: true,
      maxlength: 50,
      default: '',
    },
    code: {
      type: String,
      trim: true,
      maxlength: 40,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: '',
    },
    // Lineage pointer to the source global node's immutable nodeId when imported.
    // Global edits never overwrite or mutate this node.
    sourceNodeId: {
      type: String,
      default: null,
      index: true,
    },
  },
  { timestamps: true }
);

syllabusNodeSchema.pre('validate', function syncTitleLower(next) {
  if (this.title) {
    this.titleLower = this.title.trim().toLowerCase();
  }
  next();
});

syllabusNodeSchema.index({ syllabus: 1, parent: 1, order: 1 });
syllabusNodeSchema.index({ syllabus: 1, parent: 1, titleLower: 1 });
syllabusNodeSchema.index({ syllabus: 1, ancestors: 1 });

module.exports = mongoose.model('SyllabusNode', syllabusNodeSchema);
