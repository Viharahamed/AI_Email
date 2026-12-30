import { rateLimit, RateLimitRequestHandler } from 'express-rate-limit';
import { Request } from 'express';
import { getSessionIdFromRequest } from './authMiddleware';
import { authService } from '../services/authService';

export interface LimiterConfig {
  windowMs: number;
  max: number;
  message?: string;
}

export function createRateLimiter(config: LimiterConfig): RateLimitRequestHandler {
  return rateLimit({
    windowMs: config.windowMs,
    max: config.max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    validate: { keyGeneratorIpFallback: false },
    keyGenerator: (req: Request) => {
      const sessionId = getSessionIdFromRequest(req);
      // Scope rate limits by session only for Gmail-authenticated sessions;
      // anonymous/Mock Mode traffic is keyed by client IP to prevent session-rotation bypass.
      if (sessionId && authService.isAuthenticated(sessionId)) {
        return `auth_sid:${sessionId}`;
      }
      return `ip:${req.ip || 'unknown'}`;
    },
    handler: (_req, res) => {
      res.status(429).json({
        success: false,
        error: config.message || 'Too many requests. Please try again later.'
      });
    }
  });
}

const FIFTEEN_MINUTES = 15 * 60 * 1000;

export const globalApiLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES,
  max: Number(process.env.RATE_LIMIT_GLOBAL_MAX) || 500
});

export const authRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES,
  max: Number(process.env.RATE_LIMIT_AUTH_MAX) || 40,
  message: 'Too many authentication requests. Please try again later.'
});

export const aiRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES,
  max: Number(process.env.RATE_LIMIT_AI_MAX) || 40,
  message: 'Too many AI assistant requests. Please try again later.'
});

export const mailRateLimiter = createRateLimiter({
  windowMs: FIFTEEN_MINUTES,
  max: Number(process.env.RATE_LIMIT_MAIL_MAX) || 200,
  message: 'Too many mailbox requests. Please try again later.'
});
