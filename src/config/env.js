const dotenv = require('dotenv');
const crypto = require('crypto');

dotenv.config();

const parseBool = (value, fallback = false) => {
  if (value === undefined || value === null || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
};

const parseIntSafe = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const parseList = (value, fallback = []) => {
  if (!value || !String(value).trim()) return fallback;
  return String(value)
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
};

const nodeEnv = (process.env.NODE_ENV || 'development').trim().toLowerCase();
const isProduction = nodeEnv === 'production';
const isDevelopment = !isProduction;

// Use ephemeral secrets only in non-production if omitted so local onboarding never crashes,
// while strictly failing fast in production.
const rawAccessSecret = process.env.JWT_ACCESS_SECRET || '';
const rawRefreshSecret = process.env.JWT_REFRESH_SECRET || '';

const isWeakPlaceholder = (secret) =>
  !secret ||
  secret.length < 32 ||
  secret.toLowerCase().includes('replace-with-') ||
  secret.toLowerCase().includes('changeme');

if (isProduction) {
  const errors = [];
  if (isWeakPlaceholder(rawAccessSecret)) {
    errors.push('JWT_ACCESS_SECRET must be set to a random string of at least 32 characters in production.');
  }
  if (isWeakPlaceholder(rawRefreshSecret)) {
    errors.push('JWT_REFRESH_SECRET must be set to a random string of at least 32 characters in production.');
  }
  if (rawAccessSecret && rawRefreshSecret && rawAccessSecret === rawRefreshSecret) {
    errors.push('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be different values in production.');
  }
  if (!process.env.MONGODB_URI) {
    errors.push('MONGODB_URI is required in production.');
  }
  if (!process.env.APP_URL || !process.env.APP_URL.startsWith('https://')) {
    console.warn('[ENV WARNING] APP_URL should use https:// in production for secure cookies and OAuth redirects.');
  }
  if (errors.length > 0) {
    console.error('\n[FATAL ENV CONFIGURATION ERROR]');
    errors.forEach((err) => console.error(`  - ${err}`));
    process.exit(1);
  }
}

const jwtAccessSecret = rawAccessSecret || crypto.randomBytes(48).toString('hex');
const jwtRefreshSecret = rawRefreshSecret || crypto.randomBytes(48).toString('hex');
const internalHmacSecret = crypto
  .createHash('sha256')
  .update(`${jwtAccessSecret}:otp-action-hmac`)
  .digest('hex');

const appUrl = (process.env.APP_URL || `http://localhost:${parseIntSafe(process.env.PORT, 3000)}`).replace(/\/+$/, '');

const cookieSecureRaw = (process.env.COOKIE_SECURE || 'auto').trim().toLowerCase();
const cookieSecure =
  cookieSecureRaw === 'auto' ? isProduction : parseBool(cookieSecureRaw, isProduction);

const googleClientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
const googleClientSecret = (process.env.GOOGLE_CLIENT_SECRET || '').trim();
const googleConfigured = Boolean(googleClientId && googleClientSecret);

const rawMailMode = (process.env.MAIL_MODE || 'auto').trim().toLowerCase();
const smtpHost = (process.env.SMTP_HOST || '').trim();
const smtpUser = (process.env.SMTP_USER || '').trim();
const smtpPass = (process.env.SMTP_PASS || '').trim();
const smtpConfigured = Boolean(smtpHost && smtpUser && smtpPass);
const gmailRefreshToken = (process.env.GMAIL_REFRESH_TOKEN || '').trim();
const gmailApiConfigured = Boolean(googleClientId && googleClientSecret && gmailRefreshToken);

let mailMode = rawMailMode;
if (mailMode === 'auto') {
  if (gmailApiConfigured) mailMode = 'gmail_api';
  else if (smtpConfigured) mailMode = 'smtp';
  else if (isDevelopment) mailMode = 'console';
  else mailMode = 'smtp';
}

const rawAdminAccessSecret = (process.env.SUPERADMIN_JWT_ACCESS_SECRET || '').trim();
const rawAdminRefreshSecret = (process.env.SUPERADMIN_JWT_REFRESH_SECRET || '').trim();

const adminAccessSecret =
  rawAdminAccessSecret ||
  crypto.createHash('sha256').update(`${jwtAccessSecret}:superadmin-access`).digest('hex');
const adminRefreshSecret =
  rawAdminRefreshSecret ||
  crypto.createHash('sha256').update(`${jwtRefreshSecret}:superadmin-refresh`).digest('hex');

const ownerEmail = (
  process.env.SUPERADMIN_OWNER_EMAIL ||
  process.env.SUPERADMIN_EMAIL ||
  'sayeedanwar2061@gmail.com'
)
  .trim()
  .toLowerCase();

const extraAdminEmails = parseList(process.env.SUPERADMIN_EMAILS, [])
  .map((e) => e.toLowerCase())
  .filter((e) => e && e !== ownerEmail);

const rawSaltRounds = parseIntSafe(process.env.BCRYPT_SALT_ROUNDS, 12);
const bcryptSaltRounds = isProduction ? Math.max(10, rawSaltRounds) : Math.max(8, rawSaltRounds);

// Strictly force-disable all development/demo flags when NODE_ENV === 'production'
const isDemoLoginEnabled = isDevelopment && parseBool(process.env.ENABLE_DEMO_LOGIN, false);
const isDemoSeedEnabled = isDevelopment && parseBool(process.env.SEED_DEMO_USERS, false);
const isDevOtpVisible = isDevelopment && parseBool(process.env.SHOW_DEV_OTP, false);
const isDevGoogleMockEnabled =
  isDevelopment && !googleConfigured && parseBool(process.env.ENABLE_DEV_GOOGLE_MOCK, false);
const isDetailedErrors = isDevelopment && parseBool(process.env.ENABLE_DETAILED_ERRORS, true);

const env = Object.freeze({
  nodeEnv,
  isProduction,
  isDevelopment,

  app: Object.freeze({
    name: (process.env.APP_NAME || 'ExamPulse').trim(),
    tagline: (process.env.APP_TAGLINE || 'Secure Exam Portal Identity').trim(),
    url: appUrl,
    port: parseIntSafe(process.env.PORT, 3000),
    trustProxy: parseIntSafe(process.env.TRUST_PROXY, 0),
  }),

  db: Object.freeze({
    uri: (process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/exampulse_auth').trim(),
  }),

  jwt: Object.freeze({
    accessSecret: jwtAccessSecret,
    refreshSecret: jwtRefreshSecret,
    hmacSecret: internalHmacSecret,
    accessExpiresIn: (process.env.JWT_ACCESS_EXPIRES_IN || '15m').trim(),
    refreshExpiresDays: Math.max(1, parseIntSafe(process.env.JWT_REFRESH_EXPIRES_DAYS, 7)),
    refreshRememberDays: Math.max(1, parseIntSafe(process.env.JWT_REFRESH_REMEMBER_DAYS, 30)),
  }),

  cookies: Object.freeze({
    secure: cookieSecure,
    sameSite: (process.env.COOKIE_SAME_SITE || 'lax').trim().toLowerCase(),
    domain: (process.env.COOKIE_DOMAIN || '').trim() || undefined,
  }),

  cors: Object.freeze({
    origins: parseList(process.env.CORS_ORIGIN, [appUrl]),
  }),

  security: Object.freeze({
    bcryptSaltRounds,
  }),

  otp: Object.freeze({
    length: Math.min(8, Math.max(4, parseIntSafe(process.env.OTP_LENGTH, 6))),
    expiryMinutes: Math.max(2, parseIntSafe(process.env.OTP_EXPIRY_MINUTES, 10)),
    maxAttempts: Math.max(3, parseIntSafe(process.env.OTP_MAX_ATTEMPTS, 5)),
    resendCooldownSeconds: Math.max(15, parseIntSafe(process.env.OTP_RESEND_COOLDOWN_SECONDS, 60)),
  }),

  rateLimit: Object.freeze({
    windowMs: Math.max(1, parseIntSafe(process.env.RATE_LIMIT_WINDOW_MINUTES, 15)) * 60 * 1000,
    maxGlobal: Math.max(30, parseIntSafe(process.env.RATE_LIMIT_MAX_GLOBAL, 300)),
    maxAuth: Math.max(5, parseIntSafe(process.env.RATE_LIMIT_MAX_AUTH, 25)),
    maxOtp: Math.max(2, parseIntSafe(process.env.RATE_LIMIT_MAX_OTP, 6)),
  }),

  mail: Object.freeze({
    mode: isProduction && !['smtp', 'gmail_api'].includes(mailMode) ? 'smtp' : mailMode,
    smtpConfigured,
    gmailApiConfigured,
    gmailRefreshToken,
    host: smtpHost,
    port: parseIntSafe(process.env.SMTP_PORT, 587),
    secure: parseBool(process.env.SMTP_SECURE, false),
    user: smtpUser,
    pass: smtpPass,
    from: (process.env.MAIL_FROM || '"ExamPulse Security" <no-reply@exampulse.local>').trim(),
  }),

  google: Object.freeze({
    configured: googleConfigured,
    clientId: googleClientId,
    clientSecret: googleClientSecret,
    callbackUrl: (process.env.GOOGLE_CALLBACK_URL || `${appUrl}/auth/google/callback`).trim(),
  }),

  demo: Object.freeze({
    enabled: isDemoLoginEnabled,
    seedEnabled: isDemoSeedEnabled,
    userEmail: (process.env.DEMO_USER_EMAIL || 'alex.morgan@demo.exampulse.dev').trim().toLowerCase(),
    userPassword: process.env.DEMO_USER_PASSWORD || 'DemoUser@1234',
    orgEmail: (process.env.DEMO_ORG_EMAIL || 'admin@apexacademy.demo.dev').trim().toLowerCase(),
    orgPassword: process.env.DEMO_ORG_PASSWORD || 'DemoOrg@1234',
  }),

  superadmin: Object.freeze({
    accessSecret: adminAccessSecret,
    refreshSecret: adminRefreshSecret,
    accessExpiresIn: (process.env.SUPERADMIN_JWT_ACCESS_EXPIRES_IN || '15m').trim(),
    refreshExpiresDays: Math.max(1, parseIntSafe(process.env.SUPERADMIN_JWT_REFRESH_EXPIRES_DAYS, 7)),
    ownerEmail,
    extraEmails: extraAdminEmails,
    seedEmail: ownerEmail,
    seedPassword: process.env.SUPERADMIN_PASSWORD || '',
    seedName: (process.env.SUPERADMIN_NAME || 'Sayeed Anwar').trim(),
  }),

  flags: Object.freeze({
    showDevOtp: isDevOtpVisible,
    devGoogleMock: isDevGoogleMockEnabled,
    detailedErrors: isDetailedErrors,
  }),

  questions: Object.freeze({
    maxImportRows: Math.max(10, parseIntSafe(process.env.QUESTION_MAX_IMPORT_ROWS, 1000)),
    maxUploadBytes: Math.max(256 * 1024, parseIntSafe(process.env.QUESTION_MAX_IMAGE_BYTES, 5 * 1024 * 1024)),
  }),
});

module.exports = env;
