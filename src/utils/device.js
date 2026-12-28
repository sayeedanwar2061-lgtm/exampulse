function parseDeviceInfo(userAgent = '') {
  const ua = String(userAgent);

  let browser = 'Unknown browser';
  if (/Edg\//i.test(ua)) browser = 'Microsoft Edge';
  else if (/OPR\/|Opera/i.test(ua)) browser = 'Opera';
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua) && !/Chrome\//i.test(ua)) browser = 'Safari';
  else if (/curl/i.test(ua)) browser = 'cURL Client';

  let os = 'Unknown OS';
  if (/Windows NT 10\.0|Windows NT 11\.0/i.test(ua)) os = 'Windows';
  else if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/iPhone|iPad|iPod/i.test(ua)) os = 'iOS';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let deviceType = 'desktop';
  if (/Mobile|iPhone|Android.*Mobile/i.test(ua)) deviceType = 'mobile';
  else if (/iPad|Tablet/i.test(ua)) deviceType = 'tablet';

  return {
    browser,
    os,
    deviceType,
    label: `${browser} on ${os}`,
    userAgent: ua.slice(0, 300),
  };
}

function getClientIp(req) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && req.app.get('trust proxy')) {
    return forwarded.split(',')[0].trim();
  }
  const rawIp = req.ip || req.socket?.remoteAddress || 'unknown';
  return rawIp === '::1' ? '127.0.0.1' : rawIp.replace(/^::ffff:/, '');
}

module.exports = { parseDeviceInfo, getClientIp };
