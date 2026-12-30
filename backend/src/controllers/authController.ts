import { Request, Response } from 'express';
import { authService, OAuthStateError } from '../services/authService';
import { aiConsentStore } from '../services/aiConsentStore';
import {
  AuthenticatedRequest,
  clearSessionCookie,
  createNewSessionId,
  getSessionIdFromRequest,
  setSessionCookie
} from '../middleware/authMiddleware';
import { getSafeErrorMessage } from '../utils/errorResponse';
import { RedirectValidationError, validateFrontendRedirectUrl } from '../utils/redirectValidation';

export const getAuthUrl = (req: Request, res: Response) => {
  try {
    let sessionId = getSessionIdFromRequest(req);
    if (!sessionId) {
      sessionId = createNewSessionId();
      setSessionCookie(req, res, sessionId);
    }
    const url = authService.generateAuthUrl(sessionId);
    res.json({ success: true, url });
  } catch (err: any) {
    res.status(500).json({ success: false, error: getSafeErrorMessage(err, 'Failed to generate auth URL') });
  }
};

export const handleGoogleCallback = async (req: Request, res: Response) => {
  let frontendUrl: string;
  try {
    frontendUrl = validateFrontendRedirectUrl(process.env.FRONTEND_URL);
  } catch (err: any) {
    if (err instanceof RedirectValidationError) {
      return res.status(500).json({ success: false, error: err.message });
    }
    return res.status(500).json({ success: false, error: 'Invalid redirect configuration' });
  }

  try {
    const code = req.query.code as string;
    const state = req.query.state as string | undefined;
    if (!code) {
      return res.status(400).send('Authorization code missing');
    }

    const currentSessionId = getSessionIdFromRequest(req);
    const { newSessionId } = await authService.handleCallback(code, state, currentSessionId);

    setSessionCookie(req, res, newSessionId);
    return res.redirect(`${frontendUrl}?auth=success`);
  } catch (err: any) {
    if (err instanceof OAuthStateError) {
      return res.status(403).json({
        success: false,
        error: err.message
      });
    }

    const diag = err?._oauthDiagnostics || {};
    const rawMsg = typeof err?.message === 'string' ? err.message : 'Unknown error';
    const sanitizedMessage = rawMsg.replace(/(code|access_token|refresh_token|client_secret|state)=[^&\s]+/gi, '$1=[REDACTED]');
    const googleErrorCode = err?.response?.data?.error || (typeof err?.code === 'string' || typeof err?.code === 'number' ? err.code : undefined);
    const httpStatus = err?.response?.status || err?.status;
    const googleErrorDescription = err?.response?.data?.error_description;

    console.error('[OAuth Callback Error]', JSON.stringify({
      errorName: err?.name || 'Error',
      sanitizedMessage,
      googleErrorCode,
      httpStatus,
      googleErrorDescription,
      stage: diag.stage || 'unknown',
      hasCode: Boolean(req.query.code),
      stateValidated: Boolean(diag.stateValidated),
      tokenExchangeCompleted: Boolean(diag.tokenExchangeCompleted),
      tokenPersistenceCompleted: Boolean(diag.tokenPersistenceCompleted)
    }));

    const safeMsg = getSafeErrorMessage(err, 'Authentication failed');
    return res.redirect(`${frontendUrl}?auth=error&message=${encodeURIComponent(safeMsg)}`);
  }
};

export const getAuthStatus = async (req: Request, res: Response) => {
  try {
    let sessionId = getSessionIdFromRequest(req);
    if (!sessionId) {
      sessionId = createNewSessionId();
      setSessionCookie(req, res, sessionId);
    }

    const authenticated = authService.isAuthenticated(sessionId);
    let user = null;
    if (authenticated) {
      user = await authService.getUserProfile(sessionId);
    }

    const cloudAiEnabled = Boolean(
      process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key'
    );

    res.json({
      success: true,
      authenticated,
      user,
      provider: authenticated ? 'gmail' : 'mock',
      cloudAiEnabled,
      cloudAiConsent: aiConsentStore.getConsent(sessionId)
    });
  } catch (err: any) {
    res.status(500).json({ success: false, error: getSafeErrorMessage(err, 'Failed to check auth status') });
  }
};

export const logout = async (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.sessionId) {
      return res.status(401).json({ success: false, error: 'Authentication session required.' });
    }
    await authService.logout(req.sessionId);
    clearSessionCookie(req, res);
    res.json({ success: true, message: 'Logged out successfully' });
  } catch (err: any) {
    res.status(500).json({ success: false, error: getSafeErrorMessage(err, 'Logout failed') });
  }
};
