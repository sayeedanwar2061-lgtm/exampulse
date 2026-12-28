const ApiError = require('../../utils/ApiError');

/**
 * MongoDB filter for questions currently eligible to appear in the Public Pool
 * or public mock test creation.
 *
 * 3 Visibility Types:
 * - 'private': NEVER public.
 * - 'public': Public immediately (unless an active/scheduled examLock is present).
 * - 'private_until_exam': Private until EITHER publicAfter <= now OR at least one examLock
 *   exists and ALL examLocks are completed (endsAt <= now). If neither publicAfter nor
 *   examLocks is set yet, it stays safely private until an exam finishes.
 */
function buildPublicPoolQuery(now = new Date()) {
  const noActiveExamLock = {
    'sharing.examLocks': {
      $not: {
        $elemMatch: {
          $or: [
            { status: { $in: ['scheduled', 'active'] } },
            { endsAt: { $gt: now } },
          ],
        },
      },
    },
  };

  return {
    status: 'active',
    $or: [
      {
        'sharing.visibility': 'public',
        ...noActiveExamLock,
      },
      {
        'sharing.visibility': 'private_until_exam',
        ...noActiveExamLock,
        $or: [
          { 'sharing.publicAfter': { $lte: now } },
          {
            'sharing.examLocks.0': { $exists: true },
          },
        ],
        $and: [
          {
            $or: [
              { 'sharing.publicAfter': null },
              { 'sharing.publicAfter': { $exists: false } },
              { 'sharing.publicAfter': { $lte: now } },
            ],
          },
        ],
      },
    ],
  };
}

function hasActiveExamLock(question, now = new Date()) {
  const locks = Array.isArray(question?.sharing?.examLocks) ? question.sharing.examLocks : [];
  return locks.some(
    (lock) =>
      lock &&
      (['scheduled', 'active'].includes(lock.status) ||
        (lock.endsAt && new Date(lock.endsAt) > now))
  );
}

/**
 * Single source of truth for whether a question is currently open to the public pool
 * or public mock test creation.
 */
function isQuestionPubliclyAvailable(question, now = new Date()) {
  if (!question || question.status !== 'active') return false;
  const sharing = question.sharing || {};
  const vis = sharing.visibility || 'private';

  if (vis === 'private') return false;
  if (hasActiveExamLock(question, now)) return false;

  if (vis === 'public') return true;

  // 'private_until_exam'
  const hasPublicAfter = Boolean(sharing.publicAfter);
  if (hasPublicAfter && new Date(sharing.publicAfter) > now) {
    return false;
  }

  const locks = Array.isArray(sharing.examLocks) ? sharing.examLocks : [];
  const hasReleaseTrigger =
    (hasPublicAfter && new Date(sharing.publicAfter) <= now) || locks.length > 0;

  return hasReleaseTrigger;
}

function isEmbargoed(question, now = new Date()) {
  const vis = question?.sharing?.visibility || 'private';
  if (vis === 'private') return false;
  if (vis === 'public') return hasActiveExamLock(question, now);
  return !isQuestionPubliclyAvailable({ ...question, status: 'active' }, now);
}

function getEffectiveVisibilityState(question, now = new Date()) {
  const vis = question?.sharing?.visibility || 'private';
  if (vis === 'private') return 'private';
  if (vis === 'public') return hasActiveExamLock(question, now) ? 'private_until_exam' : 'public';
  return isQuestionPubliclyAvailable({ ...question, status: 'active' }, now)
    ? 'public'
    : 'private_until_exam';
}

function canOrgReadQuestion(orgId, question, now = new Date()) {
  if (!question || !orgId) return false;
  const ownerId = question.organization && question.organization._id
    ? question.organization._id.toString()
    : String(question.organization);
  if (ownerId === String(orgId)) return true;

  return isQuestionPubliclyAvailable(question, now);
}

function assertOrgCanRead(orgId, question, now = new Date()) {
  if (!canOrgReadQuestion(orgId, question, now)) {
    throw new ApiError(403, 'You do not have permission to access this question.', {
      code: 'QUESTION_FORBIDDEN',
    });
  }
}

function assertOrgCanWrite(orgId, question) {
  const ownerId = question.organization && question.organization._id
    ? question.organization._id.toString()
    : String(question.organization);
  if (ownerId !== String(orgId)) {
    throw new ApiError(403, 'Only the owning organization can modify this question.', {
      code: 'QUESTION_OWNER_ONLY',
    });
  }
}

module.exports = {
  buildPublicPoolQuery,
  hasActiveExamLock,
  isEmbargoed,
  isQuestionPubliclyAvailable,
  getEffectiveVisibilityState,
  canOrgReadQuestion,
  assertOrgCanRead,
  assertOrgCanWrite,
};
