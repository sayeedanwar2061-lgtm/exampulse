const crypto = require('crypto');
const mongoose = require('mongoose');

const ATTEMPT_STATUSES = Object.freeze(['in_progress', 'submitted', 'auto_submitted']);
const VIOLATION_TYPES = Object.freeze(['tab_switch', 'fullscreen_exit', 'window_blur']);

const attemptSectionSchema = new mongoose.Schema(
  {
    sectionId: { type: String, required: true },
    title: { type: String, required: true },
    order: { type: Number, default: 0 },
    durationMinutes: { type: Number, default: null },
    questionIds: {
      type: [mongoose.Schema.Types.ObjectId],
      ref: 'Question',
      default: [],
    },
  },
  { _id: false }
);

const attemptResponseSchema = new mongoose.Schema(
  {
    question: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Question',
      required: true,
    },
    sectionId: { type: String, required: true },
    syllabusTags: { type: [String], default: [] },
    optionOrder: { type: [String], default: [] },
    selectedOptionKeys: { type: [String], default: [] },
    numericAnswer: { type: Number, default: null },
    textAnswer: { type: String, trim: true, maxlength: 2000, default: '' },
    markedForReview: { type: Boolean, default: false },
    visited: { type: Boolean, default: false },
    timeSpentSeconds: { type: Number, default: 0, min: 0 },
    marks: { type: Number, default: 1, min: 0 },
    negativeMarks: { type: Number, default: 0, min: 0 },
    marksAwarded: { type: Number, default: 0 },
    isCorrect: { type: Boolean, default: null },
  },
  { _id: false }
);

const violationEventSchema = new mongoose.Schema(
  {
    type: { type: String, enum: VIOLATION_TYPES, required: true },
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const examAttemptSchema = new mongoose.Schema(
  {
    attemptId: {
      type: String,
      required: true,
      unique: true,
      immutable: true,
      default: () => crypto.randomUUID(),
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
    attemptNumber: {
      type: Number,
      default: 1,
      min: 1,
    },
    status: {
      type: String,
      enum: ATTEMPT_STATUSES,
      default: 'in_progress',
      index: true,
    },
    startedAt: {
      type: Date,
      required: true,
      default: Date.now,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
    submittedAt: {
      type: Date,
      default: null,
    },
    timeSpentSeconds: {
      type: Number,
      default: 0,
      min: 0,
    },
    sections: {
      type: [attemptSectionSchema],
      default: [],
    },
    responses: {
      type: [attemptResponseSchema],
      default: [],
    },
    integrity: {
      tabSwitchCount: { type: Number, default: 0, min: 0 },
      fullscreenExitCount: { type: Number, default: 0, min: 0 },
      events: { type: [violationEventSchema], default: [] },
    },
    score: {
      obtained: { type: Number, default: 0 },
      total: { type: Number, default: 0 },
      percentage: { type: Number, default: 0 },
      passed: { type: Boolean, default: false },
      correctCount: { type: Number, default: 0 },
      incorrectCount: { type: Number, default: 0 },
      unattemptedCount: { type: Number, default: 0 },
    },
  },
  { timestamps: true }
);

examAttemptSchema.index({ candidate: 1, exam: 1, status: 1 });
examAttemptSchema.index({ exam: 1, status: 1, 'score.obtained': -1 });

module.exports = mongoose.model('ExamAttempt', examAttemptSchema);
module.exports.ATTEMPT_STATUSES = ATTEMPT_STATUSES;
module.exports.VIOLATION_TYPES = VIOLATION_TYPES;
