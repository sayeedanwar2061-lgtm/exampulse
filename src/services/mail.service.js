const nodemailer = require('nodemailer');
const { OAuth2Client } = require('google-auth-library');
const env = require('../config/env');

let cachedTransporter = null;
let cachedGmailClient = null;

function getGmailClient() {
  if (cachedGmailClient) return cachedGmailClient;
  if (!env.mail.gmailApiConfigured) {
    throw new Error('Gmail API is not configured. Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, and GMAIL_REFRESH_TOKEN.');
  }
  const client = new OAuth2Client(env.google.clientId, env.google.clientSecret);
  client.setCredentials({ refresh_token: env.mail.gmailRefreshToken });
  cachedGmailClient = client;
  return cachedGmailClient;
}

async function sendViaGmailApi({ from, to, subject, text, html }) {
  const client = getGmailClient();
  const { token } = await client.getAccessToken();
  if (!token) {
    throw new Error('Failed to obtain Gmail API access token.');
  }

  const boundary = `----=_ExamPulse_${Date.now().toString(36)}`;
  const rawMessage = [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: =?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(text || '', 'utf8').toString('base64'),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(html || '', 'utf8').toString('base64'),
    '',
    `--${boundary}--`,
  ].join('\r\n');

  const encoded = Buffer.from(rawMessage, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ raw: encoded }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gmail API send failed (${res.status}): ${errText}`);
  }

  const data = await res.json();
  return { mode: 'gmail_api', messageId: data.id };
}

async function getTransporter() {
  if (cachedTransporter) return cachedTransporter;

  if (env.mail.mode === 'smtp') {
    if (!env.mail.smtpConfigured) {
      throw new Error('SMTP is not configured. Please set SMTP_HOST, SMTP_USER, and SMTP_PASS in .env.');
    }
    cachedTransporter = nodemailer.createTransport({
      host: env.mail.host,
      port: env.mail.port,
      secure: env.mail.secure,
      auth: {
        user: env.mail.user,
        pass: env.mail.pass,
      },
    });
    return cachedTransporter;
  }

  if (env.mail.mode === 'ethereal' && env.isDevelopment) {
    const testAccount = await nodemailer.createTestAccount();
    cachedTransporter = nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    });
    console.log(`[Mail] Ethereal test account created: ${testAccount.user}`);
    return cachedTransporter;
  }

  return null;
}

function escapeHtml(text = '') {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function buildEmailLayout({ preheader, heading, bodyHtml, footerNote }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Inter,Arial,sans-serif;color:#0f172a;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader || heading)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px 20px;border-bottom:1px solid #f1f5f9;">
              <div style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#0f172a;">
                ${escapeHtml(env.app.name)}
              </div>
              <div style="font-size:12px;color:#64748b;margin-top:2px;">
                ${escapeHtml(env.app.tagline)}
              </div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 12px;font-size:21px;font-weight:700;letter-spacing:-0.02em;color:#0f172a;">
                ${escapeHtml(heading)}
              </h1>
              ${bodyHtml}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background:#f8fafc;border-top:1px solid #f1f5f9;font-size:12px;line-height:1.6;color:#64748b;">
              ${footerNote || `This automated security message was sent by ${escapeHtml(env.app.name)}.`}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendMail({ to, subject, html, text, devMeta = null }) {
  if (env.mail.mode === 'console' && env.isDevelopment) {
    console.log('\n================ [DEV EMAIL PREVIEW] ================');
    console.log(`To:      ${to}`);
    console.log(`Subject: ${subject}`);
    if (devMeta?.otp) console.log(`OTP:     ${devMeta.otp}`);
    console.log(`Text:    ${text}`);
    console.log('=====================================================\n');
    return { mode: 'console', messageId: 'dev-console' };
  }

  if (env.mail.mode === 'gmail_api') {
    return sendViaGmailApi({
      from: env.mail.from,
      to,
      subject,
      text,
      html,
    });
  }

  const transporter = await getTransporter();
  if (!transporter) {
    throw new Error('Mail transporter unavailable.');
  }

  const info = await transporter.sendMail({
    from: env.mail.from,
    to,
    subject,
    text,
    html,
  });

  if (env.mail.mode === 'ethereal' && env.isDevelopment) {
    const previewUrl = nodemailer.getTestMessageUrl(info);
    if (previewUrl) console.log(`[Mail] Ethereal preview URL: ${previewUrl}`);
    return { mode: 'ethereal', messageId: info.messageId, previewUrl };
  }

  return { mode: 'smtp', messageId: info.messageId };
}

async function sendOtpEmail({ to, otp, purpose, recipientName = '', accountLabel = 'Account' }) {
  const copyMap = {
    user_register: {
      subject: `${otp} is your ${env.app.name} verification code`,
      heading: 'Verify your email address',
      intro: `Use the one-time code below to verify your email and continue creating your individual ${env.app.name} account.`,
    },
    org_register: {
      subject: `${otp} is your ${env.app.name} organization verification code`,
      heading: 'Verify your official email',
      intro: `Use the one-time code below to verify your official email and complete registration for your organization workspace on ${env.app.name}.`,
    },
    password_reset: {
      subject: `${otp} is your ${env.app.name} password reset code`,
      heading: 'Reset your password',
      intro: `We received a request to reset the password for your ${env.app.name} ${accountLabel.toLowerCase()}. Enter the code below to continue.`,
    },
    admin_register: {
      subject: `${otp} is your ${env.app.name} Super Admin verification code`,
      heading: 'Activate your Super Admin access',
      intro: `Use the one-time code below to verify your email and activate your ${env.app.name} Super Admin account.`,
    },
    admin_password_reset: {
      subject: `${otp} is your ${env.app.name} Super Admin password reset code`,
      heading: 'Reset your Super Admin password',
      intro: `We received a request to reset your ${env.app.name} Super Admin console password. Enter the code below to continue.`,
    },
    admin_change_password: {
      subject: `${otp} is your ${env.app.name} security verification code`,
      heading: 'Verify password change',
      intro: `Enter the one-time code below to confirm changing your ${env.app.name} Super Admin password.`,
    },
  };

  const copy = copyMap[purpose] || copyMap.user_register;
  const greeting = recipientName ? `<p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">Hi ${escapeHtml(recipientName)},</p>` : '';

  const html = buildEmailLayout({
    preheader: `Your verification code is ${otp}. It expires in ${env.otp.expiryMinutes} minutes.`,
    heading: copy.heading,
    bodyHtml: `
      ${greeting}
      <p style="margin:0 0 24px;font-size:14px;line-height:1.65;color:#475569;">${escapeHtml(copy.intro)}</p>
      <div style="margin:0 0 24px;padding:18px 24px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;text-align:center;">
        <div style="font-size:32px;font-weight:700;letter-spacing:0.28em;color:#0f172a;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;">
          ${escapeHtml(otp)}
        </div>
      </div>
      <p style="margin:0 0 8px;font-size:13px;line-height:1.6;color:#64748b;">
        This code expires in <strong>${env.otp.expiryMinutes} minutes</strong> and can only be used once.
      </p>
      <p style="margin:0;font-size:13px;line-height:1.6;color:#64748b;">
        If you didn't request this code, you can safely ignore this email.
      </p>
    `,
    footerNote: `Never share this code with anyone. ${escapeHtml(env.app.name)} staff will never ask for your verification code.`,
  });

  const text = `${copy.heading}\n\n${copy.intro}\n\nYour verification code: ${otp}\n\nExpires in ${env.otp.expiryMinutes} minutes. If you did not request this, ignore this email.`;

  return sendMail({
    to,
    subject: copy.subject,
    html,
    text,
    devMeta: { otp },
  });
}

async function sendWelcomeEmail({ to, name, accountType }) {
  const isOrg = accountType === 'organization';
  const html = buildEmailLayout({
    preheader: `Welcome to ${env.app.name}! Your account is ready.`,
    heading: isOrg ? 'Organization workspace ready' : `Welcome to ${env.app.name}`,
    bodyHtml: `
      <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">Hi ${escapeHtml(name)},</p>
      <p style="margin:0 0 24px;font-size:14px;line-height:1.65;color:#475569;">
        Your ${isOrg ? 'organization account' : 'individual account'} has been verified and created successfully.
        You can sign in anytime using your email and password${isOrg ? '' : ' or Google'}.
      </p>
      <a href="${escapeHtml(env.app.url)}/login" style="display:inline-block;padding:12px 22px;background:#0f172a;color:#ffffff;text-decoration:none;font-size:14px;font-weight:600;border-radius:10px;">
        Open ${escapeHtml(env.app.name)}
      </a>
    `,
  });

  return sendMail({
    to,
    subject: `Welcome to ${env.app.name}`,
    html,
    text: `Hi ${name}, welcome to ${env.app.name}! Your account is verified and ready at ${env.app.url}/login`,
  });
}

async function sendPasswordChangedEmail({ to, name }) {
  const html = buildEmailLayout({
    preheader: `Your ${env.app.name} password was changed.`,
    heading: 'Your password was updated',
    bodyHtml: `
      <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#334155;">Hi ${escapeHtml(name || 'there')},</p>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.65;color:#475569;">
        This is a confirmation that the password for your ${escapeHtml(env.app.name)} account was just changed.
        For your security, other active sessions have been signed out.
      </p>
      <p style="margin:0;font-size:13px;line-height:1.6;color:#64748b;">
        If you didn't make this change, reset your password immediately from the login page.
      </p>
    `,
  });

  return sendMail({
    to,
    subject: `Security alert: ${env.app.name} password changed`,
    html,
    text: `Hi ${name || 'there'}, your ${env.app.name} password was just updated. If this wasn't you, reset your password immediately at ${env.app.url}/forgot-password.`,
  });
}

module.exports = {
  sendMail,
  sendOtpEmail,
  sendWelcomeEmail,
  sendPasswordChangedEmail,
};
