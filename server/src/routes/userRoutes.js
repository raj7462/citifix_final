import express from 'express';
import { updateProfile, updatePreferences, setBookmark, markRead, setServiceArea } from '../controllers/userController.js';
import { protect, authorizeRoles } from '../middleware/auth.js';

const router = express.Router();
router.use(protect);

router.patch('/me', updateProfile);
router.patch('/me/preferences', updatePreferences);
router.put('/me/bookmarks/:id', setBookmark);
router.post('/me/notifications/read', markRead);
router.put('/me/service-area', authorizeRoles('authority'), setServiceArea);

export default router;
