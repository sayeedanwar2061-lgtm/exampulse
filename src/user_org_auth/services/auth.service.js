const env = require('../../config/env');
const {
  ACCOUNT_TYPES,
  AUTH_PROVIDERS,
  OTP_PURPOSES,
  ACTION_TOKEN_PURPOSES,
} = require('../../config/constants');
const Account = require('../models/Account');
const otpService = require('./otp.service');
const tokenService = require('./token.service');
const sessionService = require('./session.service');
const mailService = require('../../services/mail.service');
const ApiError = require('../../utils/ApiError');
const { maskEmail } = require('../../utils/crypto');

function slugifyOrgName(name) {
  return String(name || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function handleDuplicateKey(err) {
  if (err && err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'email';
    if (field === 'googleId') {
      return new ApiError(409, 'This Google account is already linked to another user.', {
        code: 'DUPLICATE_GOOGLE',
      });
    }
    return new ApiError(409, 'An account with this email address already exists. Please sign in instead.', {
      code: 'DUPLICATE_EMAIL',
    });
  }
  return err;
}

async function loginWithPassword({ email, password, accountType, rememberMe = false }, req) {
  const normalizedEmail = String(email).toLowerCase().trim();
  const account = await Account.findOne({ email: normalizedEmail }).select('+passwordHash');

  if (!account) {
    throw new ApiError(401, 'Invalid email or password.', { code: 'INVALID_CREDENTIALS' });
  }

  if (!account.isActive) {
    throw new ApiError(403, 'This account has been deactivated. Please contact support.', {
      code: 'ACCOUNT_DISABLED',
    });
  }

  if (
    account.accountType === ACCOUNT_TYPES.ORGANIZATION &&
    account.organization?.approvalStatus === 'suspended'
  ) {
    const reason = account.organization.suspendedReason
      ? ` Reason: ${account.organization.suspendedReason}`
      : '';
    throw new ApiError(
      403,
      `This organization account is currently suspended.${reason} Please contact platform support.`,
      { code: 'ORG_SUSPENDED' }
    );
  }

  if (account.accountType !== accountType) {
    const expectedTab =
      account.accountType === ACCOUNT_TYPES.ORGANIZATION ? 'Organization' : 'Individual User';
    throw new ApiError(
      403,
      `This email belongs to an ${expectedTab} account. Please switch to the ${expectedTab} login tab.`,
      {
        code: 'WRONG_ACCOUNT_TYPE',
        details: { correctAccountType: account.accountType },
      }
    );
  }

  if (!account.passwordHash) {
    throw new ApiError(
      400,
      'This account does not have a password set yet. Please sign in with Google or use Forgot Password.',
      { code: 'PASSWORD_NOT_SET' }
    );
  }

  const matches = await account.comparePassword(password);
  if (!matches) {
    throw new ApiError(401, 'Invalid email or password.', { code: 'INVALID_CREDENTIALS' });
  }

  account.lastLoginAt = new Date();
  account.lastLoginProvider = AUTH_PROVIDERS.LOCAL;
  await account.save();

  const sessionBundle = await sessionService.createSession(account, req, { rememberMe });
  return { account, ...sessionBundle };
}

async function loginDemoAccount(accountType, req) {
  if (!env.demo.enabled) {
    throw new ApiError(404, 'Demo login is disabled in this environment.', { code: 'NOT_FOUND' });
  }

  const email = accountType === ACCOUNT_TYPES.ORGANIZATION ? env.demo.orgEmail : env.demo.userEmail;
  const account = await Account.findOne({ email, accountType });

  if (!account) {
    throw new ApiError(
      404,
      'Demo account not found. Run "npm run seed:demo" or set SEED_DEMO_USERS=true in .env.',
      { code: 'DEMO_NOT_SEEDED' }
    );
  }

  account.lastLoginAt = new Date();
  account.lastLoginProvider = AUTH_PROVIDERS.LOCAL;
  await account.save();

  const sessionBundle = await sessionService.createSession(account, req, { rememberMe: false });
  return { account, ...sessionBundle };
}

// =============================================================================
// INDIVIDUAL USER — EMAIL OTP REGISTRATION
// =============================================================================

async function sendUserRegistrationOtp({ email }) {
  const normalizedEmail = String(email).toLowerCase().trim();
  const existing = await Account.findOne({ email: normalizedEmail }).lean();

  if (existing) {
    const label =
      existing.accountType === ACCOUNT_TYPES.ORGANIZATION ? 'organization account' : 'user account';
    throw new ApiError(
      409,
      `An ${label} already exists for this email. Please sign in or reset your password.`,
      { code: 'EMAIL_EXISTS', details: { accountType: existing.accountType } }
    );
  }

  const otpInfo = await otpService.issueOtp({
    email: normalizedEmail,
    purpose: OTP_PURPOSES.USER_REGISTER,
    accountType: ACCOUNT_TYPES.USER,
    accountLabel: 'Individual User Account',
  });

  return {
    email: normalizedEmail,
    maskedEmail: maskEmail(normalizedEmail),
    ...otpInfo,
  };
}

async function verifyUserRegistrationOtp({ email, otp }) {
  const normalizedEmail = String(email).toLowerCase().trim();
  await otpService.verifyOtp({
    email: normalizedEmail,
    purpose: OTP_PURPOSES.USER_REGISTER,
    code: otp,
  });

  const { rawToken, expiresAt } = await tokenService.createActionToken({
    purpose: ACTION_TOKEN_PURPOSES.USER_REGISTER_VERIFIED,
    email: normalizedEmail,
    accountType: ACCOUNT_TYPES.USER,
    ttlMinutes: 15,
  });

  return { rawToken, expiresAt, email: normalizedEmail };
}

async function completeUserEmailRegistration(
  { rawToken, fullName, phone = '', password },
  req
) {
  const tokenDoc = await tokenService.consumeActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.USER_REGISTER_VERIFIED
  );

  const existing = await Account.findOne({ email: tokenDoc.email }).lean();
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists. Please sign in.', {
      code: 'EMAIL_EXISTS',
    });
  }

  try {
    const account = new Account({
      accountType: ACCOUNT_TYPES.USER,
      email: tokenDoc.email,
      fullName: fullName.trim(),
      phone: phone.trim(),
      authProviders: [AUTH_PROVIDERS.LOCAL],
      emailVerified: true,
      emailVerifiedAt: new Date(),
      lastLoginAt: new Date(),
      lastLoginProvider: AUTH_PROVIDERS.LOCAL,
    });
    await account.setPassword(password);
    await account.save();

    mailService
      .sendWelcomeEmail({ to: account.email, name: account.displayName, accountType: account.accountType })
      .catch((err) => console.warn('[Mail] Welcome email failed:', err.message));

    const sessionBundle = await sessionService.createSession(account, req, { rememberMe: false });
    return { account, ...sessionBundle };
  } catch (err) {
    throw handleDuplicateKey(err);
  }
}

// =============================================================================
// GOOGLE OAUTH 2.0 SIGNUP & LOGIN (UNIFIED ACCOUNT — USER & ORGANIZATION)
// =============================================================================

async function handleGoogleProfile(profile, req, expectedAccountType = ACCOUNT_TYPES.USER) {
  const normalizedEmail = profile.email.toLowerCase().trim();
  const targetType =
    expectedAccountType === ACCOUNT_TYPES.ORGANIZATION
      ? ACCOUNT_TYPES.ORGANIZATION
      : ACCOUNT_TYPES.USER;
  const byGoogleId = await Account.findOne({ googleId: profile.googleId });
  const byEmail = byGoogleId || (await Account.findOne({ email: normalizedEmail }));

  if (byEmail) {
    if (byEmail.accountType !== targetType) {
      const actualLabel =
        byEmail.accountType === ACCOUNT_TYPES.ORGANIZATION ? 'Organization' : 'Individual User';
      return {
        status: 'error',
        errorMessage: `This email is registered as an ${actualLabel} account. Please switch to the ${actualLabel} tab to continue with Google.`,
      };
    }

    if (!byEmail.isActive) {
      return {
        status: 'error',
        errorMessage: 'This account has been deactivated. Please contact support.',
      };
    }

    if (
      byEmail.accountType === ACCOUNT_TYPES.ORGANIZATION &&
      byEmail.organization?.approvalStatus === 'suspended'
    ) {
      const reason = byEmail.organization.suspendedReason
        ? ` Reason: ${byEmail.organization.suspendedReason}`
        : '';
      return {
        status: 'error',
        errorMessage: `This organization account is currently suspended.${reason} Please contact platform support.`,
      };
    }

    // Link Google provider to existing account seamlessly (no duplicates!)
    if (!byEmail.googleId) {
      byEmail.googleId = profile.googleId;
    }
    if (!byEmail.hasProvider(AUTH_PROVIDERS.GOOGLE)) {
      byEmail.authProviders.push(AUTH_PROVIDERS.GOOGLE);
    }
    if (!byEmail.emailVerified) {
      byEmail.emailVerified = true;
      byEmail.emailVerifiedAt = new Date();
    }
    if (!byEmail.avatarUrl && profile.avatarUrl) {
      byEmail.avatarUrl = profile.avatarUrl;
    }

    byEmail.lastLoginAt = new Date();
    byEmail.lastLoginProvider = AUTH_PROVIDERS.GOOGLE;
    await byEmail.save();

    const sessionBundle = await sessionService.createSession(byEmail, req, { rememberMe: true });
    return { status: 'authenticated', account: byEmail, ...sessionBundle };
  }

  // Brand-new account: store verified Google profile in a single-use ActionToken until setup completes
  const { rawToken, expiresAt } = await tokenService.createActionToken({
    purpose: ACTION_TOKEN_PURPOSES.GOOGLE_ONBOARDING,
    email: normalizedEmail,
    accountType: targetType,
    ttlMinutes: 15,
    payload: {
      googleId: profile.googleId,
      fullName: profile.fullName,
      avatarUrl: profile.avatarUrl,
      email: normalizedEmail,
    },
  });

  return { status: 'onboarding', accountType: targetType, rawToken, expiresAt, profile };
}

async function completeGoogleSignup(
  { rawToken, fullName, phone = '', password },
  req
) {
  const tokenDoc = await tokenService.consumeActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.GOOGLE_ONBOARDING,
    ACCOUNT_TYPES.USER
  );

  const googleData = tokenDoc.payload || {};
  const existing = await Account.findOne({
    $or: [{ email: tokenDoc.email }, { googleId: googleData.googleId }],
  }).lean();

  if (existing) {
    throw new ApiError(
      409,
      'An account with this email or Google profile already exists. Please sign in instead.',
      { code: 'EMAIL_EXISTS' }
    );
  }

  try {
    const account = new Account({
      accountType: ACCOUNT_TYPES.USER,
      email: tokenDoc.email,
      googleId: googleData.googleId,
      avatarUrl: googleData.avatarUrl || '',
      fullName: (fullName || googleData.fullName || '').trim(),
      phone: phone.trim(),
      authProviders: [AUTH_PROVIDERS.GOOGLE, AUTH_PROVIDERS.LOCAL],
      emailVerified: true,
      emailVerifiedAt: new Date(),
      lastLoginAt: new Date(),
      lastLoginProvider: AUTH_PROVIDERS.GOOGLE,
    });
    await account.setPassword(password);
    await account.save();

    mailService
      .sendWelcomeEmail({ to: account.email, name: account.displayName, accountType: account.accountType })
      .catch((err) => console.warn('[Mail] Welcome email failed:', err.message));

    const sessionBundle = await sessionService.createSession(account, req, { rememberMe: true });
    return { account, ...sessionBundle };
  } catch (err) {
    throw handleDuplicateKey(err);
  }
}

async function completeGoogleOrganizationSignup(
  { rawToken, organizationName, organizationType, contactPerson, password },
  req
) {
  const tokenDoc = await tokenService.consumeActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.GOOGLE_ONBOARDING,
    ACCOUNT_TYPES.ORGANIZATION
  );

  const googleData = tokenDoc.payload || {};
  const existing = await Account.findOne({
    $or: [{ email: tokenDoc.email }, { googleId: googleData.googleId }],
  }).lean();

  if (existing) {
    throw new ApiError(
      409,
      'An account with this email or Google profile already exists. Please sign in instead.',
      { code: 'EMAIL_EXISTS' }
    );
  }

  const resolvedContact = (contactPerson || googleData.fullName || '').trim();
  try {
    const account = new Account({
      accountType: ACCOUNT_TYPES.ORGANIZATION,
      email: tokenDoc.email,
      googleId: googleData.googleId,
      avatarUrl: googleData.avatarUrl || '',
      fullName: resolvedContact,
      organization: {
        name: organizationName.trim(),
        type: organizationType,
        contactPerson: resolvedContact,
        slug: slugifyOrgName(organizationName),
      },
      authProviders: [AUTH_PROVIDERS.GOOGLE, AUTH_PROVIDERS.LOCAL],
      emailVerified: true,
      emailVerifiedAt: new Date(),
      lastLoginAt: new Date(),
      lastLoginProvider: AUTH_PROVIDERS.GOOGLE,
    });
    await account.setPassword(password);
    await account.save();

    mailService
      .sendWelcomeEmail({
        to: account.email,
        name: account.organization.name,
        accountType: account.accountType,
      })
      .catch((err) => console.warn('[Mail] Welcome email failed:', err.message));

    const sessionBundle = await sessionService.createSession(account, req, { rememberMe: true });
    return { account, ...sessionBundle };
  } catch (err) {
    throw handleDuplicateKey(err);
  }
}

// =============================================================================
// ORGANIZATION — EMAIL OTP REGISTRATION
// =============================================================================

async function sendOrganizationRegistrationOtp({
  organizationName,
  officialEmail,
  organizationType,
  contactPerson,
}) {
  const normalizedEmail = String(officialEmail).toLowerCase().trim();
  const existing = await Account.findOne({ email: normalizedEmail }).lean();

  if (existing) {
    const label =
      existing.accountType === ACCOUNT_TYPES.ORGANIZATION ? 'organization account' : 'individual account';
    throw new ApiError(
      409,
      `An ${label} is already registered with this email address. Please sign in instead.`,
      { code: 'EMAIL_EXISTS' }
    );
  }

  const orgPayload = {
    name: organizationName.trim(),
    type: organizationType,
    contactPerson: contactPerson.trim(),
    slug: slugifyOrgName(organizationName),
  };

  const otpInfo = await otpService.issueOtp({
    email: normalizedEmail,
    purpose: OTP_PURPOSES.ORG_REGISTER,
    accountType: ACCOUNT_TYPES.ORGANIZATION,
    payload: orgPayload,
    recipientName: orgPayload.contactPerson,
    accountLabel: 'Organization Account',
  });

  return {
    email: normalizedEmail,
    maskedEmail: maskEmail(normalizedEmail),
    organizationName: orgPayload.name,
    ...otpInfo,
  };
}

async function verifyOrganizationRegistrationOtp({ officialEmail, otp }) {
  const normalizedEmail = String(officialEmail).toLowerCase().trim();
  const challenge = await otpService.verifyOtp({
    email: normalizedEmail,
    purpose: OTP_PURPOSES.ORG_REGISTER,
    code: otp,
  });

  const { rawToken, expiresAt } = await tokenService.createActionToken({
    purpose: ACTION_TOKEN_PURPOSES.ORG_REGISTER_VERIFIED,
    email: normalizedEmail,
    accountType: ACCOUNT_TYPES.ORGANIZATION,
    payload: challenge.payload,
    ttlMinutes: 15,
  });

  return {
    rawToken,
    expiresAt,
    email: normalizedEmail,
    organization: challenge.payload,
  };
}

async function completeOrganizationRegistration({ rawToken, password }, req) {
  const tokenDoc = await tokenService.consumeActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.ORG_REGISTER_VERIFIED
  );

  const existing = await Account.findOne({ email: tokenDoc.email }).lean();
  if (existing) {
    throw new ApiError(409, 'An account with this email already exists. Please sign in.', {
      code: 'EMAIL_EXISTS',
    });
  }

  const orgData = tokenDoc.payload || {};
  try {
    const account = new Account({
      accountType: ACCOUNT_TYPES.ORGANIZATION,
      email: tokenDoc.email,
      fullName: orgData.contactPerson || '',
      organization: {
        name: orgData.name,
        type: orgData.type,
        contactPerson: orgData.contactPerson,
        slug: orgData.slug || slugifyOrgName(orgData.name),
      },
      authProviders: [AUTH_PROVIDERS.LOCAL],
      emailVerified: true,
      emailVerifiedAt: new Date(),
      lastLoginAt: new Date(),
      lastLoginProvider: AUTH_PROVIDERS.LOCAL,
    });
    await account.setPassword(password);
    await account.save();

    mailService
      .sendWelcomeEmail({ to: account.email, name: account.organization.name, accountType: account.accountType })
      .catch((err) => console.warn('[Mail] Welcome email failed:', err.message));

    const sessionBundle = await sessionService.createSession(account, req, { rememberMe: false });
    return { account, ...sessionBundle };
  } catch (err) {
    throw handleDuplicateKey(err);
  }
}

// =============================================================================
// FORGOT PASSWORD — BOTH ACCOUNT TYPES
// =============================================================================

async function sendPasswordResetOtp({ email, accountType }) {
  const normalizedEmail = String(email).toLowerCase().trim();
  const account = await Account.findOne({ email: normalizedEmail });

  // Prevent email enumeration in production by always responding neutrally
  const genericResponse = {
    email: normalizedEmail,
    maskedEmail: maskEmail(normalizedEmail),
    expiresInSeconds: env.otp.expiryMinutes * 60,
    resendCooldownSeconds: env.otp.resendCooldownSeconds,
    devOtp: null,
  };

  if (!account || !account.isActive) {
    if (env.isDevelopment) {
      console.log(`[Forgot Password] No active account found for ${normalizedEmail} (selected: ${accountType}).`);
    }
    return genericResponse;
  }

  const accountLabel =
    account.accountType === ACCOUNT_TYPES.ORGANIZATION ? 'Organization Account' : 'Individual User Account';

  const otpInfo = await otpService.issueOtp({
    email: normalizedEmail,
    purpose: OTP_PURPOSES.PASSWORD_RESET,
    accountType: account.accountType,
    payload: { accountId: account._id.toString(), accountType: account.accountType },
    recipientName: account.displayName,
    accountLabel,
  });

  return {
    email: normalizedEmail,
    maskedEmail: maskEmail(normalizedEmail),
    ...otpInfo,
  };
}

async function verifyPasswordResetOtp({ email, otp }) {
  const normalizedEmail = String(email).toLowerCase().trim();
  const challenge = await otpService.verifyOtp({
    email: normalizedEmail,
    purpose: OTP_PURPOSES.PASSWORD_RESET,
    code: otp,
  });

  const { rawToken, expiresAt } = await tokenService.createActionToken({
    purpose: ACTION_TOKEN_PURPOSES.PASSWORD_RESET_VERIFIED,
    email: normalizedEmail,
    accountType: challenge.accountType,
    payload: challenge.payload,
    ttlMinutes: 15,
  });

  return {
    rawToken,
    expiresAt,
    email: normalizedEmail,
    accountType: challenge.accountType,
  };
}

async function resetPassword({ rawToken, password }) {
  const tokenDoc = await tokenService.consumeActionToken(
    rawToken,
    ACTION_TOKEN_PURPOSES.PASSWORD_RESET_VERIFIED
  );

  const account = await Account.findOne({ email: tokenDoc.email }).select('+passwordHash');
  if (!account || !account.isActive) {
    throw new ApiError(404, 'Account not found or inactive.', { code: 'ACCOUNT_NOT_FOUND' });
  }

  await account.setPassword(password);
  account.tokenVersion = (account.tokenVersion || 0) + 1;
  await account.save();

  // Revoke all existing sessions for security
  await sessionService.revokeAllSessions(account._id, { reason: 'password_reset' });

  mailService
    .sendPasswordChangedEmail({ to: account.email, name: account.displayName })
    .catch((err) => console.warn('[Mail] Password changed email failed:', err.message));

  return { accountType: account.accountType };
}

// =============================================================================
// AUTHENTICATED — CHANGE PASSWORD
// =============================================================================

async function changePassword({ accountId, currentSessionId, currentPassword, newPassword }) {
  const account = await Account.findById(accountId).select('+passwordHash');
  if (!account) {
    throw new ApiError(404, 'Account not found.');
  }

  const valid = await account.comparePassword(currentPassword);
  if (!valid) {
    throw new ApiError(400, 'Current password is incorrect.', { code: 'CURRENT_PASSWORD_INVALID' });
  }

  const sameAsOld = await account.comparePassword(newPassword);
  if (sameAsOld) {
    throw new ApiError(400, 'New password must be different from your current password.', {
      code: 'PASSWORD_UNCHANGED',
    });
  }

  await account.setPassword(newPassword);
  account.tokenVersion = (account.tokenVersion || 0) + 1;
  await account.save();

  // Revoke all other sessions while keeping the caller signed in cleanly
  const revokedCount = await sessionService.revokeAllSessions(account._id, {
    exceptSessionId: currentSessionId,
    reason: 'password_changed',
  });

  mailService
    .sendPasswordChangedEmail({ to: account.email, name: account.displayName })
    .catch((err) => console.warn('[Mail] Password changed email failed:', err.message));

  return { account, revokedCount };
}

module.exports = {
  loginWithPassword,
  loginDemoAccount,
  sendUserRegistrationOtp,
  verifyUserRegistrationOtp,
  completeUserEmailRegistration,
  handleGoogleProfile,
  completeGoogleSignup,
  completeGoogleOrganizationSignup,
  sendOrganizationRegistrationOtp,
  verifyOrganizationRegistrationOtp,
  completeOrganizationRegistration,
  sendPasswordResetOtp,
  verifyPasswordResetOtp,
  resetPassword,
  changePassword,
};
