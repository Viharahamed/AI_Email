import { IMailService } from './mailService.interface';
import { GmailMailService } from './gmailMailService';
import { MockMailService } from './mockMailService';
import { authService } from './authService';

const defaultMockService = new MockMailService();
const sessionMockServices = new Map<string, MockMailService>();

export function getActiveMailService(sessionId?: string): IMailService {
  if (sessionId && authService.isAuthenticated(sessionId)) {
    const client = authService.getOAuth2ClientForSession(sessionId);
    return new GmailMailService(client);
  }
  if (sessionId) {
    let mock = sessionMockServices.get(sessionId);
    if (!mock) {
      mock = new MockMailService();
      sessionMockServices.set(sessionId, mock);
    }
    return mock;
  }
  return defaultMockService;
}
