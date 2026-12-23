import { Router } from 'express';
import {
  getMatchBallHistoryController,
  getMatchBallsController,
  getMatchController,
  getMatchSnapshotController,
  listMatchesController,
  simulateMatchController,
} from '../controllers/match.controller.js';
import {
  createPredictionController,
  getLeaderboardController,
  getMyPredictionsController,
} from '../controllers/prediction.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const matchRouter = Router();

matchRouter.get('/', listMatchesController);
matchRouter.get('/:id', getMatchController);
matchRouter.get('/:id/snapshot', getMatchSnapshotController);
matchRouter.get('/:id/balls/history', getMatchBallHistoryController);
matchRouter.get('/:id/balls', getMatchBallsController);
matchRouter.post('/:id/predictions', requireAuth, requireRole('fan'), createPredictionController);
matchRouter.get('/:id/predictions/me', requireAuth, getMyPredictionsController);
matchRouter.get('/:id/leaderboard', getLeaderboardController);
matchRouter.post('/:id/simulate', requireAuth, requireRole('admin'), simulateMatchController);
