import express from 'express';
import {
  getComplaints, getComplaint, getSimilarComplaints, createComplaint, toggleSupport, addToThread,
  authorityDecision, submitResolution, verifyResolution, voteResolution, escalateComplaint, forwardHigherAuthority,
} from '../controllers/complaintController.js';
import { protect, optionalAuth, authorizeRoles, requireApproved } from '../middleware/auth.js';
import { imageUpload } from '../middleware/upload.js';
import { limiter } from '../middleware/limits.js';

const router = express.Router();
const writes = limiter(120, 'Too many actions in a short time. Please wait a few minutes.');
// Authentication and permission checks run before any file is accepted.
const member = [protect, writes, requireApproved];

router.get('/', optionalAuth, getComplaints);
router.get('/similar', getSimilarComplaints);
router.get('/:id', optionalAuth, getComplaint);
router.post('/', member, authorizeRoles('citizen'), imageUpload.fields([{ name: 'photo', maxCount: 1 }, { name: 'photos', maxCount: 4 }]), createComplaint);
router.patch('/:id/support', member, toggleSupport);
router.post('/:id/thread', member, imageUpload.single('photo'), addToThread);
router.patch('/:id/decision', member, authorizeRoles('authority'), authorityDecision);
router.post('/:id/resolution', member, authorizeRoles('authority', 'volunteer'), imageUpload.single('photo'), submitResolution);
router.patch('/:id/verify', member, authorizeRoles('citizen'), verifyResolution);
router.put('/:id/resolution-vote', member, voteResolution);
router.post('/:id/escalate', member, escalateComplaint);
router.post('/:id/forward-higher', member, forwardHigherAuthority);

export default router;
