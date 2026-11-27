import express from 'express';
import {
  listApplications, reviewApplication, getCredential, listPortalIssues, updatePortalIssue, getScreenshot,
  getOverview, listAccounts, setAccountAccess,
} from '../controllers/adminController.js';
import { protect, authorizeRoles } from '../middleware/auth.js';

const router = express.Router();
router.use(protect, authorizeRoles('admin'));

router.get('/overview', getOverview);
router.get('/accounts', listAccounts);
router.patch('/accounts/:id', setAccountAccess);
router.get('/applications', listApplications);
router.patch('/applications/:id', reviewApplication);
router.get('/applications/:id/credential', getCredential);
router.get('/portal-issues', listPortalIssues);
router.patch('/portal-issues/:id', updatePortalIssue);
router.get('/portal-issues/:id/screenshot', getScreenshot);

export default router;
