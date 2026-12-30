import crypto from 'crypto';
import { Request, Response, NextFunction } from 'express';

export const SESSION_COOKIE_NAME = 'auramail_sid';
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Ephemeral fallback only for non-production local/test runs when SESSION_SECRET is unset
const EPHEMERAL_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getSessionSecret(): string {
  const configured = process.env.SESSION_SECRET?.trim();
  if (configured && configured.length >= 16) {
    return configured;
  }
  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET (at least 16 characters) must be configured in production.');
  }
  return EPHEMERAL_DEV_SECRET;
}

export function signSessionId(sessionId: string, expiresAt: number = Date.now() + SESSION_TTL_MS): string {
  const payload = `${sessionId}.${expiresAt}`;
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySignedSession(cookieVal: string): string | null {
  const parts = cookieVal.split('.');
  if (parts.length !== 3) return null;

  const [sessionId, expiresAtStr, providedSig] = parts;
  if (!sessionId || !expiresAtStr || !providedSig) return null;

  const expiresAt = Number(expiresAtStr);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
    return null;
  }

  const payload = `${sessionId}.${expiresAtStr}`;
  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(payload)
    .digest('base64url');

  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length) return null;

  return crypto.timingSafeEqual(a, b) ? sessionId : null;
}

export function parseCookies(cookieHeader?: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;

  for (const part of cookieHeader.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function getSessionIdFromRequest(req: Request): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const raw = cookies[SESSION_COOKIE_NAME];
  if (!raw) return null;
  return verifySignedSession(raw);
}

export function createNewSessionId(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function setSessionCookie(
  req: Request,
  res: Response,
  sessionId: string,
  ttlMs: number = SESSION_TTL_MS
): void {
  const isSecure =
    process.env.NODE_ENV === 'production' ||
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https';

  const expiresAt = Date.now() + ttlMs;
  const signed = signSessionId(sessionId, expiresAt);
  res.cookie(SESSION_COOKIE_NAME, signed, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(isSecure),
    path: '/',
    maxAge: ttlMs
  });
}

export function clearSessionCookie(req: Request, res: Response): void {
  const isSecure =
    process.env.NODE_ENV === 'production' ||
    req.secure ||
    req.headers['x-forwarded-proto'] === 'https';

  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(isSecure),
    path: '/'
  });
}

export interface AuthenticatedRequest extends Request {
  sessionId?: string;
}

export function requireSession(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const sessionId = getSessionIdFromRequest(req);
  if (!sessionId) {
    return res.status(401).json({
      success: false,
      error: 'Authentication session required.'
    });
  }
  req.sessionId = sessionId;
  return next();
}
