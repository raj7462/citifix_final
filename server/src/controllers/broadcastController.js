import Broadcast from '../models/Broadcast.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { ApiError, str, exactInsensitive } from '../utils/validate.js';

const read = (body) => ({
  locality: str(body.locality, { name: 'Target locality', required: true, max: 80 }),
  type: str(body.type) || 'Update',
  title: str(body.title, { name: 'Broadcast title', required: true, max: 140 }),
  message: str(body.message, { name: 'Broadcast message', required: true, max: 1000 }),
  pinned: body.pinned === true,
});

const own = async (req) => {
  const broadcast = await Broadcast.findById(req.params.id);
  if (!broadcast) throw new ApiError(404, 'Broadcast not found.');
  if (req.user.role !== 'admin' && broadcast.department !== req.user.authorityDepartment) {
    throw new ApiError(403, 'Only the publishing department can change this broadcast.');
  }
  return broadcast;
};

// GET /api/broadcasts — citizens see their primary locality
export const getBroadcasts = asyncHandler(async (req, res) => {
  const query = {};
  const locality = str(req.query.locality, { max: 80 });
  if (req.user?.role === 'citizen') query.locality = exactInsensitive(req.user.primaryLocality);
  else if (locality && locality !== 'All') query.locality = exactInsensitive(locality);
  const broadcasts = await Broadcast.find(query).select('-postedBy').sort({ pinned: -1, createdAt: -1 }).limit(50);
  res.json({ success: true, broadcasts });
});

export const createBroadcast = asyncHandler(async (req, res) => {
  const broadcast = await Broadcast.create({
    ...read(req.body), department: req.user.authorityDepartment, postedBy: req.user._id,
  });
  res.status(201).json({ success: true, broadcast });
});

export const updateBroadcast = asyncHandler(async (req, res) => {
  const broadcast = await own(req);
  broadcast.set(read(req.body));
  await broadcast.save();
  res.json({ success: true, broadcast });
});

export const deleteBroadcast = asyncHandler(async (req, res) => {
  await (await own(req)).deleteOne();
  res.json({ success: true });
});
