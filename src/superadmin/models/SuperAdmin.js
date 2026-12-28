const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const env = require('../../config/env');

const superAdminSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 254,
    },
    passwordHash: {
      type: String,
      select: false,
      default: null,
    },
    authProviders: {
      type: [String],
      enum: ['local', 'google'],
      default: [],
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    avatarUrl: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    role: {
      type: String,
      enum: ['owner', 'superadmin'],
      default: 'superadmin',
    },
    status: {
      type: String,
      enum: ['invited', 'active', 'disabled'],
      default: 'invited',
      index: true,
    },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SuperAdmin',
      default: null,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    passwordChangedAt: {
      type: Date,
      default: null,
    },
    lastLoginAt: {
      type: Date,
      default: null,
    },
    lastLoginProvider: {
      type: String,
      enum: ['local', 'google', null],
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

superAdminSchema.methods.setPassword = async function setPassword(plainPassword) {
  this.passwordHash = await bcrypt.hash(String(plainPassword), env.security.bcryptSaltRounds);
  this.passwordChangedAt = new Date();
  if (!this.authProviders.includes('local')) {
    this.authProviders.push('local');
  }
};

superAdminSchema.methods.hasProvider = function hasProvider(provider) {
  return Array.isArray(this.authProviders) && this.authProviders.includes(provider);
};

superAdminSchema.methods.comparePassword = async function comparePassword(plainPassword) {
  if (!this.passwordHash) return false;
  return bcrypt.compare(String(plainPassword), this.passwordHash);
};

superAdminSchema.methods.toSafeJSON = function toSafeJSON() {
  const displayName = this.name || this.email.split('@')[0];
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  const initials =
    parts.length >= 2 ? `${parts[0][0]}${parts[1][0]}`.toUpperCase() : parts[0].slice(0, 2).toUpperCase();
  return {
    id: this._id.toString(),
    name: displayName,
    email: this.email,
    role: this.role,
    isOwner: this.role === 'owner' || this.email === env.superadmin.ownerEmail,
    status: this.status || (this.isActive ? 'active' : 'disabled'),
    authProviders: this.authProviders || [],
    avatarUrl: this.avatarUrl || '',
    emailVerified: Boolean(this.emailVerified),
    initials,
    passwordChangedAt: this.passwordChangedAt,
    lastLoginAt: this.lastLoginAt,
    lastLoginProvider: this.lastLoginProvider,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('SuperAdmin', superAdminSchema);
