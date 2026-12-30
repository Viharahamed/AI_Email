import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { getActiveMailService } from '../services/mailServiceFactory';
import { authService } from '../services/authService';
import { MockMailService } from '../services/mockMailService';
import { GmailMailService } from '../services/gmailMailService';

describe('MailServiceFactory', () => {
  it('should return MockMailService when user is not authenticated', () => {
    const originalIsAuth = authService.isAuthenticated.bind(authService);
    (authService as any).isAuthenticated = () => false;

    try {
      const active = getActiveMailService('session-mock-1');
      assert.ok(active instanceof MockMailService);
    } finally {
      (authService as any).isAuthenticated = originalIsAuth;
    }
  });

  it('should return GmailMailService when user is authenticated with Google', () => {
    const originalIsAuth = authService.isAuthenticated.bind(authService);
    const originalGetClient = authService.getOAuth2ClientForSession.bind(authService);
    (authService as any).isAuthenticated = (sid?: string) => sid === 'session-gmail-1';
    (authService as any).getOAuth2ClientForSession = () => ({});

    try {
      const active = getActiveMailService('session-gmail-1');
      assert.ok(active instanceof GmailMailService);
      // Verify another session still gets MockMailService (session isolation)
      const other = getActiveMailService('session-other-2');
      assert.ok(other instanceof MockMailService);
    } finally {
      (authService as any).isAuthenticated = originalIsAuth;
      (authService as any).getOAuth2ClientForSession = originalGetClient;
    }
  });
});
