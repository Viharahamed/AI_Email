import { Response } from 'express';
import { aiService } from '../services/aiService';
import { aiConsentStore } from '../services/aiConsentStore';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import { getSafeErrorMessage } from '../utils/errorResponse';

export const processPrompt = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { prompt, context } = req.body;
    if (!prompt || typeof prompt !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'A valid prompt string is required.'
      });
    }

    // Enforce server-side session consent; never trust req.body.cloudConsent
    const serverConsent = aiConsentStore.getConsent(req.sessionId);

    const result = await aiService.processPrompt({
      prompt,
      context,
      cloudConsent: serverConsent
    });
    return res.json(result);
  } catch (error: any) {
    console.error('Error processing AI prompt');
    return res.status(500).json({
      success: false,
      message: getSafeErrorMessage(error, 'Internal server error processing AI prompt')
    });
  }
};

export const setCloudConsent = (req: AuthenticatedRequest, res: Response) => {
  try {
    if (!req.sessionId) {
      return res.status(401).json({
        success: false,
        error: 'Authentication session required.'
      });
    }
    const { consent } = req.body;
    if (typeof consent !== 'boolean') {
      return res.status(400).json({
        success: false,
        error: 'A boolean consent field is required.'
      });
    }
    aiConsentStore.setConsent(req.sessionId, consent);
    return res.json({
      success: true,
      cloudAiConsent: consent
    });
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      error: getSafeErrorMessage(error, 'Failed to update AI consent')
    });
  }
};
