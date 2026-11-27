import Complaint from '../models/Complaint.js';
import User from '../models/User.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { getRoutingTable } from '../utils/routingEngine.js';

// GET /api/analytics/stats
export const getStats = asyncHandler(async (_req, res) => {
  const [pending, escalated, resolvedByAuthority, resolvedByVolunteers, total] = await Promise.all([
    Complaint.countDocuments({ status: { $in: ['reported', 'accepted', 'in_progress', 'reopened'] } }),
    Complaint.countDocuments({ isEscalated: true, status: { $ne: 'verified' } }),
    Complaint.countDocuments({ status: 'verified', resolvedByType: 'authority' }),
    Complaint.countDocuments({ status: 'verified', resolvedByType: 'volunteer' }),
    Complaint.countDocuments(),
  ]);
  res.json({
    success: true,
    stats: { pending, escalated, resolvedByAuthority, resolvedByVolunteers, total },
    routingTable: getRoutingTable(),
  });
});

// GET /api/analytics/leaderboard — ranked by verified resolutions
export const getLeaderboard = asyncHandler(async (_req, res) => {
  const rows = await Complaint.aggregate([
    { $match: { status: 'verified' } },
    { $group: { _id: { $toLower: '$locality' }, locality: { $first: '$locality' }, resolvedCount: { $sum: 1 } } },
    { $sort: { resolvedCount: -1, _id: 1 } },
    { $limit: 8 },
    { $project: { _id: 0, locality: 1, resolvedCount: 1 } },
  ]);
  res.json({ success: true, leaderboard: rows });
});

// GET /api/analytics/partners — approved community partners only; no documents or contacts
export const getPartners = asyncHandler(async (_req, res) => {
  const partners = await User.find({
    role: 'volunteer', approvalStatus: 'approved', isEmailVerified: { $ne: false }, isSuspended: { $ne: true },
  })
    .select('username organizationName volunteerType primaryLocality')
    .sort({ createdAt: 1 })
    .limit(24)
    .lean();
  res.json({ success: true, partners });
});

// GET /api/analytics/resolvers — top community resolvers and their ratings
export const getResolvers = asyncHandler(async (_req, res) => {
  const since = new Date();
  since.setDate(1);
  since.setHours(0, 0, 0, 0);
  const rows = await Complaint.aggregate([
    { $match: { status: 'verified', resolvedByType: 'volunteer', resolvedBy: { $ne: null } } },
    {
      $group: {
        _id: '$resolvedBy',
        name: { $last: '$resolvedByName' },
        resolved: { $sum: 1 },
        thisMonth: { $sum: { $cond: [{ $gte: ['$verifiedAt', since] }, 1, 0] } },
        rating: { $avg: '$rating.stars' },
        ratings: { $sum: { $cond: [{ $gt: ['$rating.stars', 0] }, 1, 0] } },
      },
    },
    { $sort: { thisMonth: -1, resolved: -1 } },
    { $limit: 10 },
  ]);
  res.json({ success: true, resolvers: rows });
});

// GET /api/analytics/departments — directory with live workload figures
export const getDepartments = asyncHandler(async (_req, res) => {
  const rows = await Complaint.aggregate([
    {
      $group: {
        _id: '$routedDepartment',
        total: { $sum: 1 },
        resolved: { $sum: { $cond: [{ $eq: ['$status', 'verified'] }, 1, 0] } },
        escalated: { $sum: { $cond: [{ $and: ['$isEscalated', { $ne: ['$status', 'verified'] }] }, 1, 0] } },
        rating: { $avg: { $cond: [{ $eq: ['$resolvedByType', 'authority'] }, '$rating.stars', null] } },
      },
    },
  ]);
  res.json({ success: true, departments: rows });
});
