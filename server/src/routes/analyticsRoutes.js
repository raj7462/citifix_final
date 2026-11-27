import express from 'express';
import { getStats, getLeaderboard, getPartners, getResolvers, getDepartments } from '../controllers/analyticsController.js';

const router = express.Router();

router.get('/stats', getStats);
router.get('/leaderboard', getLeaderboard);
router.get('/partners', getPartners);
router.get('/resolvers', getResolvers);
router.get('/departments', getDepartments);

export default router;
