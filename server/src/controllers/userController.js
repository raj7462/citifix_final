import Complaint from '../models/Complaint.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { formatUser } from '../utils/serialize.js';
import { ApiError, str, coordinate } from '../utils/validate.js';
import { cleanPhone } from './authController.js';

const PREFS = ['compactCards', 'escalationAlerts', 'notifyEscalation', 'notifyResolution', 'notifyMention'];

// PATCH /api/users/me
export const updateProfile = asyncHandler(async (req, res) => {
  const user = req.user;
  if (req.body.phone !== undefined) user.phone = cleanPhone(req.body.phone);
  await user.save();
  res.json({ success: true, user: formatUser(user), message: 'Profile updated.' });
});

// PATCH /api/users/me/preferences
export const updatePreferences = asyncHandler(async (req, res) => {
  for (const key of PREFS) {
    if (typeof req.body[key] === 'boolean') req.user.preferences[key] = req.body[key];
  }
  await req.user.save();
  res.json({ success: true, user: formatUser(req.user) });
});

// PUT /api/users/me/bookmarks/:id   { saved: boolean }
export const setBookmark = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const saved = req.body.saved === true;
  if (saved && !(await Complaint.exists({ _id: id }))) throw new ApiError(404, 'Complaint not found.');
  if (saved && req.user.bookmarks.length >= 500) throw new ApiError(400, 'Bookmark limit reached.');
  await req.user.updateOne(saved ? { $addToSet: { bookmarks: id } } : { $pull: { bookmarks: id } });
  res.json({ success: true, saved });
});

// POST /api/users/me/notifications/read   { keys: string[] }
export const markRead = asyncHandler(async (req, res) => {
  const keys = Array.isArray(req.body.keys) ? req.body.keys : [];
  const clean = keys.filter((k) => typeof k === 'string' && k.length > 0 && k.length <= 100).slice(0, 500);
  const merged = [...new Set([...req.user.readNotifications, ...clean])].slice(-1000);
  await req.user.updateOne({ $set: { readNotifications: merged } });
  res.json({ success: true, readNotifications: merged });
});

// PUT /api/users/me/service-area   { points: [{lat,lng}] }
export const setServiceArea = asyncHandler(async (req, res) => {
  const points = req.body.points;
  if (!Array.isArray(points) || points.length > 50 || (points.length > 0 && points.length < 3)) {
    throw new ApiError(400, 'An area needs 3 to 50 boundary points, or none to clear it.');
  }
  req.user.serviceArea = points.map((p) => {
    const lat = coordinate(p?.lat, 90);
    const lng = coordinate(p?.lng, 180);
    if (lat === null || lng === null) throw new ApiError(400, 'Location coordinates are invalid.');
    return { lat, lng };
  });
  await req.user.save();
  res.json({ success: true, user: formatUser(req.user) });
});
