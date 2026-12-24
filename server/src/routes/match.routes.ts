import { Router } from 'express';
import { postAskMatchController } from '../controllers/ask.controller.js';
import {
  getChatHistoryController,
  postChatMessageController,
} from '../controllers/chat.controller.js';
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
import {
  getInningsSummaryController,
  postGenerateSummaryController,
} from '../controllers/summary.controller.js';

export const matchRouter = Router();

matchRouter.get('/', listMatchesController);
matchRouter.get('/:id', getMatchController);
matchRouter.get('/:id/snapshot', getMatchSnapshotController);
matchRouter.get('/:id/balls/history', getMatchBallHistoryController);
matchRouter.get('/:id/balls', getMatchBallsController);
matchRouter.post('/:id/predictions', requireAuth, requireRole('fan'), createPredictionController);
matchRouter.get('/:id/predictions/me', requireAuth, getMyPredictionsController);
matchRouter.get('/:id/leaderboard', getLeaderboardController);
matchRouter.get('/:id/chat', getChatHistoryController);
matchRouter.post('/:id/chat', requireAuth, requireRole('fan'), postChatMessageController);
matchRouter.post('/:id/ask', requireAuth, postAskMatchController);
matchRouter.get('/:id/innings/:innings/summary', getInningsSummaryController);
matchRouter.post(
  '/:id/innings/:innings/summary/generate',
  requireAuth,
  postGenerateSummaryController,
);
matchRouter.post('/:id/simulate', requireAuth, requireRole('admin'), simulateMatchController);
