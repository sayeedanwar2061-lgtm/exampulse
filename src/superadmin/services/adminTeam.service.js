const mongoose = require('mongoose');
const env = require('../../config/env');
const { ADMIN_STATUSES, AUDIT_ACTIONS } = require('../admin.constants');
const SuperAdmin = require('../models/SuperAdmin');
const AdminAuditLog = require('../models/AdminAuditLog');
const { revokeAllAdminSessions } = require('./adminAuth.service');
const mailService = require('../../services/mail.service');
const { getClientIp } = require('../../utils/device');
const ApiError = require('../../utils/ApiError');

async function logTeamAction({ actor, req, action, target, note = '' }) {
  try {
    await AdminAuditLog.create({
      admin: actor._id,
      adminName: actor.name || actor.email,
      adminEmail: actor.email,
      action,
      targetOrg: null,
      targetOrgName: target.name || target.email,
      targetOrgEmail: target.email,
      note,
      ip: getClientIp(req),
    });
  } catch (err) {
    console.warn('[SuperAdmin Team Audit]', err.message);
  }
}

async function listAdmins() {
  const admins = await SuperAdmin.find()
    .sort({ role: 1, createdAt: 1 })
    .populate('invitedBy', 'name email')
    .lean();

  return admins.map((a) => ({
    id: a._id.toString(),
    name: a.name || '',
    email: a.email,
    role: a.role,
    isOwner: a.role === 'owner' || a.email === env.superadmin.ownerEmail,
    status: a.status || (a.isActive ? ADMIN_STATUSES.ACTIVE : ADMIN_STATUSES.DISABLED),
    authProviders: a.authProviders || [],
    emailVerified: Boolean(a.emailVerified),
    avatarUrl: a.avatarUrl || '',
    invitedBy: a.invitedBy ? { name: a.invitedBy.name, email: a.invitedBy.email } : null,
    lastLoginAt: a.lastLoginAt || null,
    createdAt: a.createdAt,
  }));
}

async function inviteAdmin({ email, name = '', owner, req }) {
  const normEmail = String(email).toLowerCase().trim();
  const existing = await SuperAdmin.findOne({ email: normEmail });

  if (existing) {
    if (existing.status === ADMIN_STATUSES.DISABLED || !existing.isActive) {
      throw new ApiError(
        409,
        'This email is already in the team list as Disabled. Click Enable instead.',
        { code: 'ADMIN_EXISTS_DISABLED' }
      );
    }
    throw new ApiError(409, 'This email already has Super Admin access.', {
      code: 'ADMIN_ALREADY_EXISTS',
    });
  }

  const invited = await SuperAdmin.create({
    email: normEmail,
    name: name.trim(),
    role: normEmail === env.superadmin.ownerEmail ? 'owner' : 'superadmin',
    status: ADMIN_STATUSES.INVITED,
    isActive: true,
    invitedBy: owner._id,
    authProviders: [],
  });

  await logTeamAction({
    actor: owner,
    req,
    action: AUDIT_ACTIONS.ADMIN_INVITED,
    target: invited,
    note: `Granted Super Admin access by ${owner.email}`,
  });

  // Non-blocking invite email
  const regUrl = `${env.app.url}/superadmin/register`;
  mailService
    .sendMail({
      to: invited.email,
      subject: `You've been granted ${env.app.name} Super Admin access`,
      text: `Hi ${invited.name || 'there'},\n\n${owner.name || owner.email} has granted you Super Admin access to ${env.app.name}.\n\nComplete your account with Google or Email OTP at: ${regUrl}`,
      html: `
        <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;padding:28px;border:1px solid #e2e8f0;border-radius:14px;color:#0f172a;">
          <p style="font-size:13px;font-weight:700;margin:0 0 18px;color:#4f46e5;">${env.app.name} Control Plane</p>
          <h2 style="margin:0 0 12px;font-size:20px;">You're invited as a Super Admin</h2>
          <p style="font-size:14px;line-height:1.65;color:#475569;margin:0 0 22px;">
            <strong>${owner.name || owner.email}</strong> has granted Super Admin access to <strong>${invited.email}</strong>.
            Sign up using Google or Email OTP to activate your console access.
          </p>
          <a href="${regUrl}" style="display:inline-block;padding:11px 20px;background:#4f46e5;color:#fff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Activate Super Admin Access</a>
        </div>
      `,
    })
    .catch((err) => console.warn('[SuperAdmin Invite Mail]', err.message));

  return invited.toSafeJSON();
}

async function toggleAdminStatus({ targetId, active, owner, req }) {
  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    throw new ApiError(400, 'Invalid admin ID.');
  }

  const target = await SuperAdmin.findById(targetId).select('+passwordHash');
  if (!target) {
    throw new ApiError(404, 'Super Admin record not found.');
  }

  if (target.role === 'owner' || target.email === env.superadmin.ownerEmail) {
    throw new ApiError(403, 'The main platform owner account cannot be disabled.');
  }

  if (target._id.toString() === owner._id.toString()) {
    throw new ApiError(400, 'You cannot disable your own account.');
  }

  target.isActive = Boolean(active);
  target.status = active
    ? target.passwordHash
      ? ADMIN_STATUSES.ACTIVE
      : ADMIN_STATUSES.INVITED
    : ADMIN_STATUSES.DISABLED;
  if (!active) {
    target.tokenVersion = (target.tokenVersion || 0) + 1;
  }
  await target.save();

  if (!active) {
    await revokeAllAdminSessions(target._id, { reason: 'admin_disabled_by_owner' });
  }

  await logTeamAction({
    actor: owner,
    req,
    action: active ? AUDIT_ACTIONS.ADMIN_ENABLED : AUDIT_ACTIONS.ADMIN_DISABLED,
    target,
    note: active ? 'Access restored by owner' : 'Access disabled & sessions revoked by owner',
  });

  return target.toSafeJSON();
}

async function removeAdmin({ targetId, owner, req }) {
  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    throw new ApiError(400, 'Invalid admin ID.');
  }

  const target = await SuperAdmin.findById(targetId);
  if (!target) {
    throw new ApiError(404, 'Super Admin record not found.');
  }

  if (target.role === 'owner' || target.email === env.superadmin.ownerEmail) {
    throw new ApiError(403, 'The main platform owner account cannot be removed.');
  }

  if (target._id.toString() === owner._id.toString()) {
    throw new ApiError(400, 'You cannot remove your own account.');
  }

  await revokeAllAdminSessions(target._id, { reason: 'admin_removed_by_owner' });
  await SuperAdmin.deleteOne({ _id: target._id });

  await logTeamAction({
    actor: owner,
    req,
    action: AUDIT_ACTIONS.ADMIN_REMOVED,
    target,
    note: 'Removed from Super Admin allowlist by owner',
  });

  return { removedEmail: target.email };
}

module.exports = {
  listAdmins,
  inviteAdmin,
  toggleAdminStatus,
  removeAdmin,
};
