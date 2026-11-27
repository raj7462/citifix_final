import dotenv from 'dotenv';

dotenv.config();

const bool = (v) => String(v || '').trim().toLowerCase() === 'true';
const list = (v) =>
  String(v || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);

const parseJson = (v) => {
  if (!v) return {};
  try {
    return JSON.parse(v);
  } catch {
    throw new Error('HIGHER_AUTHORITY_EMAILS must be valid JSON, e.g. {"Delhi Jal Board":"office@example.org"}');
  }
};

// Read lazily so tests and scripts can set variables before first use.
export const env = {
  get nodeEnv() { return process.env.NODE_ENV || 'development'; },
  get isProd() { return this.nodeEnv === 'production'; },
  get port() { return Number(process.env.PORT) || 5000; },
  get mongoUri() { return process.env.MONGO_URI || ''; },
  get jwtSecret() { return process.env.JWT_SECRET || ''; },
  get jwtExpiresIn() { return process.env.JWT_EXPIRES_IN || '7d'; },
  get clientUrls() {
    const urls = list(process.env.CLIENT_URL);
    return urls.length ? urls : this.isProd ? [] : ['http://localhost:5173', 'http://localhost:4173'];
  },
  get cloudinary() {
    return {
      cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
      apiKey: process.env.CLOUDINARY_API_KEY || '',
      apiSecret: process.env.CLOUDINARY_API_SECRET || '',
      folder: process.env.CLOUDINARY_FOLDER || 'cityfix',
    };
  },
  get hasCloudinary() {
    const c = this.cloudinary;
    return Boolean(c.cloudName && c.apiKey && c.apiSecret);
  },
  get brevoKey() { return process.env.BREVO_API_KEY || ''; },
  get otpMinutes() { return Number(process.env.OTP_EXPIRES_MINUTES) || 10; },
  get higherAuthorityHours() {
    const h = Number(process.env.HIGHER_AUTHORITY_SLA_HOURS);
    return Number.isFinite(h) && h > 0 ? h : 72;
  },
  get higherAuthorityEmails() { return parseJson(process.env.HIGHER_AUTHORITY_EMAILS); },
  // Allows triggering escalation timers by hand. Keep false in production.
  get demoMode() { return bool(process.env.DEMO_MODE); },
  get cronSecret() { return process.env.CRON_SECRET || ''; },
};

/** Fail fast at boot when required configuration is missing or unsafe. */
export const validateEnv = () => {
  const errors = [];
  if (!env.mongoUri) errors.push('MONGO_URI is required.');
  if (env.jwtSecret.length < 32) errors.push('JWT_SECRET is required and must be at least 32 characters.');
  if (env.jwtSecret === 'cityfix_super_secret_jwt_key_2026' || /change_this|replace_with/i.test(env.jwtSecret)) {
    errors.push('JWT_SECRET is a published placeholder. Generate a new random value.');
  }
  if (env.isProd) {
    if (!env.clientUrls.length) errors.push('CLIENT_URL is required in production (your Vercel URL).');
    if (env.clientUrls.includes('*')) errors.push('CLIENT_URL cannot be "*" in production.');
    if (!env.hasCloudinary) errors.push('CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET are required in production.');
    if (!env.brevoKey) errors.push('BREVO_API_KEY is required in production (sign-up verification emails).');
    if (!process.env.BREVO_SENDER_EMAIL) errors.push('BREVO_SENDER_EMAIL is required in production.');
    if (env.demoMode) console.warn('[Config] DEMO_MODE=true: signed-in users can trigger escalation timers by hand.');
  }
  env.higherAuthorityEmails; // throws on malformed JSON
  if (errors.length) {
    throw new Error(`Invalid configuration:\n - ${errors.join('\n - ')}`);
  }
};
