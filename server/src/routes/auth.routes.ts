import { Router } from 'express';
import {
  loginController,
  meController,
  signupController,
} from '../controllers/auth.controller.js';
import { requireAuth } from '../middleware/auth.js';
import { authRateLimiter } from '../middleware/rateLimit.js';

export const authRouter = Router();

authRouter.post('/signup', authRateLimiter, signupController);
authRouter.post('/login', authRateLimiter, loginController);
authRouter.get('/me', requireAuth, meController);
