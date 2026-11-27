import Complaint from '../models/Complaint.js';
import { routeComplaint } from '../utils/routingEngine.js';
import { forwardToHigherAuthority } from '../utils/escalationJob.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { env } from '../config/env.js';
import { CATEGORIES, OPEN_STATUSES, REVIEW_WINDOW_MS } from '../constants.js';
import { saveFile, removeFile } from '../services/storage.js';
import { formatComplaint } from '../utils/serialize.js';
import { ApiError, str, coordinate, escapeRegex, exactInsensitive } from '../utils/validate.js';

const CREATOR_FIELDS = 'username primaryLocality';
const MAX_THREAD = 500;

const load = async (id) => {
  const complaint = await Complaint.findById(id).populate('createdBy', CREATOR_FIELDS);
  if (!complaint) throw new ApiError(404, 'Complaint not found.');
  return complaint;
};

const send = (res, complaint, viewer, status = 200, extra = {}) =>
  res.status(status).json({ success: true, complaint: formatComplaint(complaint, viewer), ...extra });

const sameId = (a, b) => String(a?._id || a || '') === String(b?._id || b || '');
const isParticipant = (c, user) =>
  sameId(c.createdBy, user._id) || c.supporters.some((s) => sameId(s, user._id));

const assertDepartment = (complaint, user) => {
  if (complaint.routedDepartment !== user.authorityDepartment) {
    throw new ApiError(403, `This complaint is routed to ${complaint.routedDepartment}. Only that department can act on it.`);
  }
};

// GET /api/complaints
export const getComplaints = asyncHandler(async (req, res) => {
  const q = (key) => str(req.query[key], { name: key, max: 120 });
  const locality = q('locality');
  const category = q('category');
  const status = q('status');
  const search = q('search');
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(200, Math.max(1, parseInt(req.query.limit, 10) || 100));
  const query = {};
  const and = [];

  // Volunteers/NGOs/Brands see escalated complaints plus ones they filed, joined or resolved
  if (req.user?.role === 'volunteer') {
    and.push({
      $or: [{ isEscalated: true }, { 'thread.author': req.user._id }, { resolvedBy: req.user._id }, { createdBy: req.user._id }],
    });
  } else if (q('escalated') === 'true') {
    query.isEscalated = true;
  }
  if (locality && locality !== 'All') query.locality = exactInsensitive(locality);
  if (category && category !== 'All') query.category = category;
  if (status && status !== 'All') {
    query.status = status === 'pending' ? { $in: ['reported', 'accepted', 'in_progress', 'reopened'] } : status;
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    and.push({ $or: [{ title: rx }, { description: rx }, { locality: rx }, { routedDepartment: rx }] });
  }
  if (and.length) query.$and = and;

  const [complaints, total] = await Promise.all([
    Complaint.find(query)
      .populate('createdBy', CREATOR_FIELDS)
      .sort({ isEscalated: -1, createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Complaint.countDocuments(query),
  ]);

  res.json({
    success: true,
    count: complaints.length,
    total,
    page,
    pages: Math.max(1, Math.ceil(total / limit)),
    complaints: complaints.map((c) => formatComplaint(c, req.user)),
  });
});

// GET /api/complaints/:id
export const getComplaint = asyncHandler(async (req, res) => {
  send(res, await load(req.params.id), req.user);
});

// GET /api/complaints/similar
export const getSimilarComplaints = asyncHandler(async (req, res) => {
  const locality = str(req.query.locality, { max: 80 });
  const category = str(req.query.category, { max: 120 });
  const text = str(req.query.q, { max: 160 });
  const conditions = [];
  if (locality) conditions.push({ locality: exactInsensitive(locality) });
  if (category) conditions.push({ category });
  const words = text.split(/\s+/).filter((w) => w.length > 2).slice(0, 4).map(escapeRegex);
  if (words.length) conditions.push({ title: new RegExp(words.join('|'), 'i') });
  if (!conditions.length) return res.json({ success: true, similar: [] });

  const similar = await Complaint.find({ status: { $nin: ['verified', 'rejected'] }, $and: conditions })
    .select('title category locality status supporters createdAt routedDepartment')
    .sort({ createdAt: -1 })
    .limit(5)
    .lean();
  res.json({
    success: true,
    similar: similar.map(({ supporters, ...c }) => ({ ...c, supporterCount: supporters?.length || 1 })),
  });
});

// POST /api/complaints
export const createComplaint = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const title = str(body.title, { name: 'Complaint title', required: true, max: 160 });
  const description = str(body.description, { name: 'Description', required: true, max: 2000 });
  const category = str(body.category, { name: 'Issue category', required: true });
  if (!CATEGORIES.includes(category)) throw new ApiError(400, 'Choose a valid issue category.');
  const locality = str(body.locality, { name: 'Complaint locality', required: true, max: 80 });
  const landmark = str(body.landmark, { name: 'Landmark', max: 200 });
  const tags = str(body.tags, { name: 'Tags', max: 300 })
    .split(',').map((t) => t.trim().slice(0, 40)).filter(Boolean).slice(0, 10);
  const lat = coordinate(body.lat, 90);
  const lng = coordinate(body.lng, 180);
  const clientRequestId = str(body.clientRequestId, { max: 80 }) || undefined;

  if (clientRequestId) {
    const existing = await Complaint.findOne({ createdBy: req.user._id, clientRequestId }).populate('createdBy', CREATOR_FIELDS);
    if (existing) return send(res, existing, req.user, 200, { duplicate: true });
  }

  // Offline reports keep their capture time; future or implausible times are replaced.
  const now = Date.now();
  let capturedAt = new Date(str(body.capturedAt, { max: 40 }) || now);
  if (Number.isNaN(capturedAt.getTime()) || capturedAt.getTime() > now + 300000 || capturedAt.getTime() < now - 30 * 864e5) {
    capturedAt = new Date(now);
  }

  const routing = routeComplaint(category, tags);
  const files = [...(req.files?.photo || []), ...(req.files?.photos || [])].slice(0, 4);
  const saved = [];
  try {
    for (const file of files) saved.push(await saveFile(file, { folder: 'complaints' }));
    const complaint = await Complaint.create({
      title, description, category,
      tags: tags.length ? tags : [routing.shortTag],
      locality, landmark,
      coordinates: { lat, lng },
      capturedAt,
      routedDepartment: routing.department,
      escalationDeadline: new Date(now + routing.slaHours * 3600000),
      beforePhotos: saved.map((f) => ({
        url: f.url, caption: title, uploadedByName: req.user.username, uploadedByRole: 'citizen', uploadedAt: capturedAt,
      })),
      createdBy: req.user._id,
      clientRequestId,
      supporters: [req.user._id],
      thread: [{
        author: req.user._id,
        authorName: req.user.username,
        authorRole: 'citizen',
        message: `Reported issue in ${locality}. Auto-routed to ${routing.department}.`,
        photoUrl: saved[0]?.url || '',
      }],
    });
    await complaint.populate('createdBy', CREATOR_FIELDS);
    send(res, complaint, req.user, 201);
  } catch (err) {
    await Promise.all(saved.map((f) => removeFile(f.ref)));
    if (err.code === 11000 && clientRequestId) {
      const existing = await Complaint.findOne({ createdBy: req.user._id, clientRequestId }).populate('createdBy', CREATOR_FIELDS);
      if (existing) return send(res, existing, req.user, 200, { duplicate: true });
    }
    throw err;
  }
});

// PATCH /api/complaints/:id/support
export const toggleSupport = asyncHandler(async (req, res) => {
  const complaint = await load(req.params.id);
  if (sameId(complaint.createdBy, req.user._id)) {
    throw new ApiError(400, 'You filed this complaint, so you are already counted.');
  }
  const supported = complaint.supporters.some((s) => sameId(s, req.user._id));
  await Complaint.updateOne(
    { _id: complaint._id },
    { ...(supported ? { $pull: { supporters: req.user._id } } : { $addToSet: { supporters: req.user._id } }), $inc: { __v: 1 } }
  );
  send(res, await load(req.params.id), req.user);
});

// POST /api/complaints/:id/thread
export const addToThread = asyncHandler(async (req, res) => {
  const message = str(req.body.message, { name: 'Message', required: true, max: 1000 });
  const complaint = await load(req.params.id);
  const { user } = req;
  if (complaint.status === 'verified') throw new ApiError(400, 'This complaint is closed.');
  if (user.role === 'authority') assertDepartment(complaint, user);
  if (user.role === 'volunteer' && !complaint.isEscalated) {
    throw new ApiError(403, 'Volunteers, NGOs, and Brands can only join escalated complaints.');
  }
  if (complaint.thread.length >= MAX_THREAD) throw new ApiError(400, 'This thread is full.');

  const saved = req.file ? await saveFile(req.file, { folder: 'threads' }) : null;
  try {
    if (saved && user.role === 'citizen' && complaint.beforePhotos.length < 40) {
      complaint.beforePhotos.push({ url: saved.url, caption: message.slice(0, 200), uploadedByName: user.username, uploadedByRole: 'citizen' });
    }
    if (user.role === 'citizen') complaint.supporters.addToSet(user._id);
    complaint.thread.push({
      author: user._id, authorName: user.displayName(), authorRole: user.role === 'admin' ? 'system' : user.role,
      message, photoUrl: saved?.url || '',
    });
    await complaint.save();
  } catch (err) {
    if (saved) await removeFile(saved.ref);
    throw err;
  }
  send(res, complaint, user);
});

// PATCH /api/complaints/:id/decision
export const authorityDecision = asyncHandler(async (req, res) => {
  const decision = str(req.body.decision);
  if (!['accepted', 'rejected'].includes(decision)) throw new ApiError(400, 'Decision must be accepted or rejected.');
  const note = str(req.body.message, { name: 'Response', max: 1000 });
  const complaint = await load(req.params.id);
  assertDepartment(complaint, req.user);
  if (['verified', 'fix_submitted'].includes(complaint.status)) {
    throw new ApiError(400, 'A decision cannot be recorded at this stage.');
  }

  const dept = req.user.authorityDepartment;
  const response = note || (decision === 'accepted'
    ? `Accepted by ${dept}. Field team scheduled for inspection and repair.`
    : `Rejected by ${dept}. Please verify jurisdiction or attach clearer location details.`);
  complaint.status = decision;
  complaint.authorityResponse = { decision, message: response, department: dept, respondedByName: req.user.username, respondedAt: new Date() };
  complaint.thread.push({
    author: req.user._id, authorName: `${req.user.username} (${dept})`, authorRole: 'authority',
    message: `Authority ${decision.toUpperCase()}: ${response}`,
  });
  await complaint.save();
  send(res, complaint, req.user);
});

// POST /api/complaints/:id/resolution
export const submitResolution = asyncHandler(async (req, res) => {
  const notes = str(req.body.notes, { name: 'Notes', max: 1000 }) || 'Repair completed. After photo uploaded for citizen verification.';
  const complaint = await load(req.params.id);
  const { user } = req;
  if (user.role === 'authority') assertDepartment(complaint, user);
  if (user.role === 'volunteer' && !complaint.isEscalated) {
    throw new ApiError(403, 'Volunteers, NGOs, and Brands can only resolve escalated complaints.');
  }
  if (!OPEN_STATUSES.includes(complaint.status)) {
    throw new ApiError(400, 'A resolution has already been submitted or the complaint is closed.');
  }
  if (!req.file) throw new ApiError(400, 'Attach an after photo as proof of the fix.');

  const saved = await saveFile(req.file, { folder: 'resolutions' });
  try {
    const name = user.role === 'volunteer'
      ? `${user.displayName()} (${user.volunteerType || 'Volunteer'})`
      : user.authorityDepartment;
    complaint.afterPhotos.push({ url: saved.url, caption: notes.slice(0, 200), uploadedByName: user.displayName(), uploadedByRole: user.role });
    complaint.status = 'fix_submitted';
    complaint.reviewDeadline = new Date(Date.now() + REVIEW_WINDOW_MS);
    complaint.resolvedByType = user.role;
    complaint.resolvedByName = name;
    complaint.resolvedBy = user._id;
    complaint.resolutionVotes = [];
    complaint.thread.push({
      author: user._id, authorName: name, authorRole: user.role,
      message: `Fix submitted for citizen review: ${notes}`, photoUrl: saved.url,
    });
    await complaint.save();
  } catch (err) {
    await removeFile(saved.ref);
    throw err;
  }
  send(res, complaint, user);
});

// PATCH /api/complaints/:id/verify
export const verifyResolution = asyncHandler(async (req, res) => {
  const { accepted } = req.body;
  if (typeof accepted !== 'boolean') throw new ApiError(400, 'Choose whether to accept or reject the fix.');
  const feedback = str(req.body.feedback, { name: 'Feedback', max: 500 });
  const stars = req.body.ratingStars === undefined ? null : Number(req.body.ratingStars);
  if (stars !== null && !(Number.isInteger(stars) && stars >= 1 && stars <= 5)) {
    throw new ApiError(400, 'Rating must be from 1 to 5 stars.');
  }
  const complaint = await load(req.params.id);
  if (!sameId(complaint.createdBy, req.user._id)) {
    throw new ApiError(403, 'Only the citizen who filed this complaint can verify and close it.');
  }
  if (complaint.status !== 'fix_submitted') throw new ApiError(400, 'There is no submitted fix awaiting your review.');
  if (!accepted && feedback.length < 10) {
    throw new ApiError(400, 'Please give a reason of at least 10 characters for rejecting.');
  }

  const now = new Date();
  const entry = { author: req.user._id, authorName: req.user.username, authorRole: 'citizen' };
  if (accepted) {
    complaint.status = 'verified';
    complaint.isEscalated = false;
    complaint.verifiedAt = now;
    if (stars) complaint.rating = { stars, comment: feedback, ratedAt: now };
    entry.message = feedback
      ? `Citizen VERIFIED the fix: "${feedback}". Complaint closed.`
      : 'Citizen VERIFIED the after photo. Complaint officially closed.';
  } else {
    const window = new Date(now.getTime() + env.higherAuthorityHours * 3600000);
    Object.assign(complaint, {
      status: 'reopened', isEscalated: true, priority: 'high', escalatedAt: now,
      escalationDeadline: window, higherAuthorityDeadline: window,
      forwardedToHigherAuthority: false, forwardedAt: null, forwardedToName: '', forwardedToEmail: '',
      emailDelivery: '', emailAttempts: 0, reviewDeadline: null, rejectionReason: feedback,
      resolvedByType: '', resolvedByName: '', resolvedBy: null,
    });
    entry.message = `Citizen REJECTED the fix: "${feedback}". Complaint reopened at High Priority.`;
  }
  complaint.thread.push(entry);
  await complaint.save();
  send(res, complaint, req.user);
});

// PUT /api/complaints/:id/resolution-vote   { works: boolean | null }
export const voteResolution = asyncHandler(async (req, res) => {
  const { works } = req.body;
  if (works !== null && typeof works !== 'boolean') throw new ApiError(400, 'Vote is invalid.');
  const complaint = await load(req.params.id);
  if (!['fix_submitted', 'verified'].includes(complaint.status)) throw new ApiError(400, 'There is no submitted fix to vote on.');
  if (sameId(complaint.resolvedBy, req.user._id)) throw new ApiError(403, 'You cannot vote on your own resolution.');
  await Complaint.updateOne({ _id: complaint._id }, { $pull: { resolutionVotes: { user: req.user._id } } });
  if (works !== null) {
    await Complaint.updateOne(
      { _id: complaint._id, 'resolutionVotes.user': { $ne: req.user._id } },
      { $push: { resolutionVotes: { user: req.user._id, works } } }
    );
  }
  send(res, await load(req.params.id), req.user);
});

// POST /api/complaints/:id/escalate
export const escalateComplaint = asyncHandler(async (req, res) => {
  const complaint = await load(req.params.id);
  if (!OPEN_STATUSES.includes(complaint.status)) throw new ApiError(400, 'Only open complaints can be escalated.');
  if (complaint.isEscalated) throw new ApiError(400, 'This complaint is already in the Escalation Box.');
  const admin = req.user.role === 'admin';
  if (!admin && !env.demoMode) {
    if (!isParticipant(complaint, req.user)) throw new ApiError(403, 'Only residents affected by this complaint can escalate it.');
    if (complaint.escalationDeadline > new Date()) throw new ApiError(400, 'The resolution timer is still running.');
  }
  const now = new Date();
  Object.assign(complaint, {
    isEscalated: true, priority: 'high', escalatedAt: now,
    higherAuthorityDeadline: new Date(now.getTime() + env.higherAuthorityHours * 3600000),
  });
  complaint.thread.push({
    authorName: 'Accountability Timer', authorRole: 'system',
    message: 'Escalated to High Priority and opened to verified Volunteers, NGOs, and Brands. It moves to the higher authority stage if unresolved when the escalation timer ends.',
  });
  await complaint.save();
  send(res, complaint, req.user);
});

// POST /api/complaints/:id/forward-higher
export const forwardHigherAuthority = asyncHandler(async (req, res) => {
  const complaint = await load(req.params.id);
  if (!OPEN_STATUSES.includes(complaint.status)) throw new ApiError(400, 'Only open complaints can be forwarded.');
  if (!complaint.isEscalated) throw new ApiError(400, 'Escalate the complaint first.');
  if (complaint.forwardedToHigherAuthority) throw new ApiError(400, 'Already forwarded to the higher authority.');
  if (req.user.role !== 'admin' && !env.demoMode) {
    if (!isParticipant(complaint, req.user)) throw new ApiError(403, 'Only residents affected by this complaint can forward it.');
    if (!complaint.higherAuthorityDeadline || complaint.higherAuthorityDeadline > new Date()) {
      throw new ApiError(400, 'The escalation timer is still running.');
    }
  }
  await forwardToHigherAuthority(complaint._id, `Higher Authority Escalation (${req.user.username})`);
  const fresh = await load(req.params.id);
  const message = fresh.emailDelivery === 'sent'
    ? `Escalation email sent to ${fresh.forwardedToName}.`
    : fresh.emailDelivery === 'failed'
      ? 'Marked for higher authority. The email failed and will be retried.'
      : 'Marked for higher authority. No recipient email is configured yet, so no email was sent.';
  send(res, fresh, req.user, 200, { message });
});
