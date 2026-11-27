import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';

const pointSchema = new mongoose.Schema(
  { lat: { type: Number, required: true, min: -90, max: 90 }, lng: { type: Number, required: true, min: -180, max: 180 } },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String, required: [true, 'Username is required'], unique: true, trim: true,
      minlength: [3, 'Username must be at least 3 characters'], maxlength: 40,
    },
    email: {
      type: String, required: [true, 'Email address is required'], unique: true, lowercase: true, trim: true,
      match: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'Enter a valid email address'],
    },
    phone: {
      type: String, required: [true, 'Mobile number is required'], trim: true,
      match: [/^[6-9]\d{9}$/, 'Enter a valid 10-digit Indian mobile number'],
    },
    password: { type: String, required: [true, 'Password is required'], select: false },
    role: { type: String, enum: ['citizen', 'authority', 'volunteer', 'admin'], default: 'citizen', required: true },
    primaryLocality: { type: String, required: [true, 'Primary locality is required'], trim: true, maxlength: 80 },
    localityChangesUsed: { type: Number, default: 0 },
    maxLocalityChanges: { type: Number, default: 2 },
    // Authority-specific fields
    authorityDepartment: { type: String, trim: true, default: '' },
    badgeId: { type: String, trim: true, default: '', maxlength: 60 },
    // Volunteer / NGO / Brand fields
    volunteerType: { type: String, enum: ['', 'Volunteer', 'NGO', 'Brand'], default: '' },
    organizationName: { type: String, trim: true, default: '', maxlength: 120 },
    // Private storage reference to the uploaded ID badge / certificate (never a public URL)
    credentialRef: { type: String, default: '', select: false },
    hasCredential: { type: Boolean, default: false },
    approvalStatus: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
    // Synced across devices
    bookmarks: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Complaint' }],
    readNotifications: { type: [String], default: [] },
    preferences: {
      compactCards: { type: Boolean, default: true },
      escalationAlerts: { type: Boolean, default: true },
      notifyEscalation: { type: Boolean, default: true },
      notifyResolution: { type: Boolean, default: true },
      notifyMention: { type: Boolean, default: true },
    },
    serviceArea: { type: [pointSchema], default: [] },
    tokenVersion: { type: Number, default: 0, select: false },
    // Set by an administrator; a suspended account cannot sign in or use the API.
    isSuspended: { type: Boolean, default: false },
    // Email OTP verification (defaults true so previously stored accounts keep working)
    isEmailVerified: { type: Boolean, default: true },
    emailOtpHash: { type: String, select: false },
    emailOtpExpires: { type: Date, select: false },
    emailOtpAttempts: { type: Number, default: 0, select: false },
    emailOtpLastSentAt: { type: Date, select: false },
    resetOtpHash: { type: String, select: false },
    resetOtpExpires: { type: Date, select: false },
    resetOtpAttempts: { type: Number, default: 0, select: false },
    resetOtpLastSentAt: { type: Date, select: false },
  },
  { timestamps: true }
);

userSchema.pre('save', async function hashPassword(next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 12);
  next();
});

userSchema.methods.matchPassword = function matchPassword(entered) {
  return bcrypt.compare(entered, this.password);
};

userSchema.methods.displayName = function displayName() {
  if (this.role === 'authority') return this.authorityDepartment || this.username;
  if (this.role === 'volunteer') return this.organizationName || this.username;
  return this.username;
};

export default mongoose.model('User', userSchema);
