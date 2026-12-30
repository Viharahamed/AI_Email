import { Router } from 'express';
import { processPrompt, setCloudConsent } from '../controllers/aiController';
import { requireSession } from '../middleware/authMiddleware';
import { aiRateLimiter } from '../middleware/rateLimiters';

const router = Router();

router.use(aiRateLimiter);
router.use(requireSession);

// POST /api/ai/process
router.post('/process', processPrompt);

// POST /api/ai/consent
router.post('/consent', setCloudConsent);

export default router;
