import express from 'express';
import {
  register, verifyOtp, resendOtp, login, getMe, updateLocality,
  forgotPassword, resetPassword, changePassword, adminLogin,
} from '../controllers/authController.js';
import { protect } from '../middleware/auth.js';
import { documentUpload } from '../middleware/upload.js';
import { limiter } from '../middleware/limits.js';

const router = express.Router();
const otpLimiter = limiter(20, 'Too many verification requests. Please try again after 15 minutes.');
const loginLimiter = limiter(20, 'Too many sign-in attempts. Please try again after 15 minutes.', true);
const adminLoginLimiter = limiter(10, 'Too many sign-in attempts. Please try again after 15 minutes.', true);
const registerLimiter = limiter(10, 'Too many sign-up attempts. Please try again after 15 minutes.');

router.post('/register', registerLimiter, documentUpload.single('credential'), register);
router.post('/verify-otp', otpLimiter, verifyOtp);
router.post('/resend-otp', otpLimiter, resendOtp);
router.post('/forgot-password', otpLimiter, forgotPassword);
router.post('/reset-password', otpLimiter, resetPassword);
router.post('/login', loginLimiter, login);
router.post('/admin/login', adminLoginLimiter, adminLogin);
router.get('/me', protect, getMe);
router.patch('/locality', protect, updateLocality);
router.patch('/password', protect, loginLimiter, changePassword);

export default router;
