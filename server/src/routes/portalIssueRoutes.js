import express from 'express';
import { createPortalIssue } from '../controllers/portalIssueController.js';
import { imageUpload } from '../middleware/upload.js';
import { limiter } from '../middleware/limits.js';

const router = express.Router();

router.post('/', limiter(8, 'Too many reports. Please try again later.'), imageUpload.single('screenshot'), createPortalIssue);

export default router;
