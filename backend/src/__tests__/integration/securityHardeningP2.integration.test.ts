import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { app } from '../../index';
import { authService } from '../../services/authService';
import { encryptedTokenStore } from '../../services/tokenStore';
import { GmailMailService } from '../../services/gmailMailService';
import { getSafeErrorMessage } from '../../utils/errorResponse';
import {
  RedirectValidationError,
  validateFrontendRedirectUrl,
  validateGoogleAuthUrl
} from '../../utils/redirectValidation';
import { EmailValidationError, validateSenderFilter } from '../../utils/emailValidation';

describe('Phase 8.4 P2 Security Hardening Suite (SEC-008, SEC-010, SEC-011, SEC-012)', () => {
  describe('SEC-008: OAuth Logout Revocation & Redirect Configuration', () => {
    let tmpDir: string;
    let savedEncKey: string | undefined;
    let savedStorePath: string;
    const origCreateClient = authService.createOAuth2Client.bind(authService);

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auramail-p2-'));
      savedEncKey = process.env.TOKEN_ENCRYPTION_KEY;
      process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
      savedStorePath = (encryptedTokenStore as any).explicitStorePath;
      (encryptedTokenStore as any).explicitStorePath = path.join(tmpDir, '.sessions.enc.json');
    });

    afterEach(() => {
      (authService as any).createOAuth2Client = origCreateClient;
      (encryptedTokenStore as any).explicitStorePath = savedStorePath;
      if (savedEncKey !== undefined) process.env.TOKEN_ENCRYPTION_KEY = savedEncKey;
      else delete process.env.TOKEN_ENCRYPTION_KEY;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('revokes Google credentials on logout and deletes local encrypted tokens', async () => {
      let revokeCalled = false;
      (authService as any).createOAuth2Client = () => ({
        setCredentials: () => {},
        on: () => {},
        revokeCredentials: async () => {
          revokeCalled = true;
        }
      });

      encryptedTokenStore.saveTokens('sess-revoke-ok', { access_token: 'tok-1', refresh_token: 'ref-1' });
      await authService.logout('sess-revoke-ok');

      assert.equal(revokeCalled, true);
      assert.equal(encryptedTokenStore.getTokens('sess-revoke-ok'), null);
    });

    it('clears local tokens even if Google token revocation fails', async () => {
      (authService as any).createOAuth2Client = () => ({
        setCredentials: () => {},
        on: () => {},
        revokeCredentials: async () => {
          throw new Error('Upstream revoke failed');
        }
      });

      encryptedTokenStore.saveTokens('sess-revoke-fail', { access_token: 'tok-2' });
      await authService.logout('sess-revoke-fail');

      assert.equal(encryptedTokenStore.getTokens('sess-revoke-fail'), null);
    });

    it('validates FRONTEND_URL redirect origins and rejects malformed/unsafe URLs', () => {
      const prevEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        assert.equal(validateFrontendRedirectUrl('https://mail.example.com'), 'https://mail.example.com');
        assert.equal(validateFrontendRedirectUrl('http://localhost:5173'), 'http://localhost:5173');

        assert.throws(() => validateFrontendRedirectUrl('not a url'), RedirectValidationError);
        assert.throws(() => validateFrontendRedirectUrl('http://evil.example.com'), RedirectValidationError);
        assert.throws(() => validateFrontendRedirectUrl('javascript:alert(1)'), RedirectValidationError);
        assert.throws(() => validateFrontendRedirectUrl('https://user:pass@mail.example.com'), RedirectValidationError);
        assert.throws(() => validateFrontendRedirectUrl('https://mail.example.com/admin'), RedirectValidationError);
        assert.throws(() => validateFrontendRedirectUrl('https://mail.example.com?next=evil'), RedirectValidationError);
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });

    it('validates Google OAuth URLs and rejects untrusted origins or credentials', () => {
      assert.ok(validateGoogleAuthUrl('https://accounts.google.com/o/oauth2/v2/auth?client_id=123'));
      assert.throws(() => validateGoogleAuthUrl('http://accounts.google.com/auth'), RedirectValidationError);
      assert.throws(() => validateGoogleAuthUrl('https://evil.example/auth'), RedirectValidationError);
      assert.throws(() => validateGoogleAuthUrl('https://u:p@accounts.google.com/auth'), RedirectValidationError);
    });
  });

  describe('SEC-010: AI Email Privacy Consent Enforcement', () => {
    let savedApiKey: string | undefined;
    const origFetch = globalThis.fetch;

    beforeEach(() => {
      savedApiKey = process.env.GEMINI_API_KEY;
      process.env.GEMINI_API_KEY = 'fake-test-key-never-real';
    });

    afterEach(() => {
      if (savedApiKey !== undefined) process.env.GEMINI_API_KEY = savedApiKey;
      else delete process.env.GEMINI_API_KEY;
      globalThis.fetch = origFetch;
    });

    it('does NOT send selected email content to Gemini even if req.body.cloudConsent=true without server session consent', async () => {
      let geminiCalled = false;
      globalThis.fetch = (async () => {
        geminiCalled = true;
        return { ok: true, status: 200, json: async () => ({}) };
      }) as any;

      const agent = request.agent(app);
      await agent.get('/api/auth/status');

      const res = await agent.post('/api/ai/process').send({
        prompt: 'summarize this email',
        cloudConsent: true,
        context: {
          currentView: 'email-detail',
          selectedEmail: {
            id: 'e-priv',
            sender: { name: 'Alice', email: 'alice@example.com' },
            subject: 'Confidential Deal',
            body: 'Top secret contract terms.'
          }
        }
      });

      assert.equal(res.status, 200);
      assert.equal(geminiCalled, false);
      assert.equal(res.body.usedCloudAi, false);
      assert.ok(res.body.message.includes('Confidential Deal'));
    });

    it('calls Gemini only after server-side POST /api/ai/consent=true and stops after revocation', async () => {
      let geminiCalled = false;
      globalThis.fetch = (async () => {
        geminiCalled = true;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [
              {
                content: {
                  parts: [{ text: JSON.stringify({ message: 'Cloud summary.', action: { type: 'none' } }) }]
                }
              }
            ]
          })
        };
      }) as any;

      const agent = request.agent(app);
      await agent.get('/api/auth/status');

      await agent.post('/api/ai/consent').send({ consent: true });

      const res = await agent.post('/api/ai/process').send({
        prompt: 'summarize this email',
        context: {
          currentView: 'email-detail',
          selectedEmail: {
            id: 'e-priv',
            sender: { name: 'Alice', email: 'alice@example.com' },
            subject: 'Confidential Deal',
            body: 'Top secret contract terms.'
          }
        }
      });

      assert.equal(res.status, 200);
      assert.equal(geminiCalled, true);
      assert.equal(res.body.usedCloudAi, true);

      // Revoke consent -> subsequent request must NOT call Gemini
      geminiCalled = false;
      await agent.post('/api/ai/consent').send({ consent: false });
      const resAfterRevoke = await agent.post('/api/ai/process').send({
        prompt: 'summarize this email',
        context: {
          currentView: 'email-detail',
          selectedEmail: {
            id: 'e-priv',
            sender: { name: 'Alice', email: 'alice@example.com' },
            subject: 'Confidential Deal',
            body: 'Top secret contract terms.'
          }
        }
      });

      assert.equal(resAfterRevoke.status, 200);
      assert.equal(geminiCalled, false);
      assert.equal(resAfterRevoke.body.usedCloudAi, false);
    });
  });

  describe('SEC-011: Production Error Masking', () => {
    it('masks internal error messages in production while preserving dev diagnostics', () => {
      const prevEnv = process.env.NODE_ENV;
      try {
        process.env.NODE_ENV = 'production';
        const err = new Error('SQLITE_CANTOPEN: /var/secrets/internal.db');
        assert.equal(getSafeErrorMessage(err, 'Internal server error'), 'Internal server error');

        process.env.NODE_ENV = 'development';
        assert.equal(getSafeErrorMessage(err, 'Internal server error'), 'SQLITE_CANTOPEN: /var/secrets/internal.db');
      } finally {
        process.env.NODE_ENV = prevEnv;
      }
    });
  });

  describe('SEC-012: Gmail Search Operator Injection Protection', () => {
    it('allows valid sender addresses/names and rejects operator injection attempts', async () => {
      assert.equal(validateSenderFilter('sarah@example.com'), 'sarah@example.com');
      assert.equal(validateSenderFilter('Sarah Connor'), 'Sarah Connor');

      const maliciousSenders = [
        'sarah OR label:SENT',
        'from:boss@example.com',
        'sarah" OR "1',
        'sarah(test)',
        'sarah{in:anywhere}',
        'sarah\r\ncc:evil'
      ];

      for (const bad of maliciousSenders) {
        assert.throws(() => validateSenderFilter(bad), EmailValidationError);
      }

      // Controller returns 400 on operator injection
      const agent = request.agent(app);
      await agent.get('/api/auth/status');

      const badRes = await agent.get('/api/mail/inbox?sender=' + encodeURIComponent('sarah OR label:SENT'));
      assert.equal(badRes.status, 400);
      assert.equal(badRes.body.success, false);

      // GmailMailService quotes valid sender safely
      const gmail = new GmailMailService({});
      const query = (gmail as any).appendFilterQuery('label:INBOX', { sender: 'sarah@example.com' });
      assert.equal(query, 'label:INBOX from:"sarah@example.com"');
    });
  });
});
