const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const env = require('../../config/env');
const { ACCOUNT_TYPES, AUTH_PROVIDERS, ORGANIZATION_TYPES } = require('../../config/constants');

const organizationSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      trim: true,
      maxlength: 140,
      required() {
        return this.parent().accountType === ACCOUNT_TYPES.ORGANIZATION;
      },
    },
    type: {
      type: String,
      enum: ORGANIZATION_TYPES,
      required() {
        return this.parent().accountType === ACCOUNT_TYPES.ORGANIZATION;
      },
    },
    contactPerson: {
      type: String,
      trim: true,
      maxlength: 120,
      required() {
        return this.parent().accountType === ACCOUNT_TYPES.ORGANIZATION;
      },
    },
    slug: {
      type: String,
      trim: true,
      lowercase: true,
    },
    // Super Admin governance & verification fields
    approvalStatus: {
      type: String,
      enum: ['pending', 'approved', 'rejected', 'suspended'],
      default: 'pending',
      index: true,
    },
    approvedAt: { type: Date, default: null },
    approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'SuperAdmin', default: null },
    rejectionReason: { type: String, trim: true, maxlength: 500, default: '' },
    suspendedAt: { type: Date, default: null },
    suspendedReason: { type: String, trim: true, maxlength: 500, default: '' },
    isBlueTickVerified: { type: Boolean, default: false, index: true },
    blueTickVerifiedAt: { type: Date, default: null },
    blueTickVerifiedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'SuperAdmin', default: null },
    blueTickNote: { type: String, trim: true, maxlength: 300, default: '' },
    adminNotes: { type: String, trim: true, maxlength: 1000, default: '' },
  },
  { _id: false }
);

const accountSchema = new mongoose.Schema(
  {
    accountType: {
      type: String,
      enum: Object.values(ACCOUNT_TYPES),
      required: true,
      index: true,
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
    },
    authProviders: {
      type: [String],
      enum: Object.values(AUTH_PROVIDERS),
      default: [AUTH_PROVIDERS.LOCAL],
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
      trim: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    emailVerifiedAt: {
      type: Date,
      default: null,
    },
    fullName: {
      type: String,
      trim: true,
      maxlength: 120,
      default: '',
    },
    phone: {
      type: String,
      trim: true,
      maxlength: 30,
      default: '',
    },
    avatarUrl: {
      type: String,
      trim: true,
      maxlength: 500,
      default: '',
    },
    organization: {
      type: organizationSchema,
      default: undefined,
    },
    tokenVersion: {
      type: Number,
      default: 0,
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    isDemo: {
      type: Boolean,
      default: false,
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
      enum: [...Object.values(AUTH_PROVIDERS), null],
      default: null,
    },
  },
  {
    timestamps: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
  }
);

accountSchema.virtual('displayName').get(function getDisplayName() {
  if (this.accountType === ACCOUNT_TYPES.ORGANIZATION) {
    return this.organization?.name || this.fullName || this.email;
  }
  return this.fullName || this.email.split('@')[0];
});

accountSchema.virtual('initials').get(function getInitials() {
  const source = (this.displayName || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
});

accountSchema.methods.setPassword = async function setPassword(plainPassword) {
  this.passwordHash = await bcrypt.hash(String(plainPassword), env.security.bcryptSaltRounds);
  this.passwordChangedAt = new Date();
  if (!this.authProviders.includes(AUTH_PROVIDERS.LOCAL)) {
    this.authProviders.push(AUTH_PROVIDERS.LOCAL);
  }
};

accountSchema.methods.comparePassword = async function comparePassword(plainPassword) {
  if (!this.passwordHash) return false;
  return bcrypt.compare(String(plainPassword), this.passwordHash);
};

accountSchema.methods.hasProvider = function hasProvider(provider) {
  return Array.isArray(this.authProviders) && this.authProviders.includes(provider);
};

accountSchema.methods.toSafeJSON = function toSafeJSON() {
  return {
    id: this._id.toString(),
    accountType: this.accountType,
    email: this.email,
    displayName: this.displayName,
    initials: this.initials,
    fullName: this.fullName,
    phone: this.phone,
    avatarUrl: this.avatarUrl,
    organization: this.organization
      ? {
          name: this.organization.name,
          type: this.organization.type,
          contactPerson: this.organization.contactPerson,
          slug: this.organization.slug,
          approvalStatus: this.organization.approvalStatus || 'pending',
          approvedAt: this.organization.approvedAt || null,
          rejectionReason: this.organization.rejectionReason || '',
          suspendedAt: this.organization.suspendedAt || null,
          suspendedReason: this.organization.suspendedReason || '',
          isBlueTickVerified: Boolean(this.organization.isBlueTickVerified),
          blueTickVerifiedAt: this.organization.blueTickVerifiedAt || null,
          blueTickNote: this.organization.blueTickNote || '',
        }
      : null,
    authProviders: this.authProviders,
    emailVerified: this.emailVerified,
    isDemo: this.isDemo,
    lastLoginAt: this.lastLoginAt,
    lastLoginProvider: this.lastLoginProvider,
    passwordChangedAt: this.passwordChangedAt,
    createdAt: this.createdAt,
  };
};

module.exports = mongoose.model('Account', accountSchema);
