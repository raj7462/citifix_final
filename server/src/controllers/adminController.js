import User from '../models/User.js';
import PortalIssue from '../models/PortalIssue.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { resolvePrivateFile } from '../services/storage.js';
import { ApiError, str, escapeRegex } from '../utils/validate.js';

const FIELDS = 'username email phone role primaryLocality authorityDepartment badgeId volunteerType organizationName approvalStatus hasCredential isSuspended createdAt';

const PARTNER_ROLES = ['authority', 'volunteer'];
const PAGE_SIZE = 20;
const pendingFilter = (status) => ({
  role: { $in: PARTNER_ROLES }, approvalStatus: status, isEmailVerified: { $ne: false },
});

const sendPrivate = (res, ref) => {
  const file = resolvePrivateFile(ref);
  if (!file) throw new ApiError(404, 'No document on file.');
  if (file.url) return res.json({ success: true, url: file.url });
  return res.sendFile(file.filePath);
};

// GET /api/admin/applications?status=pending
export const listApplications = asyncHandler(async (req, res) => {
  const status = str(req.query.status) || 'pending';
  if (!['pending', 'approved', 'rejected'].includes(status)) throw new ApiError(400, 'Invalid status.');
  const users = await User.find(pendingFilter(status)).select(FIELDS).sort({ createdAt: -1 }).limit(200).lean();
  res.json({ success: true, applications: users });
});

// PATCH /api/admin/applications/:id   { status: 'approved' | 'rejected' }
export const reviewApplication = asyncHandler(async (req, res) => {
  const status = str(req.body.status);
  if (!['approved', 'rejected'].includes(status)) throw new ApiError(400, 'Status must be approved or rejected.');
  const user = await User.findOneAndUpdate(
    { _id: req.params.id, role: { $in: ['authority', 'volunteer'] } },
    { $set: { approvalStatus: status } },
    { new: true }
  ).select(FIELDS);
  if (!user) throw new ApiError(404, 'Application not found.');
  res.json({ success: true, application: user });
});

// GET /api/admin/overview — figures for the admin home page
export const getOverview = asyncHandler(async (_req, res) => {
  const [pending, approved, rejected, roleRows, suspended, openIssues, totalIssues, recent] = await Promise.all([
    User.countDocuments(pendingFilter('pending')),
    User.countDocuments(pendingFilter('approved')),
    User.countDocuments(pendingFilter('rejected')),
    User.aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }]),
    User.countDocuments({ isSuspended: true }),
    PortalIssue.countDocuments({ status: 'open' }),
    PortalIssue.countDocuments(),
    User.find(pendingFilter('pending')).select(FIELDS).sort({ createdAt: -1 }).limit(5).lean(),
  ]);
  const roles = { citizen: 0, authority: 0, volunteer: 0, admin: 0 };
  for (const row of roleRows) if (row._id in roles) roles[row._id] = row.count;
  res.json({
    success: true,
    applications: { pending, approved, rejected },
    accounts: { ...roles, total: Object.values(roles).reduce((a, b) => a + b, 0), suspended },
    portalIssues: { open: openIssues, total: totalIssues },
    recentApplications: recent,
  });
});

// GET /api/admin/accounts?role=&state=active|suspended&q=&page=
export const listAccounts = asyncHandler(async (req, res) => {
  const role = str(req.query.role);
  const state = str(req.query.state);
  const q = str(req.query.q, { name: 'Search', max: 80 });
  const page = Math.min(Math.max(Number.parseInt(str(req.query.page), 10) || 1, 1), 10000);

  const filter = {};
  if (role) {
    if (!['citizen', 'authority', 'volunteer', 'admin'].includes(role)) throw new ApiError(400, 'Invalid role.');
    filter.role = role;
  }
  if (state) {
    if (!['active', 'suspended'].includes(state)) throw new ApiError(400, 'Invalid account state.');
    filter.isSuspended = state === 'suspended' ? true : { $ne: true };
  }
  if (q) {
    const match = new RegExp(escapeRegex(q), 'i');
    filter.$or = ['username', 'email', 'phone', 'organizationName', 'authorityDepartment', 'primaryLocality']
      .map((field) => ({ [field]: match }));
  }

  const [users, total] = await Promise.all([
    User.find(filter).select(`${FIELDS} isEmailVerified`).sort({ createdAt: -1, _id: -1 })
      .skip((page - 1) * PAGE_SIZE).limit(PAGE_SIZE).lean(),
    User.countDocuments(filter),
  ]);
  res.json({ success: true, accounts: users, total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)) });
});

// PATCH /api/admin/accounts/:id   { suspended: boolean }
export const setAccountAccess = asyncHandler(async (req, res) => {
  const { suspended } = req.body;
  if (typeof suspended !== 'boolean') throw new ApiError(400, 'Send suspended as true or false.');
  // Administrator accounts are managed only from the server, which also prevents self lock-out.
  const user = await User.findOneAndUpdate(
    { _id: req.params.id, role: { $ne: 'admin' } },
    { $set: { isSuspended: suspended } },
    { new: true }
  ).select(`${FIELDS} isEmailVerified`);
  if (!user) throw new ApiError(404, 'Account not found, or it is an administrator account.');
  res.json({ success: true, account: user });
});

// GET /api/admin/applications/:id/credential
export const getCredential = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('+credentialRef');
  if (!user) throw new ApiError(404, 'Application not found.');
  sendPrivate(res, user.credentialRef);
});

// GET /api/admin/portal-issues
export const listPortalIssues = asyncHandler(async (_req, res) => {
  const issues = await PortalIssue.find().sort({ createdAt: -1 }).limit(200).lean();
  res.json({
    success: true,
    issues: issues.map(({ screenshotUrl, ...i }) => ({ ...i, hasScreenshot: Boolean(screenshotUrl) })),
  });
});

// PATCH /api/admin/portal-issues/:id
export const updatePortalIssue = asyncHandler(async (req, res) => {
  const status = str(req.body.status);
  if (!['open', 'triaged', 'resolved'].includes(status)) throw new ApiError(400, 'Invalid status.');
  const issue = await PortalIssue.findByIdAndUpdate(req.params.id, { status }, { new: true });
  if (!issue) throw new ApiError(404, 'Report not found.');
  res.json({ success: true });
});

// GET /api/admin/portal-issues/:id/screenshot
export const getScreenshot = asyncHandler(async (req, res) => {
  const issue = await PortalIssue.findById(req.params.id);
  if (!issue) throw new ApiError(404, 'Report not found.');
  sendPrivate(res, issue.screenshotUrl);
});
