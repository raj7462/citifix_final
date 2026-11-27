import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { env } from '../config/env.js';

export const signToken = (user) =>
  jwt.sign({ id: String(user._id), v: user.tokenVersion || 0 }, env.jwtSecret, {
    expiresIn: env.jwtExpiresIn,
    algorithm: 'HS256',
  });

const readUser = async (req) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return { token: false, user: null };
  try {
    const decoded = jwt.verify(header.slice(7), env.jwtSecret, { algorithms: ['HS256'] });
    const user = await User.findById(decoded.id).select('+tokenVersion');
    if (
      !user || (user.tokenVersion || 0) !== (decoded.v || 0) ||
      user.isEmailVerified === false || user.isSuspended
    ) {
      return { token: true, user: null };
    }
    return { token: true, user };
  } catch (err) {
    if (err.name === 'JsonWebTokenError' || err.name === 'TokenExpiredError') return { token: true, user: null };
    throw err; // database errors must not look like an expired session
  }
};

export const protect = async (req, res, next) => {
  try {
    const { token, user } = await readUser(req);
    if (!token) return res.status(401).json({ success: false, message: 'Not authorized. Please log in.' });
    if (!user) return res.status(401).json({ success: false, message: 'Invalid or expired session token.' });
    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
};

export const optionalAuth = async (req, _res, next) => {
  try {
    req.user = (await readUser(req)).user;
    next();
  } catch (err) {
    next(err);
  }
};

export const authorizeRoles = (...roles) => (req, res, next) => {
  if (!req.user || !roles.includes(req.user.role)) {
    return res.status(403).json({ success: false, message: `Access restricted to roles: ${roles.join(', ')}` });
  }
  next();
};

/** Authorities and community partners may act only after an administrator approves them. */
export const requireApproved = (req, res, next) => {
  if (['authority', 'volunteer'].includes(req.user?.role) && req.user.approvalStatus !== 'approved') {
    return res.status(403).json({
      success: false,
      message:
        req.user.approvalStatus === 'rejected'
          ? 'Your registration was not approved. Contact the City Fix team.'
          : 'Your account is awaiting administrator approval.',
    });
  }
  next();
};
