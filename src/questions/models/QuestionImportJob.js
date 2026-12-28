const mongoose = require('mongoose');

const IMPORT_FORMATS = Object.freeze(['csv', 'json']);
const IMPORT_STATUSES = Object.freeze(['previewed', 'completed', 'failed']);

const rowErrorSchema = new mongoose.Schema(
  {
    row: { type: Number, required: true },
    code: { type: String, trim: true, default: 'VALIDATION_ERROR' },
    reason: { type: String, trim: true, maxlength: 500, required: true },
  },
  { _id: false }
);

const questionImportJobSchema = new mongoose.Schema(
  {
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
    format: {
      type: String,
      enum: IMPORT_FORMATS,
      required: true,
    },
    originalFilename: {
      type: String,
      trim: true,
      maxlength: 255,
      default: 'import',
    },
    totalRows: { type: Number, default: 0, min: 0 },
    validRows: { type: Number, default: 0, min: 0 },
    importedCount: { type: Number, default: 0, min: 0 },
    errorCount: { type: Number, default: 0, min: 0 },
    status: {
      type: String,
      enum: IMPORT_STATUSES,
      default: 'completed',
    },
    rowErrors: {
      type: [rowErrorSchema],
      default: [],
    },
  },
  { timestamps: true }
);

questionImportJobSchema.index({ organization: 1, createdAt: -1 });

module.exports = mongoose.model('QuestionImportJob', questionImportJobSchema);
module.exports.IMPORT_FORMATS = IMPORT_FORMATS;
module.exports.IMPORT_STATUSES = IMPORT_STATUSES;
