const mongoose = require('mongoose');

const sessionSchema = new mongoose.Schema(
  {
    account: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Account',
      required: true,
      index: true,
    },
    refreshTokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    rememberMe: {
      type: Boolean,
      default: false,
    },
    device: {
      browser: { type: String, default: 'Unknown browser' },
      os: { type: String, default: 'Unknown OS' },
      deviceType: { type: String, default: 'desktop' },
      label: { type: String, default: 'Unknown device' },
      userAgent: { type: String, default: '' },
    },
    ip: {
      type: String,
      default: 'unknown',
    },
    lastActiveAt: {
      type: Date,
      default: Date.now,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    revokedReason: {
      type: String,
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
  },
  {
    timestamps: true,
  }
);

sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('Session', sessionSchema);
