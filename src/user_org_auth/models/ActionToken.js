const mongoose = require('mongoose');
const { ACCOUNT_TYPES, ACTION_TOKEN_PURPOSES } = require('../../config/constants');

const actionTokenSchema = new mongoose.Schema(
  {
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    purpose: {
      type: String,
      enum: Object.values(ACTION_TOKEN_PURPOSES),
      required: true,
      index: true,
    },
    email: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
    },
    accountType: {
      type: String,
      enum: [...Object.values(ACCOUNT_TYPES), 'superadmin'],
      default: ACCOUNT_TYPES.USER,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    consumedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Automatically remove expired action tokens
actionTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('ActionToken', actionTokenSchema);
