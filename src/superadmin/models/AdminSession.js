const mongoose = require('mongoose');

const adminSessionSchema = new mongoose.Schema(
  {
    admin: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SuperAdmin',
      required: true,
      index: true,
    },
    refreshTokenHash: {
      type: String,
      required: true,
      unique: true,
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
  { timestamps: true }
);

adminSessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('AdminSession', adminSessionSchema);
