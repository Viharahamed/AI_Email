import { Router } from 'express';
import { getAuthUrl, handleGoogleCallback, getAuthStatus, logout } from '../controllers/authController';
import { requireSession } from '../middleware/authMiddleware';
import { authRateLimiter } from '../middleware/rateLimiters';

const router = Router();

router.get('/google/url', authRateLimiter, getAuthUrl);
router.get('/google/callback', authRateLimiter, handleGoogleCallback);
router.get('/status', getAuthStatus);
router.post('/logout', authRateLimiter, requireSession, logout);

export default router;
