const mongoose = require('mongoose');
const Account = require('../../user_org_auth/models/Account');
const Session = require('../../user_org_auth/models/Session');
const AdminAuditLog = require('../models/AdminAuditLog');
const { ACCOUNT_TYPES } = require('../../config/constants');
const { ORG_APPROVAL_STATUSES, AUDIT_ACTIONS } = require('../admin.constants');
const sessionService = require('../../user_org_auth/services/session.service');
const mailService = require('../../services/mail.service');
const env = require('../../config/env');
const sessionCache = require('../../utils/sessionCache');
const ApiError = require('../../utils/ApiError');
const { getClientIp } = require('../../utils/device');

function escapeRegex(value) {
  return String(value || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function serializeOrg(doc, { includeInternalNotes = false } = {}) {
  const org = doc.organization || {};
  const data = {
    id: doc._id.toString(),
    name: org.name || doc.fullName || doc.email,
    type: org.type || 'Institution',
    contactPerson: org.contactPerson || doc.fullName || '',
    slug: org.slug || '',
    email: doc.email,
    avatarUrl: doc.avatarUrl || '',
    authProviders: doc.authProviders || ['local'],
    emailVerified: Boolean(doc.emailVerified),
    isDemo: Boolean(doc.isDemo),
    approvalStatus: org.approvalStatus || ORG_APPROVAL_STATUSES.PENDING,
    approvedAt: org.approvedAt || null,
    rejectionReason: org.rejectionReason || '',
    suspendedAt: org.suspendedAt || null,
    suspendedReason: org.suspendedReason || '',
    isBlueTickVerified: Boolean(org.isBlueTickVerified),
    blueTickVerifiedAt: org.blueTickVerifiedAt || null,
    blueTickNote: org.blueTickNote || '',
    lastLoginAt: doc.lastLoginAt || null,
    createdAt: doc.createdAt,
  };
  if (includeInternalNotes) {
    data.adminNotes = org.adminNotes || '';
  }
  return data;
}

async function logAction({ admin, req, action, org, note = '', metadata = {} }) {
  try {
    await AdminAuditLog.create({
      admin: admin._id,
      adminName: admin.name,
      adminEmail: admin.email,
      action,
      targetOrg: org._id,
      targetOrgName: org.organization?.name || org.email,
      targetOrgEmail: org.email,
      note: String(note || '').slice(0, 500),
      metadata,
      ip: getClientIp(req),
    });
  } catch (err) {
    console.warn('[SuperAdmin Audit] Failed to write audit log:', err.message);
  }
}

async function notifyOrg(org, { subject, heading, bodyText }) {
  const name = org.organization?.name || 'Organization';
  const html = `
    <div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:520px;margin:0 auto;padding:28px;border:1px solid #e2e8f0;border-radius:14px;color:#0f172a;">
      <p style="font-size:13px;font-weight:700;margin:0 0 18px;color:#4f46e5;">${env.app.name}</p>
      <h2 style="margin:0 0 12px;font-size:20px;">${heading}</h2>
      <p style="font-size:14px;line-height:1.65;color:#475569;margin:0 0 20px;">Hi ${name},<br/><br/>${bodyText}</p>
      <a href="${env.app.url}/login?type=organization" style="display:inline-block;padding:10px 18px;background:#0f172a;color:#fff;text-decoration:none;border-radius:8px;font-size:13px;font-weight:600;">Open ${env.app.name}</a>
    </div>
  `;
  mailService
    .sendMail({
      to: org.email,
      subject,
      text: `${heading}\n\nHi ${name},\n\n${bodyText.replace(/<[^>]+>/g, '')}`,
      html,
    })
    .catch((err) => console.warn('[SuperAdmin Mail] Notification failed:', err.message));
}

async function getDashboardStats() {
  const orgFilter = { accountType: ACCOUNT_TYPES.ORGANIZATION };
  const [
    totalOrgs,
    pendingOrgs,
    approvedOrgs,
    rejectedOrgs,
    suspendedOrgs,
    blueTickOrgs,
    totalUsers,
    pendingQueue,
    recentLogs,
  ] = await Promise.all([
    Account.countDocuments(orgFilter),
    Account.countDocuments({
      ...orgFilter,
      $or: [
        { 'organization.approvalStatus': 'pending' },
        { 'organization.approvalStatus': { $exists: false } },
      ],
    }),
    Account.countDocuments({ ...orgFilter, 'organization.approvalStatus': 'approved' }),
    Account.countDocuments({ ...orgFilter, 'organization.approvalStatus': 'rejected' }),
    Account.countDocuments({ ...orgFilter, 'organization.approvalStatus': 'suspended' }),
    Account.countDocuments({ ...orgFilter, 'organization.isBlueTickVerified': true }),
    Account.countDocuments({ accountType: ACCOUNT_TYPES.USER }),
    Account.find({
      ...orgFilter,
      $or: [
        { 'organization.approvalStatus': 'pending' },
        { 'organization.approvalStatus': { $exists: false } },
      ],
    })
      .sort({ createdAt: -1 })
      .limit(6)
      .lean(),
    AdminAuditLog.find().sort({ createdAt: -1 }).limit(8).lean(),
  ]);

  return {
    totalOrgs,
    pendingOrgs,
    approvedOrgs,
    rejectedOrgs,
    suspendedOrgs,
    blueTickOrgs,
    totalUsers,
    pendingQueue: pendingQueue.map((doc) => serializeOrg(doc)),
    recentLogs,
  };
}

async function listOrganizations({
  status = 'all',
  verified = '',
  type = '',
  search = '',
  page = 1,
  limit = 20,
} = {}) {
  const filter = { accountType: ACCOUNT_TYPES.ORGANIZATION };

  if (status === ORG_APPROVAL_STATUSES.PENDING) {
    filter.$and = filter.$and || [];
    filter.$and.push({
      $or: [
        { 'organization.approvalStatus': 'pending' },
        { 'organization.approvalStatus': { $exists: false } },
      ],
    });
  } else if (Object.values(ORG_APPROVAL_STATUSES).includes(status)) {
    filter['organization.approvalStatus'] = status;
  }
  if (verified === 'true') {
    filter['organization.isBlueTickVerified'] = true;
  } else if (verified === 'false') {
    filter['organization.isBlueTickVerified'] = false;
  }
  if (type) {
    filter['organization.type'] = type;
  }
  if (search && search.trim()) {
    const rx = new RegExp(escapeRegex(search.trim()), 'i');
    filter.$and = filter.$and || [];
    filter.$and.push({
      $or: [
        { email: rx },
        { 'organization.name': rx },
        { 'organization.contactPerson': rx },
      ],
    });
  }

  const safePage = Math.max(1, Number.parseInt(page, 10) || 1);
  const safeLimit = Math.min(50, Math.max(5, Number.parseInt(limit, 10) || 20));
  const skip = (safePage - 1) * safeLimit;

  const [items, total, counts] = await Promise.all([
    Account.find(filter).sort({ createdAt: -1 }).skip(skip).limit(safeLimit).lean(),
    Account.countDocuments(filter),
    Account.aggregate([
      { $match: { accountType: ACCOUNT_TYPES.ORGANIZATION } },
      {
        $group: {
          _id: '$organization.approvalStatus',
          count: { $sum: 1 },
          blueTickCount: {
            $sum: { $cond: [{ $eq: ['$organization.isBlueTickVerified', true] }, 1, 0] },
          },
        },
      },
    ]),
  ]);

  const statusCounts = { all: 0, pending: 0, approved: 0, rejected: 0, suspended: 0, verified: 0 };
  for (const row of counts) {
    const key = row._id || 'pending';
    statusCounts[key] = (statusCounts[key] || 0) + row.count;
    statusCounts.all += row.count;
    statusCounts.verified += row.blueTickCount || 0;
  }

  return {
    items: items.map((doc) => serializeOrg(doc)),
    statusCounts,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.max(1, Math.ceil(total / safeLimit)),
    },
  };
}

async function getOrgByIdOrThrow(orgId) {
  if (!mongoose.Types.ObjectId.isValid(orgId)) {
    throw new ApiError(400, 'Invalid organization ID.');
  }
  const org = await Account.findOne({ _id: orgId, accountType: ACCOUNT_TYPES.ORGANIZATION });
  if (!org) {
    throw new ApiError(404, 'Organization not found.');
  }
  return org;
}

async function getOrganizationDetail(orgId) {
  const org = await getOrgByIdOrThrow(orgId);
  const [activeSessions, auditLogs] = await Promise.all([
    Session.countDocuments({ account: org._id, revokedAt: null, expiresAt: { $gt: new Date() } }),
    AdminAuditLog.find({ targetOrg: org._id }).sort({ createdAt: -1 }).limit(25).lean(),
  ]);
  return {
    organization: serializeOrg(org.toObject(), { includeInternalNotes: true }),
    activeSessions,
    auditLogs,
  };
}

async function approveOrganization({ orgId, note = '', admin, req }) {
  const org = await getOrgByIdOrThrow(orgId);
  const previousStatus = org.organization.approvalStatus;

  org.organization.approvalStatus = ORG_APPROVAL_STATUSES.APPROVED;
  org.organization.approvedAt = new Date();
  org.organization.approvedBy = admin._id;
  org.organization.rejectionReason = '';
  org.organization.suspendedAt = null;
  org.organization.suspendedReason = '';
  await org.save();
  sessionCache.invalidateByOwner('user', org._id);

  await logAction({
    admin,
    req,
    action: AUDIT_ACTIONS.ORG_APPROVED,
    org,
    note,
    metadata: { previousStatus, newStatus: 'approved' },
  });

  notifyOrg(org, {
    subject: `${env.app.name}: Your organization has been approved`,
    heading: 'Organization approved',
    bodyText: `Great news! <strong>${org.organization.name}</strong> has been approved on ${env.app.name}. You now have full organization access.`,
  });

  return serializeOrg(org.toObject(), { includeInternalNotes: true });
}

async function rejectOrganization({ orgId, reason, admin, req }) {
  const org = await getOrgByIdOrThrow(orgId);
  const previousStatus = org.organization.approvalStatus;

  org.organization.approvalStatus = ORG_APPROVAL_STATUSES.REJECTED;
  org.organization.rejectionReason = reason;
  org.organization.approvedAt = null;
  // Ensure rejected org never keeps a blue tick verification badge
  if (org.organization.isBlueTickVerified) {
    org.organization.isBlueTickVerified = false;
    org.organization.blueTickVerifiedAt = null;
    org.organization.blueTickNote = '';
  }
  await org.save();
  sessionCache.invalidateByOwner('user', org._id);

  await logAction({
    admin,
    req,
    action: AUDIT_ACTIONS.ORG_REJECTED,
    org,
    note: reason,
    metadata: { previousStatus, newStatus: 'rejected' },
  });

  notifyOrg(org, {
    subject: `${env.app.name}: Update on your organization application`,
    heading: 'Organization not approved',
    bodyText: `We could not approve <strong>${org.organization.name}</strong> at this time.<br/><strong>Reason:</strong> ${reason}`,
  });

  return serializeOrg(org.toObject(), { includeInternalNotes: true });
}

async function suspendOrganization({ orgId, reason, admin, req }) {
  const org = await getOrgByIdOrThrow(orgId);
  const previousStatus = org.organization.approvalStatus;

  org.organization.approvalStatus = ORG_APPROVAL_STATUSES.SUSPENDED;
  org.organization.suspendedAt = new Date();
  org.organization.suspendedReason = reason;
  org.tokenVersion = (org.tokenVersion || 0) + 1;
  await org.save();

  // Immediately terminate all active sessions for the suspended organization
  await sessionService.revokeAllSessions(org._id, { reason: 'organization_suspended' });

  await logAction({
    admin,
    req,
    action: AUDIT_ACTIONS.ORG_SUSPENDED,
    org,
    note: reason,
    metadata: { previousStatus, newStatus: 'suspended' },
  });

  notifyOrg(org, {
    subject: `${env.app.name}: Organization access suspended`,
    heading: 'Organization suspended',
    bodyText: `Access for <strong>${org.organization.name}</strong> has been temporarily suspended.<br/><strong>Reason:</strong> ${reason}`,
  });

  return serializeOrg(org.toObject(), { includeInternalNotes: true });
}

async function reactivateOrganization({ orgId, note = '', admin, req }) {
  const org = await getOrgByIdOrThrow(orgId);
  const previousStatus = org.organization.approvalStatus;

  org.organization.approvalStatus = ORG_APPROVAL_STATUSES.APPROVED;
  org.organization.approvedAt = org.organization.approvedAt || new Date();
  org.organization.approvedBy = admin._id;
  org.organization.suspendedAt = null;
  org.organization.suspendedReason = '';
  org.organization.rejectionReason = '';
  await org.save();
  sessionCache.invalidateByOwner('user', org._id);

  await logAction({
    admin,
    req,
    action: AUDIT_ACTIONS.ORG_REACTIVATED,
    org,
    note,
    metadata: { previousStatus, newStatus: 'approved' },
  });

  notifyOrg(org, {
    subject: `${env.app.name}: Your organization has been reactivated`,
    heading: 'Organization reactivated',
    bodyText: `Access for <strong>${org.organization.name}</strong> has been restored. You can sign in again anytime.`,
  });

  return serializeOrg(org.toObject(), { includeInternalNotes: true });
}

async function setBlueTickVerification({ orgId, verified, note = '', admin, req }) {
  const org = await getOrgByIdOrThrow(orgId);

  if (verified && org.organization.approvalStatus !== ORG_APPROVAL_STATUSES.APPROVED) {
    throw new ApiError(
      400,
      'Approve this organization first before granting Blue Tick Verification.',
      { code: 'ORG_NOT_APPROVED' }
    );
  }

  org.organization.isBlueTickVerified = Boolean(verified);
  org.organization.blueTickVerifiedAt = verified ? new Date() : null;
  org.organization.blueTickVerifiedBy = verified ? admin._id : null;
  org.organization.blueTickNote = verified ? note : '';
  await org.save();
  sessionCache.invalidateByOwner('user', org._id);

  await logAction({
    admin,
    req,
    action: verified ? AUDIT_ACTIONS.ORG_BLUE_TICK_GRANTED : AUDIT_ACTIONS.ORG_BLUE_TICK_REVOKED,
    org,
    note,
    metadata: { isBlueTickVerified: Boolean(verified) },
  });

  notifyOrg(org, {
    subject: verified
      ? `${env.app.name}: You received Blue Tick Verification!`
      : `${env.app.name}: Blue Tick Verification update`,
    heading: verified ? 'Blue Tick Verification granted' : 'Blue Tick Verification removed',
    bodyText: verified
      ? `Congratulations! <strong>${org.organization.name}</strong> is now officially verified with the ${env.app.name} Blue Tick badge.`
      : `The Blue Tick Verification badge for <strong>${org.organization.name}</strong> has been removed.${note ? `<br/><strong>Note:</strong> ${note}` : ''}`,
  });

  return serializeOrg(org.toObject(), { includeInternalNotes: true });
}

async function updateAdminNotes({ orgId, adminNotes = '', admin, req }) {
  const org = await getOrgByIdOrThrow(orgId);
  org.organization.adminNotes = adminNotes;
  await org.save();

  await logAction({
    admin,
    req,
    action: AUDIT_ACTIONS.ORG_NOTES_UPDATED,
    org,
    note: 'Updated internal admin notes',
  });

  return serializeOrg(org.toObject(), { includeInternalNotes: true });
}

async function listAuditLogs({ limit = 50, action = '' } = {}) {
  const filter = {};
  if (action && Object.values(AUDIT_ACTIONS).includes(action)) {
    filter.action = action;
  }
  return AdminAuditLog.find(filter)
    .sort({ createdAt: -1 })
    .limit(Math.min(100, Math.max(10, Number.parseInt(limit, 10) || 50)))
    .lean();
}

module.exports = {
  getDashboardStats,
  listOrganizations,
  getOrganizationDetail,
  approveOrganization,
  rejectOrganization,
  suspendOrganization,
  reactivateOrganization,
  setBlueTickVerification,
  updateAdminNotes,
  listAuditLogs,
};
