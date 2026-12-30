import { Request, Response } from 'express';
import { getActiveMailService } from '../services/mailServiceFactory';
import { MailFilter, DateRangePreset } from '../types/mail';
import { AuthenticatedRequest } from '../middleware/authMiddleware';
import { EmailValidationError, validateEmailFields, validateSenderFilter } from '../utils/emailValidation';
import { getSafeErrorMessage } from '../utils/errorResponse';

function extractFilters(req: Request): MailFilter {
  const rawSender = req.query.sender as string | undefined;
  const sender = rawSender !== undefined ? validateSenderFilter(rawSender) : undefined;
  return {
    unreadOnly: req.query.unread === 'true',
    sender,
    keyword: req.query.keyword as string,
    startDate: req.query.startDate as string,
    endDate: req.query.endDate as string,
    dateRange: req.query.dateRange as DateRangePreset
  };
}

export const getInbox = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const filters = extractFilters(req);
    const mailService = getActiveMailService(req.sessionId);
    const emails = await mailService.getInbox(filters);
    res.json({ success: true, count: emails.length, data: emails });
  } catch (err: any) {
    if (err instanceof EmailValidationError) {
      return res.status(400).json({ success: false, error: err.message });
    }
    res.status(500).json({ success: false, error: getSafeErrorMessage(err, 'Failed to fetch inbox') });
  }
};

export const getSent = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const filters = extractFilters(req);
    const mailService = getActiveMailService(req.sessionId);
    const emails = await mailService.getSent(filters);
    res.json({ success: true, count: emails.length, data: emails });
  } catch (err: any) {
    if (err instanceof EmailValidationError) {
      return res.status(400).json({ success: false, error: err.message });
    }
    res.status(500).json({ success: false, error: getSafeErrorMessage(err, 'Failed to fetch sent emails') });
  }
};

export const getEmail = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const mailService = getActiveMailService(req.sessionId);
    const email = await mailService.getEmail(id);
    if (!email) {
      return res.status(404).json({ success: false, error: 'Email not found' });
    }
    await mailService.markAsRead(id);
    res.json({ success: true, data: email });
  } catch (err: any) {
    res.status(500).json({ success: false, error: getSafeErrorMessage(err, 'Failed to fetch email') });
  }
};

export const searchEmails = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const q = (req.query.q as string) || '';
    const filters = extractFilters(req);
    const mailService = getActiveMailService(req.sessionId);
    const emails = await mailService.searchEmails(q, filters);
    res.json({ success: true, count: emails.length, data: emails });
  } catch (err: any) {
    if (err instanceof EmailValidationError) {
      return res.status(400).json({ success: false, error: err.message });
    }
    res.status(500).json({ success: false, error: getSafeErrorMessage(err, 'Failed to search emails') });
  }
};

export const sendEmail = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { to, subject, body, threadId } = req.body;
    if (!body || typeof body !== 'string' || !body.trim()) {
      return res.status(400).json({ success: false, error: 'Recipient, subject, and body are required' });
    }
    if (threadId !== undefined && typeof threadId !== 'string') {
      return res.status(400).json({ success: false, error: 'threadId must be a string' });
    }

    const validated = validateEmailFields(to, subject);
    const mailService = getActiveMailService(req.sessionId);
    const sentEmail = await mailService.sendEmail({
      to: validated.to,
      subject: validated.subject,
      body,
      threadId
    });
    res.status(201).json({ success: true, data: sentEmail });
  } catch (err: any) {
    if (err instanceof EmailValidationError) {
      return res.status(400).json({ success: false, error: err.message });
    }
    res.status(500).json({ success: false, error: getSafeErrorMessage(err, 'Failed to send email') });
  }
};
