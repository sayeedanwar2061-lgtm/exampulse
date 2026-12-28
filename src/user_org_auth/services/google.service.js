const { OAuth2Client } = require('google-auth-library');
const env = require('../../config/env');
const { randomToken } = require('../../utils/crypto');
const ApiError = require('../../utils/ApiError');

function createOAuthClient() {
  if (!env.google.configured) {
    throw new ApiError(503, 'Google Sign-In is not configured on this server.', {
      code: 'GOOGLE_NOT_CONFIGURED',
    });
  }
  return new OAuth2Client(
    env.google.clientId,
    env.google.clientSecret,
    env.google.callbackUrl
  );
}

const { ACCOUNT_TYPES } = require('../../config/constants');

function normalizeGoogleAccountType(accountType) {
  if (accountType === ACCOUNT_TYPES.ORGANIZATION) return ACCOUNT_TYPES.ORGANIZATION;
  if (accountType === 'superadmin') return 'superadmin';
  return ACCOUNT_TYPES.USER;
}

function buildAuthorizationUrl(intent = 'login', accountType = ACCOUNT_TYPES.USER) {
  const client = createOAuthClient();
  const nonce = randomToken(24);
  const safeType = normalizeGoogleAccountType(accountType);
  const statePayload = Buffer.from(
    JSON.stringify({ nonce, intent: intent === 'register' ? 'register' : 'login', accountType: safeType })
  ).toString('base64url');

  const url = client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'select_account',
    scope: ['openid', 'email', 'profile'],
    state: statePayload,
  });

  return { url, stateNonce: nonce, intent, accountType: safeType };
}

function parseState(rawState) {
  try {
    const parsed = JSON.parse(Buffer.from(String(rawState || ''), 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.nonce !== 'string') return null;
    return {
      nonce: parsed.nonce,
      intent: parsed.intent === 'register' ? 'register' : 'login',
      accountType: normalizeGoogleAccountType(parsed.accountType),
    };
  } catch {
    return null;
  }
}

async function exchangeCodeForProfile(code) {
  const client = createOAuthClient();
  const { tokens } = await client.getToken(code);

  if (!tokens.id_token) {
    throw new ApiError(400, 'Google did not return a valid identity token.', {
      code: 'GOOGLE_NO_ID_TOKEN',
    });
  }

  const ticket = await client.verifyIdToken({
    idToken: tokens.id_token,
    audience: env.google.clientId,
  });

  const payload = ticket.getPayload();
  if (!payload || !payload.email || !payload.sub) {
    throw new ApiError(400, 'Unable to read profile details from Google.', {
      code: 'GOOGLE_PROFILE_INCOMPLETE',
    });
  }

  if (!payload.email_verified) {
    throw new ApiError(400, 'Please verify your email address with Google before continuing.', {
      code: 'GOOGLE_EMAIL_UNVERIFIED',
    });
  }

  return {
    googleId: payload.sub,
    email: payload.email.toLowerCase().trim(),
    fullName: payload.name || payload.email.split('@')[0],
    avatarUrl: payload.picture || '',
    emailVerified: true,
  };
}

module.exports = {
  buildAuthorizationUrl,
  parseState,
  exchangeCodeForProfile,
};
