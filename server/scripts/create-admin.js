// Creates (or promotes) the administrator account that approves authorities and partners.
// Usage: set ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_PHONE, then `npm run create-admin`.
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import User from '../src/models/User.js';
import { password as checkPassword } from '../src/utils/validate.js';

const run = async () => {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const phone = String(process.env.ADMIN_PHONE || '').trim();
  if (!env.mongoUri || !email || !phone) throw new Error('Set MONGO_URI, ADMIN_EMAIL, ADMIN_PASSWORD and ADMIN_PHONE.');
  const password = checkPassword(process.env.ADMIN_PASSWORD);
  await connectDB();
  const existing = await User.findOne({ email });
  if (existing && existing.role !== 'admin') {
    throw new Error('That email belongs to a non-admin account. Use a separate email for the administrator.');
  }
  const user = existing || new User({ email, username: `admin_${email.split('@')[0]}`.slice(0, 40), primaryLocality: 'Connaught Place' });
  user.set({ phone, password, role: 'admin', approvalStatus: 'approved', isEmailVerified: true, isSuspended: false });
  await user.save();
  // Accounts stored before approvals existed are queued for review.
  await User.updateMany(
    { role: { $in: ['authority', 'volunteer'] }, approvalStatus: { $exists: false } },
    { $set: { approvalStatus: 'pending' } }
  );
  console.log(`[Admin] ${existing ? 'Updated' : 'Created'} administrator ${email}.`);
};

run()
  .catch((err) => { console.error(`[Admin] ${err.message}`); process.exitCode = 1; })
  .finally(() => mongoose.disconnect());
