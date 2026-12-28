const crypto = require('crypto');
const env = require('../config/env');

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

function generateNumericOtp(length = 6) {
  let code = '';
  for (let i = 0; i < length; i += 1) {
    code += crypto.randomInt(0, 10).toString();
  }
  return code;
}

function hmacSha256(value, secret = env.jwt.hmacSecret) {
  return crypto.createHmac('sha256', secret).update(String(value)).digest('hex');
}

function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

function safeEqual(a, b) {
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function hashOtp(email, purpose, otp) {
  return hmacSha256(`${purpose}:${String(email).toLowerCase()}:${otp}`);
}

function maskEmail(email) {
  const [local, domain] = String(email || '').split('@');
  if (!domain) return email;
  if (local.length <= 2) return `${local[0] || '*'}*@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, local.length - 2))}${local.slice(-1)}@${domain}`;
}

module.exports = {
  randomToken,
  generateNumericOtp,
  hmacSha256,
  sha256,
  safeEqual,
  hashOtp,
  maskEmail,
};
