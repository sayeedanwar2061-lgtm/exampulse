const mongoose = require('mongoose');

const EXAM_STATUSES = Object.freeze(['active', 'inactive', 'archived']);

const globalExamSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 120,
    },
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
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
    status: {
      type: String,
      enum: EXAM_STATUSES,
      default: 'active',
      index: true,
    },
    syllabusVersion: {
      type: Number,
      default: 1,
      min: 1,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SuperAdmin',
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SuperAdmin',
      default: null,
    },
  },
  { timestamps: true }
);

globalExamSchema.index({ status: 1, name: 1 });

globalExamSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    name: this.name,
    slug: this.slug,
    code: this.code || '',
    category: this.category || '',
    description: this.description || '',
    status: this.status,
    syllabusVersion: this.syllabusVersion || 1,
    createdAt: this.createdAt,
    updatedAt: this.updatedAt,
  };
};

module.exports = mongoose.model('GlobalExam', globalExamSchema);
module.exports.EXAM_STATUSES = EXAM_STATUSES;
