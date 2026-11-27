import crypto from 'crypto';
import User from '../models/User.js';
import { env } from '../config/env.js';
import { AUTHORITIES } from '../constants.js';
import { signToken } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/errorHandler.js';
import { sendOtpEmail } from '../utils/brevoEmail.js';
import { formatUser } from '../utils/serialize.js';
import { saveFile, removeFile } from '../services/storage.js';
import { ApiError, str, isEmail, password as checkPassword, exactInsensitive } from '../utils/validate.js';

const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const GENERIC_RESEND = 'If that account needs a code, a new one has been sent.';

const readEmail = (value) => {
  const email = str(value, { name: 'Email address', required: true, max: 120 }).toLowerCase();
  if (!isEmail(email)) throw new ApiError(400, 'Enter a valid email address.');
  return email;
};

const cleanPhone = (value) =>
  str(value, { name: 'Mobile number', required: true, max: 20 }).replace(/[\s-]/g, '').replace(/^(\+91|91(?=\d{10}$))/, '');

const hashOtp = (email, otp) =>
  crypto.createHmac('sha256', env.jwtSecret).update(`${email}:${otp}`).digest('hex');

const matches = (a, b) => {
  const x = Buffer.from(String(a || ''), 'hex');
  const y = Buffer.from(String(b || ''), 'hex');
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

const readLoginPassword = (value) => {
  if (typeof value !== 'string' || !value || value.length > 200) {
    throw new ApiError(400, 'Please provide email and password.');
  }
  return value;
};

const SUSPENDED = 'This account has been suspended. Contact the City Fix team.';

const OTP_FIELDS = {
  verify: ['emailOtpHash', 'emailOtpExpires', 'emailOtpAttempts', 'emailOtpLastSentAt'],
  reset: ['resetOtpHash', 'resetOtpExpires', 'resetOtpAttempts', 'resetOtpLastSentAt'],
};
const select = (kind) => OTP_FIELDS[kind].map((f) => `+${f}`).join(' ');

const issueOtp = async (user, purpose) => {
  const [hash, expires, attempts, sent] = OTP_FIELDS[purpose];
  const otp = crypto.randomInt(100000, 1000000).toString();
  user[hash] = hashOtp(user.email, otp);
  user[expires] = new Date(Date.now() + env.otpMinutes * 60 * 1000);
  user[attempts] = 0;
  user[sent] = new Date();
  await user.save();
  try {
    await sendOtpEmail({ toEmail: user.email, toName: user.username, otp, expiresMinutes: env.otpMinutes, purpose });
  } catch (err) {
    console.error('[Email] OTP delivery failed:', err.message);
    user[sent] = undefined;
    await user.save();
    const failure = new ApiError(502, 'We could not send the email right now. Please try again shortly.');
    failure.expose = true;
    throw failure;
  }
};

const coolingDown = (user, purpose) => {
  const sent = user[OTP_FIELDS[purpose][3]];
  return sent ? Math.max(0, OTP_RESEND_COOLDOWN_MS - (Date.now() - sent.getTime())) : 0;
};

/** Check a submitted code, counting failed attempts atomically. */
const consumeOtp = async (user, otp, purpose) => {
  const [hash, expires, attempts] = OTP_FIELDS[purpose];
  if (!user[hash] || !user[expires] || user[expires] < new Date()) {
    throw new ApiError(400, 'The code has expired. Please request a new one.');
  }
  const counted = await User.findOneAndUpdate(
    { _id: user._id, [attempts]: { $lt: MAX_OTP_ATTEMPTS } },
    { $inc: { [attempts]: 1 } },
    { new: true }
  ).select(`+${attempts}`);
  if (!counted) throw new ApiError(429, 'Maximum attempts exceeded. Please request a new code.');
  if (!matches(user[hash], hashOtp(user.email, otp))) {
    throw new ApiError(400, `Invalid code. ${Math.max(0, MAX_OTP_ATTEMPTS - counted[attempts])} attempt(s) remaining.`);
  }
  user[hash] = undefined;
  user[expires] = undefined;
  user[attempts] = 0;
};

const readOtp = (value) => {
  const otp = String(value ?? '').trim();
  if (!/^\d{6}$/.test(otp)) throw new ApiError(400, 'Enter the 6-digit numeric code.');
  return otp;
};

// POST /api/auth/register
export const register = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const email = readEmail(body.email);
  const username = str(body.username, { name: 'Username', required: true, min: 3, max: 40 });
  const phone = cleanPhone(body.phone);
  const password = checkPassword(body.password);
  const primaryLocality = str(body.primaryLocality, { name: 'Primary locality', required: true, max: 80 });
  const role = str(body.role) || 'citizen';
  if (!['citizen', 'authority', 'volunteer'].includes(role)) throw new ApiError(400, 'Choose a valid account type.');

  const profile = { authorityDepartment: '', badgeId: '', volunteerType: '', organizationName: '' };
  if (role === 'authority') {
    profile.authorityDepartment = str(body.authorityDepartment, { name: 'Authority department', required: true });
    if (!AUTHORITIES.includes(profile.authorityDepartment)) throw new ApiError(400, 'Please select your authority department.');
    profile.badgeId = str(body.badgeId, { name: 'Badge ID', max: 60 });
    if (!profile.badgeId && !req.file) throw new ApiError(400, 'Provide your unique badge ID or upload your official ID badge.');
  }
  if (role === 'volunteer') {
    profile.volunteerType = str(body.volunteerType);
    if (!['Volunteer', 'NGO', 'Brand'].includes(profile.volunteerType)) {
      throw new ApiError(400, 'Select whether you are registering as a Volunteer, NGO, or Brand.');
    }
    if (!req.file) throw new ApiError(400, 'Please upload your group credentials or registration certificate.');
    profile.organizationName = str(body.organizationName, { name: 'Organisation name', max: 120 }) || username;
  }

  const existing = await User.findOne({ email }).select(`+password +credentialRef ${select('verify')}`);
  if (existing) {
    if (existing.isEmailVerified !== false) throw new ApiError(409, 'An account with that email already exists.');
    // A live unverified sign-up can only be edited by someone who knows its password.
    if (existing.emailOtpExpires > new Date() && !(await existing.matchPassword(password))) {
      throw new ApiError(409, 'A sign-up for this email is awaiting verification. Try again after the code expires.');
    }
  }
  const taken = await User.findOne({ username: exactInsensitive(username), email: { $ne: email } });
  if (taken) throw new ApiError(409, 'That username is already taken.');

  const user = existing || new User({ email });
  user.set({
    username, phone, password, role, primaryLocality, ...profile,
    isEmailVerified: false,
    approvalStatus: role === 'citizen' ? 'approved' : 'pending',
  });
  await user.validate();

  const oldRef = user.credentialRef;
  let newRef = '';
  if (req.file && role !== 'citizen') {
    newRef = (await saveFile(req.file, { folder: 'credentials', isPrivate: true })).ref;
    user.credentialRef = newRef;
    user.hasCredential = true;
  }

  try {
    await issueOtp(user, 'verify');
  } catch (err) {
    if (!existing && !user.isNew) await User.deleteOne({ _id: user._id });
    await removeFile(newRef);
    throw err;
  }
  if (newRef && oldRef) await removeFile(oldRef);

  res.status(201).json({
    success: true,
    requiresVerification: true,
    email: user.email,
    message: `Verification code sent to ${user.email}. Enter the 6-digit code to complete registration.`,
  });
});

// POST /api/auth/verify-otp
export const verifyOtp = asyncHandler(async (req, res) => {
  const email = readEmail(req.body.email);
  const otp = readOtp(req.body.otp);
  const user = await User.findOne({ email }).select(`+tokenVersion ${select('verify')}`);
  // An already-verified account must sign in with its password; no token is issued here.
  if (!user || user.isEmailVerified !== false) {
    throw new ApiError(400, 'Nothing to verify for this email. Please sign in.');
  }
  await consumeOtp(user, otp, 'verify');
  user.isEmailVerified = true;
  user.emailOtpLastSentAt = undefined;
  await user.save();
  res.json({ success: true, token: signToken(user), user: formatUser(user), message: 'Email verified successfully!' });
});

// POST /api/auth/resend-otp
export const resendOtp = asyncHandler(async (req, res) => {
  const email = readEmail(req.body.email);
  const user = await User.findOne({ email }).select(select('verify'));
  if (user && user.isEmailVerified === false) {
    const wait = coolingDown(user, 'verify');
    if (wait) throw new ApiError(429, `Please wait ${Math.ceil(wait / 1000)}s before requesting another code.`);
    await issueOtp(user, 'verify');
  }
  res.json({ success: true, message: GENERIC_RESEND });
});

// POST /api/auth/forgot-password
export const forgotPassword = asyncHandler(async (req, res) => {
  const email = readEmail(req.body.email);
  const user = await User.findOne({ email }).select(select('reset'));
  if (user && !coolingDown(user, 'reset')) {
    // Respond identically whether or not the account exists.
    await issueOtp(user, 'reset').catch((err) => console.error('[Auth] Reset email failed:', err.message));
  }
  res.json({ success: true, message: 'If an account exists for that email, a reset code has been sent.' });
});

// POST /api/auth/reset-password
export const resetPassword = asyncHandler(async (req, res) => {
  const email = readEmail(req.body.email);
  const otp = readOtp(req.body.otp);
  const next = checkPassword(req.body.password);
  const user = await User.findOne({ email }).select(`+tokenVersion ${select('reset')}`);
  if (!user) throw new ApiError(400, 'The code has expired. Please request a new one.');
  await consumeOtp(user, otp, 'reset');
  user.password = next;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.isEmailVerified = true;
  await user.save();
  res.json({ success: true, message: 'Password updated. Please sign in with your new password.' });
});

// POST /api/auth/login
export const login = asyncHandler(async (req, res) => {
  const email = readEmail(req.body.email);
  const password = readLoginPassword(req.body.password);
  const user = await User.findOne({ email }).select(`+password +tokenVersion ${select('verify')}`);
  if (!user || !(await user.matchPassword(password))) {
    throw new ApiError(401, 'Invalid email or password.');
  }
  if (user.isSuspended) throw new ApiError(403, SUSPENDED);
  if (user.isEmailVerified === false) {
    if (!coolingDown(user, 'verify')) await issueOtp(user, 'verify');
    return res.status(403).json({
      success: false,
      requiresVerification: true,
      email: user.email,
      message: `Email not verified yet. Enter the 6-digit code sent to ${user.email}.`,
    });
  }
  res.json({ success: true, token: signToken(user), user: formatUser(user) });
});

// POST /api/auth/admin/login — administrator accounts only
export const adminLogin = asyncHandler(async (req, res) => {
  const email = readEmail(req.body.email);
  const password = readLoginPassword(req.body.password);
  const user = await User.findOne({ email, role: 'admin' }).select('+password +tokenVersion');
  // One message for every failure, so this form does not reveal which emails are administrators.
  if (!user || !(await user.matchPassword(password)) || user.isEmailVerified === false) {
    throw new ApiError(401, 'Invalid administrator email or password.');
  }
  if (user.isSuspended) throw new ApiError(403, SUSPENDED);
  res.json({ success: true, token: signToken(user), user: formatUser(user) });
});

// GET /api/auth/me
export const getMe = asyncHandler(async (req, res) => {
  res.json({ success: true, user: formatUser(req.user) });
});

// PATCH /api/auth/locality
export const updateLocality = asyncHandler(async (req, res) => {
  const next = str(req.body.primaryLocality, { name: 'New locality name', required: true, max: 80 });
  const user = req.user;
  if (user.primaryLocality.toLowerCase() === next.toLowerCase()) {
    return res.json({ success: true, user: formatUser(user), message: 'Locality unchanged.' });
  }
  const updated = await User.findOneAndUpdate(
    { _id: user._id, localityChangesUsed: { $lt: user.maxLocalityChanges } },
    { $set: { primaryLocality: next }, $inc: { localityChangesUsed: 1 } },
    { new: true }
  );
  if (!updated) {
    throw new ApiError(403, `Primary locality change limit reached (${user.maxLocalityChanges}/${user.maxLocalityChanges} used).`);
  }
  res.json({
    success: true,
    user: formatUser(updated),
    message: `Primary locality updated to ${next} (${updated.maxLocalityChanges - updated.localityChangesUsed} change(s) remaining).`,
  });
});

// PATCH /api/auth/password
export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword } = req.body;
  const next = checkPassword(req.body.newPassword);
  const user = await User.findById(req.user._id).select('+password +tokenVersion');
  if (typeof currentPassword !== 'string' || !(await user.matchPassword(currentPassword))) {
    throw new ApiError(400, 'Your current password is incorrect.');
  }
  user.password = next;
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  await user.save();
  res.json({ success: true, token: signToken(user), message: 'Password changed. Other devices have been signed out.' });
});

export { cleanPhone };
