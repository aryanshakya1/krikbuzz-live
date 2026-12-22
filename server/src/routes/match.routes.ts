import { Router } from 'express';
import {
  getMatchBallsController,
  getMatchController,
  listMatchesController,
  simulateMatchController,
} from '../controllers/match.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.js';

export const matchRouter = Router();

matchRouter.get('/', listMatchesController);
matchRouter.get('/:id', getMatchController);
matchRouter.get('/:id/balls', getMatchBallsController);
matchRouter.post('/:id/simulate', requireAuth, requireRole('admin'), simulateMatchController);
