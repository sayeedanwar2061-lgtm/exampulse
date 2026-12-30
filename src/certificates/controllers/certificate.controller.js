const asyncHandler = require('../../utils/asyncHandler');
const certificateService = require('../services/certificate.service');

const renderCertificate = asyncHandler(async (req, res) => {
  const data = await certificateService.issueOrGetCertificateForAttempt(
    req.user,
    req.params.attemptId
  );
  const proto = req.get('x-forwarded-proto') || req.protocol;
  const verifyUrl = `${proto}://${req.get('host')}/verify/${data.certificate.certificateCode}`;
  return res.render('certificates/views/certificate', {
    title: `${data.certificate.certificateTitle} · ${data.certificate.candidateName}`,
    certificate: data.certificate,
    qrSvg: data.qrSvg,
    verifyUrl,
    isOrgOwner: data.isOrgOwner,
    flash: {},
  });
});

const renderPublicVerify = asyncHandler(async (req, res) => {
  const result = await certificateService.getPublicVerification(req.params.code);
  const proto = req.get('x-forwarded-proto') || req.protocol;
  const verifyUrl = result
    ? `${proto}://${req.get('host')}/verify/${result.certificate.certificateCode}`
    : '';
  return res.render('certificates/views/verify', {
    title: result
      ? `Verify ${result.certificate.certificateCode}`
      : 'Certificate Verification',
    code: String(req.params.code || '').trim().toUpperCase(),
    certificate: result ? result.certificate : null,
    qrSvg: result ? result.qrSvg : '',
    verifyUrl,
    flash: {},
  });
});

const orgIssueCertificate = asyncHandler(async (req, res) => {
  const data = await certificateService.orgIssueForAttempt(
    req.user._id,
    req.params.id,
    req.params.attemptId
  );
  return res.json({ success: true, data });
});

const orgRevokeCertificate = asyncHandler(async (req, res) => {
  const data = await certificateService.orgRevokeCertificate(
    req.user._id,
    req.params.id,
    req.params.attemptId,
    req.body?.reason
  );
  return res.json({ success: true, data });
});

const getCertificateJson = asyncHandler(async (req, res) => {
  const data = await certificateService.issueOrGetCertificateForAttempt(
    req.user,
    req.params.attemptId
  );
  const proto = req.get('x-forwarded-proto') || req.protocol;
  const verifyUrl = `${proto}://${req.get('host')}/verify/${data.certificate.certificateCode}`;
  return res.json({
    success: true,
    data: {
      certificate: data.certificate,
      qrSvg: data.qrSvg,
      verifyUrl,
    },
  });
});

module.exports = {
  renderCertificate,
  getCertificateJson,
  renderPublicVerify,
  orgIssueCertificate,
  orgRevokeCertificate,
};
