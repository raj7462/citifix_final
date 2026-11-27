import express from 'express';
import { getBroadcasts, createBroadcast, updateBroadcast, deleteBroadcast } from '../controllers/broadcastController.js';
import { protect, optionalAuth, authorizeRoles, requireApproved } from '../middleware/auth.js';

const router = express.Router();
const publisher = [protect, requireApproved, authorizeRoles('authority')];

router.get('/', optionalAuth, getBroadcasts);
router.post('/', publisher, createBroadcast);
router.put('/:id', publisher, updateBroadcast);
router.delete('/:id', publisher, deleteBroadcast);

export default router;
