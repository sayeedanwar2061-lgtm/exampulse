const crypto = require('crypto');
const mongoose = require('mongoose');
const Certificate = require('../models/Certificate');
const Exam = require('../../exam_authoring/models/Exam');
const ExamAttempt = require('../../exam_runner/models/ExamAttempt');
const ApiError = require('../../utils/ApiError');

function isResultReleased(exam, now = new Date()) {
  const vis = exam?.resultRules?.visibility || 'after_exam_ends';
  if (vis === 'immediate') return true;
  if (vis === 'manual') return false;
  if (vis === 'scheduled_date') {
    return Boolean(exam.resultRules?.publishAt && new Date(exam.resultRules.publishAt) <= now);
  }
  if (exam.status === 'completed') return true;
  if (exam.timing?.endsAt && new Date(exam.timing.endsAt) <= now) return true;
  return false;
}

function computeGradeLabel(percentage, passed) {
  const pct = Number(percentage || 0);
  if (!passed) return 'Participation';
  if (pct >= 85) return 'Distinction';
  if (pct >= 70) return 'First Class';
  if (pct >= 55) return 'Merit';
  return 'Qualified';
}

function generateCertificateCode() {
  const year = new Date().getFullYear();
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `EP-${year}-${rand}`;
}

/**
 * Generates a deterministic, CSP-safe SVG credential verification matrix with
 * standard 3-corner finder patterns seeded by SHA-256 of the verification URL.
 */
function buildCredentialMatrixSvg(payloadText) {
  const size = 21;
  const hash = crypto.createHash('sha256').update(String(payloadText || '')).digest();
  const cells = [];

  const isFinder = (r, c) => {
    const inTopLeft = r < 7 && c < 7;
    const inTopRight = r < 7 && c >= size - 7;
    const inBottomLeft = r >= size - 7 && c < 7;
    if (!inTopLeft && !inTopRight && !inBottomLeft) return null;

    const lr = r >= size - 7 ? r - (size - 7) : r;
    const lc = c >= size - 7 ? c - (size - 7) : c;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  };

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      const f = isFinder(r, c);
      let dark = false;
      if (f !== null) {
        dark = f;
      } else if ((r === 7 && (c < 8 || c >= size - 8)) || (c === 7 && (r < 8 || r >= size - 8))) {
        dark = false;
      } else {
        const idx = r * size + c;
        const byte = hash[idx % hash.length];
        dark = ((byte >> (idx % 8)) & 1) === 1;
      }
      if (dark) {
        cells.push(`<rect x="${c + 1}" y="${r + 1}" width="1" height="1" rx="0.15"/>`);
      }
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + 2} ${size + 2}" class="size-full" shape-rendering="crispEdges"><rect width="${size + 2}" height="${size + 2}" fill="#ffffff" rx="2"/><g fill="currentColor">${cells.join('')}</g></svg>`;
}

function buildSectionBreakdown(attempt, exam) {
  const secTitleMap = new Map();
  for (const s of exam.sections || []) {
    secTitleMap.set(String(s.sectionId), s.title || 'Section');
  }
  const agg = new Map();
  for (const s of attempt.sections || []) {
    agg.set(String(s.sectionId), {
      title: s.title || secTitleMap.get(String(s.sectionId)) || 'Section',
      obtained: 0,
      total: 0,
      correct: 0,
      totalQuestions: 0,
    });
  }
  for (const r of attempt.responses || []) {
    const sid = String(r.sectionId || 'default');
    if (!agg.has(sid)) {
      agg.set(sid, {
        title: secTitleMap.get(sid) || 'General',
        obtained: 0,
        total: 0,
        correct: 0,
        totalQuestions: 0,
      });
    }
    const bucket = agg.get(sid);
    bucket.obtained = Number((bucket.obtained + Number(r.marksAwarded || 0)).toFixed(2));
    bucket.total = Number((bucket.total + Number(r.marks || 0)).toFixed(2));
    bucket.totalQuestions += 1;
    if (r.isCorrect === true) bucket.correct += 1;
  }
  return Array.from(agg.values());
}

async function createCertificateFromAttempt(attempt, exam, { force = false } = {}) {
  const existing = await Certificate.findOne({ attempt: attempt._id }).lean();
  if (existing) {
    if (force && existing.status === 'revoked') {
      const updated = await Certificate.findByIdAndUpdate(
        existing._id,
        { $set: { status: 'issued', revokedAt: null, revokeReason: '', issuedAt: new Date() } },
        { new: true }
      ).lean();
      return updated;
    }
    return existing;
  }

  const orgName =
    exam.organization?.organization?.name || exam.organization?.fullName || 'ExamPulse Institute';
  const candidateName = attempt.candidate?.fullName || 'Candidate';
  const candidateEmail = attempt.candidate?.email || '';
  const passed = Boolean(attempt.score?.passed);
  const pct = Number(attempt.score?.percentage ?? 0);

  let rank = null;
  let totalParticipants = null;
  let percentile = null;
  if (exam.resultRules?.showRankAndPercentile !== false) {
    const [totalP, betterCount] = await Promise.all([
      ExamAttempt.countDocuments({ exam: exam._id, status: { $ne: 'in_progress' } }),
      ExamAttempt.countDocuments({
        exam: exam._id,
        status: { $ne: 'in_progress' },
        'score.obtained': { $gt: attempt.score?.obtained ?? 0 },
      }),
    ]);
    rank = betterCount + 1;
    totalParticipants = totalP;
    percentile =
      totalP > 1 ? Number((((totalP - rank) / (totalP - 1)) * 100).toFixed(1)) : 100;
  }

  const certCfg = exam.certificate || {};
  const doc = await Certificate.create({
    certificateCode: generateCertificateCode(),
    attempt: attempt._id,
    exam: exam._id,
    candidate: attempt.candidate._id || attempt.candidate,
    organization: exam.organization._id || exam.organization,
    candidateName,
    candidateEmail,
    examTitle: exam.title,
    examType: exam.examType || 'scheduled',
    organizationName: orgName,
    isOrgVerified: Boolean(exam.organization?.organization?.isBlueTickVerified),
    syllabusTitle: exam.syllabus?.title || '',
    certificateTitle: certCfg.title || 'Certificate of Achievement',
    signatoryName: certCfg.signatoryName || orgName,
    signatoryTitle: certCfg.signatoryTitle || 'Controller of Examinations',
    theme: certCfg.theme || 'navy_gold',
    scoreObtained: Number(attempt.score?.obtained ?? 0),
    scoreTotal: Number(attempt.score?.total ?? 0),
    percentage: pct,
    passed,
    passingPercentage: Number(exam.scoring?.passingPercentage ?? 40),
    gradeLabel: computeGradeLabel(pct, passed),
    rank,
    totalParticipants,
    percentile,
    correctCount: Number(attempt.score?.correctCount ?? 0),
    incorrectCount: Number(attempt.score?.incorrectCount ?? 0),
    unattemptedCount: Number(attempt.score?.unattemptedCount ?? 0),
    timeSpentSeconds: Number(attempt.timeSpentSeconds ?? 0),
    examSubmittedAt: attempt.submittedAt || attempt.updatedAt || new Date(),
    sectionBreakdown: buildSectionBreakdown(attempt, exam),
    status: 'issued',
    issuedAt: new Date(),
  });

  return doc.toObject();
}

async function issueOrGetCertificateForAttempt(account, attemptId) {
  if (!mongoose.Types.ObjectId.isValid(attemptId)) {
    throw new ApiError(404, 'Attempt not found.');
  }

  const attempt = await ExamAttempt.findById(attemptId)
    .populate('candidate', 'fullName email')
    .lean();
  if (!attempt) throw new ApiError(404, 'Attempt not found.');
  if (attempt.status === 'in_progress') {
    throw new ApiError(400, 'Certificate is only available after exam submission.');
  }

  const accountIdStr = account._id.toString();
  const isCandidate = attempt.candidate?._id?.toString() === accountIdStr || attempt.candidate?.toString() === accountIdStr;
  const isOrgOwner = attempt.organization?.toString() === accountIdStr;
  if (!isCandidate && !isOrgOwner) {
    throw new ApiError(403, 'You do not have permission to view this certificate.');
  }

  const exam = await Exam.findById(attempt.exam)
    .populate('organization', 'fullName organization.name organization.isBlueTickVerified')
    .populate('syllabus', 'title')
    .lean();
  if (!exam) throw new ApiError(404, 'Exam not found.');

  if (isCandidate && !isOrgOwner) {
    if (!isResultReleased(exam, new Date())) {
      throw new ApiError(403, 'Results have not been released yet.');
    }
    if (!exam.resultRules?.allowCertificate) {
      throw new ApiError(403, 'Certificates are not enabled for this exam.');
    }
    const criteria = exam.certificate?.criteria || 'all_submitted';
    if (criteria === 'passed_only' && !attempt.score?.passed) {
      throw new ApiError(403, 'Only candidates who pass this exam qualify for a certificate.');
    }
  }

  const cert = await createCertificateFromAttempt(attempt, exam, { force: false });
  return {
    certificate: cert,
    qrSvg: buildCredentialMatrixSvg(`/verify/${cert.certificateCode}`),
    isOrgOwner,
  };
}

async function orgIssueForAttempt(orgId, examId, attemptId) {
  if (!mongoose.Types.ObjectId.isValid(examId) || !mongoose.Types.ObjectId.isValid(attemptId)) {
    throw new ApiError(404, 'Exam or attempt not found.');
  }
  const exam = await Exam.findOne({ _id: examId, organization: orgId })
    .populate('organization', 'fullName organization.name organization.isBlueTickVerified')
    .populate('syllabus', 'title')
    .lean();
  if (!exam) throw new ApiError(404, 'Exam not found.');

  const attempt = await ExamAttempt.findOne({ _id: attemptId, exam: exam._id })
    .populate('candidate', 'fullName email')
    .lean();
  if (!attempt) throw new ApiError(404, 'Attempt not found.');
  if (attempt.status === 'in_progress') {
    throw new ApiError(400, 'Cannot issue certificate for an in-progress attempt.');
  }

  const cert = await createCertificateFromAttempt(attempt, exam, { force: true });
  return { certificate: cert };
}

async function orgRevokeCertificate(orgId, examId, attemptId, reason = '') {
  if (!mongoose.Types.ObjectId.isValid(examId) || !mongoose.Types.ObjectId.isValid(attemptId)) {
    throw new ApiError(404, 'Exam or attempt not found.');
  }
  const cert = await Certificate.findOneAndUpdate(
    { exam: examId, attempt: attemptId, organization: orgId },
    {
      $set: {
        status: 'revoked',
        revokedAt: new Date(),
        revokeReason: String(reason || '').trim().slice(0, 300),
      },
    },
    { new: true }
  ).lean();

  if (!cert) throw new ApiError(404, 'No issued certificate found for this attempt.');
  return { certificate: cert };
}

async function getPublicVerification(code) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) return null;
  const cert = await Certificate.findOne({ certificateCode: cleanCode }).lean();
  if (!cert) return null;
  return {
    certificate: cert,
    qrSvg: buildCredentialMatrixSvg(`/verify/${cert.certificateCode}`),
  };
}

module.exports = {
  issueOrGetCertificateForAttempt,
  orgIssueForAttempt,
  orgRevokeCertificate,
  getPublicVerification,
  buildCredentialMatrixSvg,
};
