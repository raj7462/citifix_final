import Complaint from '../models/Complaint.js';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { OPEN_STATUSES } from '../constants.js';
import { resolveHigherAuthorityTarget } from './routingEngine.js';
import { sendHigherAuthorityEscalationEmail } from './brevoEmail.js';

const MAX_EMAIL_ATTEMPTS = 3;
const RETRY_AFTER_MS = 10 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const systemEntry = (authorName, message, createdAt = new Date()) => ({
  authorName, authorRole: 'system', message, createdAt,
});

/** Deliver (or retry) the higher authority email for an already-forwarded complaint. */
const deliverEmail = async (complaintId) => {
  const staleBefore = new Date(Date.now() - RETRY_AFTER_MS);
  // Atomic claim so two runs never send the same email twice.
  const complaint = await Complaint.findOneAndUpdate(
    {
      _id: complaintId,
      forwardedToHigherAuthority: true,
      status: { $ne: 'verified' },
      emailAttempts: { $lt: MAX_EMAIL_ATTEMPTS },
      $or: [
        { emailDelivery: '' },
        { emailDelivery: 'failed', emailLastAttemptAt: { $lte: staleBefore } },
        { emailDelivery: 'not_configured' },
      ],
    },
    { $set: { emailDelivery: 'sending', emailLastAttemptAt: new Date() }, $inc: { emailAttempts: 1 } },
    { new: true }
  );
  if (!complaint) return null;

  const target = resolveHigherAuthorityTarget(complaint);
  const set = { forwardedToName: target.name };
  let note;

  if (!target.email || !env.brevoKey) {
    set.emailDelivery = 'not_configured';
    set.emailAttempts = 0;
    note = '';
  } else {
    try {
      const citizen = await User.findById(complaint.createdBy).select('username email phone');
      const result = await sendHigherAuthorityEscalationEmail({
        complaint,
        higherAuthorityName: target.name,
        higherAuthorityEmail: target.email,
        citizenUser: citizen,
      });
      set.emailDelivery = 'sent';
      set.forwardedToEmail = target.email;
      set.forwardEmailMessageId = result?.messageId || '';
      note = `Escalation email sent to ${target.name}.`;
    } catch (err) {
      console.error(`[HigherAuthorityEmail] Delivery failed for ${complaintId}:`, err.message);
      set.emailDelivery = 'failed';
      note = complaint.emailAttempts >= MAX_EMAIL_ATTEMPTS
        ? `The escalation email to ${target.name} could not be delivered after ${MAX_EMAIL_ATTEMPTS} attempts.`
        : '';
    }
  }

  const update = { $set: set };
  if (note) update.$push = { thread: systemEntry('Higher Authority Escalation', note) };
  return Complaint.findByIdAndUpdate(complaintId, update, { new: true });
};

/** Move one escalated complaint to the higher authority stage. */
export const forwardToHigherAuthority = async (complaintId, triggerSource = 'Accountability Timer') => {
  const now = new Date();
  const claimed = await Complaint.findOneAndUpdate(
    { _id: complaintId, forwardedToHigherAuthority: { $ne: true }, status: { $in: OPEN_STATUSES } },
    {
      $set: { isEscalated: true, priority: 'high', forwardedToHigherAuthority: true, forwardedAt: now, emailDelivery: '', emailAttempts: 0 },
      $push: {
        thread: systemEntry(
          triggerSource,
          'URGENT HIGHER AUTHORITY: this complaint was not resolved within the escalation window and has been marked for higher authority action.',
          now
        ),
      },
      $inc: { __v: 1 },
    },
    { new: true }
  );
  if (!claimed) return null;
  return (await deliverEmail(claimed._id)) || claimed;
};

const runCheck = async () => {
  const now = new Date();
  const higherMs = env.higherAuthorityHours * HOUR;
  const summary = { escalated: 0, forwarded: 0, autoClosed: 0 };

  // Stage 1: department timer expired -> Escalation Box
  const stalled = await Complaint.find({ isEscalated: false, status: { $in: OPEN_STATUSES }, escalationDeadline: { $lte: now } }).select('_id');
  for (const { _id } of stalled) {
    const deadline = new Date(now.getTime() + higherMs);
    const result = await Complaint.updateOne(
      { _id, isEscalated: false, status: { $in: OPEN_STATUSES } },
      {
        $set: { isEscalated: true, priority: 'high', escalatedAt: now, higherAuthorityDeadline: deadline },
        $push: {
          thread: systemEntry(
            'Accountability Timer',
            'Resolution timer expired. Moved to the Escalation Box at high priority and opened to verified Volunteers, NGOs and Brands.',
            now
          ),
        },
        $inc: { __v: 1 },
      }
    );
    summary.escalated += result.modifiedCount;
  }

  // Backfill deadlines on older escalated records
  const missing = await Complaint.find({ isEscalated: true, forwardedToHigherAuthority: { $ne: true }, higherAuthorityDeadline: null, status: { $in: OPEN_STATUSES } });
  for (const c of missing) {
    const base = c.escalatedAt ? c.escalatedAt.getTime() : now.getTime();
    await Complaint.updateOne({ _id: c._id }, { $set: { higherAuthorityDeadline: new Date(base + higherMs) } });
  }

  // Stage 2: escalation window expired -> higher authority
  const overdue = await Complaint.find({ isEscalated: true, forwardedToHigherAuthority: { $ne: true }, status: { $in: OPEN_STATUSES }, higherAuthorityDeadline: { $ne: null, $lte: now } }).select('_id');
  for (const { _id } of overdue) {
    if (await forwardToHigherAuthority(_id, 'Higher Authority Escalation')) summary.forwarded += 1;
  }

  // Retry failed or previously unconfigured deliveries
  const retry = await Complaint.find({
    forwardedToHigherAuthority: true,
    status: { $in: OPEN_STATUSES },
    emailDelivery: { $in: env.brevoKey ? ['', 'failed', 'not_configured'] : [] },
    emailAttempts: { $lt: MAX_EMAIL_ATTEMPTS },
  }).select('_id category tags routedDepartment').limit(25);
  for (const c of retry) {
    if (resolveHigherAuthorityTarget(c).email) await deliverEmail(c._id);
  }

  // 24-hour citizen review expired -> close automatically
  const expired = await Complaint.find({ status: 'fix_submitted', reviewDeadline: { $ne: null, $lte: now } }).select('_id');
  for (const { _id } of expired) {
    const result = await Complaint.updateOne(
      { _id, status: 'fix_submitted', reviewDeadline: { $lte: now } },
      {
        $set: { status: 'verified', autoClosed: true, isEscalated: false, verifiedAt: now },
        $push: { thread: systemEntry('Accountability Timer', 'Closed automatically: no citizen review within 24 hours.', now) },
        $inc: { __v: 1 },
      }
    );
    summary.autoClosed += result.modifiedCount;
  }

  return summary;
};

let running = null;
export const runEscalationCheck = () => {
  if (!running) running = runCheck().finally(() => { running = null; });
  return running;
};

export const startEscalationScheduler = () => {
  const tick = () => runEscalationCheck().catch((err) => console.error('[EscalationJob]', err.message));
  tick();
  return setInterval(tick, 30 * 1000);
};
