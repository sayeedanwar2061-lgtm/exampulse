const env = require('../../config/env');
const OtpChallenge = require('../models/OtpChallenge');
const mailService = require('../../services/mail.service');
const { generateNumericOtp, hashOtp, safeEqual } = require('../../utils/crypto');
const ApiError = require('../../utils/ApiError');

async function issueOtp({
  email,
  purpose,
  accountType,
  payload = null,
  recipientName = '',
  accountLabel = 'Account',
  shouldSendEmail = true,
}) {
  const normalizedEmail = String(email).toLowerCase().trim();
  const now = new Date();
  const existing = await OtpChallenge.findOne({ email: normalizedEmail, purpose });

  if (existing && existing.lastSentAt) {
    const elapsedSeconds = Math.floor((now.getTime() - existing.lastSentAt.getTime()) / 1000);
    if (elapsedSeconds < env.otp.resendCooldownSeconds) {
      const waitSeconds = env.otp.resendCooldownSeconds - elapsedSeconds;
      throw new ApiError(
        429,
        `Please wait ${waitSeconds}s before requesting a new verification code.`,
        {
          code: 'OTP_COOLDOWN',
          details: { retryAfterSeconds: waitSeconds },
        }
      );
    }
  }

  const otp = generateNumericOtp(env.otp.length);
  const otpHash = hashOtp(normalizedEmail, purpose, otp);
  const expiresAt = new Date(now.getTime() + env.otp.expiryMinutes * 60 * 1000);
  const mergedPayload = payload !== null ? payload : existing?.payload || {};

  if (shouldSendEmail) {
    await OtpChallenge.findOneAndUpdate(
      { email: normalizedEmail, purpose },
      {
        $set: {
          accountType,
          otpHash,
          attempts: 0,
          maxAttempts: env.otp.maxAttempts,
          lastSentAt: now,
          expiresAt,
          consumedAt: null,
          payload: mergedPayload,
        },
        $inc: { resendCount: 1 },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    try {
      await mailService.sendOtpEmail({
        to: normalizedEmail,
        otp,
        purpose,
        recipientName,
        accountLabel,
      });
    } catch (err) {
      // Do not lock the user in cooldown if email delivery failed
      if (existing) {
        await OtpChallenge.updateOne(
          { email: normalizedEmail, purpose },
          { $set: { lastSentAt: existing.lastSentAt || null } }
        ).catch(() => {});
      } else {
        await OtpChallenge.deleteOne({ email: normalizedEmail, purpose }).catch(() => {});
      }
      throw err;
    }
  }

  return {
    expiresInSeconds: env.otp.expiryMinutes * 60,
    resendCooldownSeconds: env.otp.resendCooldownSeconds,
    // Strictly null in production; exposed in development only if SHOW_DEV_OTP=true
    devOtp: shouldSendEmail && env.flags.showDevOtp ? otp : null,
  };
}

async function verifyOtp({ email, purpose, code }) {
  const normalizedEmail = String(email).toLowerCase().trim();
  const submittedCode = String(code || '').replace(/\s+/g, '');

  if (!new RegExp(`^\\d{${env.otp.length}}$`).test(submittedCode)) {
    throw new ApiError(400, `Please enter the ${env.otp.length}-digit verification code.`, {
      code: 'OTP_FORMAT',
    });
  }

  const challenge = await OtpChallenge.findOne({ email: normalizedEmail, purpose });
  if (!challenge || challenge.consumedAt) {
    throw new ApiError(400, 'No active verification code found. Please request a new code.', {
      code: 'OTP_NOT_FOUND',
    });
  }

  if (challenge.expiresAt <= new Date()) {
    await OtpChallenge.deleteOne({ _id: challenge._id });
    throw new ApiError(400, 'This verification code has expired. Please request a new one.', {
      code: 'OTP_EXPIRED',
    });
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    throw new ApiError(
      429,
      'Too many incorrect attempts. Please request a new verification code.',
      { code: 'OTP_LOCKED' }
    );
  }

  const expectedHash = hashOtp(normalizedEmail, purpose, submittedCode);
  if (!safeEqual(challenge.otpHash, expectedHash)) {
    challenge.attempts += 1;
    await challenge.save();
    const remaining = Math.max(0, challenge.maxAttempts - challenge.attempts);
    throw new ApiError(
      400,
      remaining > 0
        ? `Invalid verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`
        : 'Too many incorrect attempts. Please request a new verification code.',
      {
        code: 'OTP_INVALID',
        details: { attemptsRemaining: remaining },
      }
    );
  }

  // Mark consumed atomically to prevent concurrent replay
  const consumed = await OtpChallenge.findOneAndUpdate(
    { _id: challenge._id, consumedAt: null },
    { $set: { consumedAt: new Date() } },
    { new: true }
  );

  if (!consumed) {
    throw new ApiError(400, 'This verification code has already been used.', {
      code: 'OTP_USED',
    });
  }

  return consumed;
}

module.exports = { issueOtp, verifyOtp };
