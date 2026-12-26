import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';
import {
  getPushConfigController,
  getPushStatusController,
  postPushSubscribeController,
  postPushUnsubscribeController,
} from '../controllers/push.controller.js';
import { requireAuth } from '../middleware/auth.js';

const pushMutationRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.NODE_ENV === 'test' ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many push subscription requests, please try again later.' },
});

export const pushRouter = Router();

pushRouter.get('/config', getPushConfigController);
pushRouter.get('/status', requireAuth, getPushStatusController);
pushRouter.post('/subscribe', requireAuth, pushMutationRateLimiter, postPushSubscribeController);
pushRouter.post('/unsubscribe', requireAuth, pushMutationRateLimiter, postPushUnsubscribeController);
