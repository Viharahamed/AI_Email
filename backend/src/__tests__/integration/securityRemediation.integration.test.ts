import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { app } from '../../index';
import { authService } from '../../services/authService';
import { EncryptedTokenStore, TokenEncryptionError } from '../../services/tokenStore';
import { GmailMailService } from '../../services/gmailMailService';

describe('Phase 8.2 Security Remediation Suite (SEC-001 to SEC-004)', () => {
  describe('SEC-001: Unauthenticated Rejection & Per-Session Isolation', () => {
    it('returns 401 for unauthenticated requests to /api/mail/*, /api/ai/*, and /api/auth/logout', async () => {
      const endpoints = [
        request(app).get('/api/mail/inbox'),
        request(app).get('/api/mail/sent'),
        request(app).get('/api/mail/search?q=test'),
        request(app).get('/api/mail/email/email-1'),
        request(app).post('/api/mail/send').send({ to: 'a@b.com', subject: 'Hi', body: 'Hello' }),
        request(app).post('/api/ai/process').send({ prompt: 'summarize' }),
        request(app).post('/api/auth/logout')
      ];

      for (const reqPromise of endpoints) {
        const res = await reqPromise;
        assert.equal(res.status, 401);
        assert.equal(res.body.success, false);
      }
    });

    it('rejects tampered session cookies with 401', async () => {
      const res = await request(app)
        .get('/api/mail/inbox')
        .set('Cookie', 'auramail_sid=fake-session-id.invalidsignature');
      assert.equal(res.status, 401);
    });

    it('isolates Mock Mode sent emails per browser session', async () => {
      const agentA = request.agent(app);
      const agentB = request.agent(app);

      await agentA.get('/api/auth/status');
      await agentB.get('/api/auth/status');

      await agentA.post('/api/mail/send').send({
        to: 'private@example.com',
        subject: 'Session A Private Email',
        body: 'Only A should see this'
      });

      const sentA = await agentA.get('/api/mail/sent');
      const sentB = await agentB.get('/api/mail/sent');

      assert.ok(sentA.body.data.some((e: any) => e.subject === 'Session A Private Email'));
      assert.ok(!sentB.body.data.some((e: any) => e.subject === 'Session A Private Email'));
    });
  });

  describe('SEC-002: Encrypted OAuth Token Store (AES-256-GCM)', () => {
    let tmpDir: string;
    let storeFile: string;
    let savedEncKey: string | undefined;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auramail-sec-'));
      storeFile = path.join(tmpDir, '.sessions.enc.json');
      savedEncKey = process.env.TOKEN_ENCRYPTION_KEY;
      process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    });

    afterEach(() => {
      if (savedEncKey !== undefined) process.env.TOKEN_ENCRYPTION_KEY = savedEncKey;
      else delete process.env.TOKEN_ENCRYPTION_KEY;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('encrypts tokens at rest with no plaintext leakage and decrypts per session', () => {
      const store = new EncryptedTokenStore(storeFile);
      const secretAccess = 'ya29.super-secret-access-token-xyz';
      const secretRefresh = '1//super-secret-refresh-token-abc';

      store.saveTokens('sess-1', { access_token: secretAccess, refresh_token: secretRefresh });

      const rawDisk = fs.readFileSync(storeFile, 'utf8');
      assert.ok(!rawDisk.includes(secretAccess), 'Access token must not appear in plaintext on disk');
      assert.ok(!rawDisk.includes(secretRefresh), 'Refresh token must not appear in plaintext on disk');

      const loaded = store.getTokens('sess-1');
      assert.equal(loaded?.access_token, secretAccess);
      assert.equal(loaded?.refresh_token, secretRefresh);
      assert.equal(store.getTokens('sess-2'), null);

      store.deleteTokens('sess-1');
      assert.equal(store.getTokens('sess-1'), null);
    });

    it('fails safely without plaintext fallback when TOKEN_ENCRYPTION_KEY is missing or invalid', () => {
      const store = new EncryptedTokenStore(storeFile);
      delete process.env.TOKEN_ENCRYPTION_KEY;

      assert.throws(
        () => store.saveTokens('sess-1', { access_token: 'abc' }),
        TokenEncryptionError
      );
      assert.equal(fs.existsSync(storeFile), false);

      process.env.TOKEN_ENCRYPTION_KEY = 'too-short';
      assert.throws(
        () => store.saveTokens('sess-1', { access_token: 'abc' }),
        TokenEncryptionError
      );
    });
  });

  describe('SEC-003: OAuth State CSRF Protection', () => {
    let savedEncKey: string | undefined;

    beforeEach(() => {
      savedEncKey = process.env.TOKEN_ENCRYPTION_KEY;
      process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    });

    afterEach(() => {
      if (savedEncKey !== undefined) process.env.TOKEN_ENCRYPTION_KEY = savedEncKey;
      else delete process.env.TOKEN_ENCRYPTION_KEY;
    });

    it('validates state, rejects missing/incorrect/expired/replayed/cross-session state', async () => {
      const agentA = request.agent(app);
      const agentB = request.agent(app);

      await agentA.get('/api/auth/status');
      await agentB.get('/api/auth/status');

      const urlRes = await agentA.get('/api/auth/google/url');
      assert.equal(urlRes.status, 200);
      const parsedUrl = new URL(urlRes.body.url);
      const validState = parsedUrl.searchParams.get('state');
      assert.ok(validState && validState.length >= 32);

      // Missing state
      const missingRes = await agentA.get('/api/auth/google/callback?code=auth-code');
      assert.equal(missingRes.status, 403);

      // Incorrect state
      const wrongRes = await agentA.get('/api/auth/google/callback?code=auth-code&state=wrong-state');
      assert.equal(wrongRes.status, 403);

      // Cross-session callback attempt using A's state from B's session
      const crossRes = await agentB.get(`/api/auth/google/callback?code=auth-code&state=${validState}`);
      assert.equal(crossRes.status, 403);

      // Because state is single-use, replaying validState after the failed attempt is also rejected
      const replayRes = await agentA.get(`/api/auth/google/callback?code=auth-code&state=${validState}`);
      assert.equal(replayRes.status, 403);

      // Expired state
      const expiredState = 'expired-test-state';
      (authService as any).oauthStates.set(expiredState, {
        sessionId: 'any-session',
        expiresAt: Date.now() - 1000
      });
      const expiredRes = await agentA.get(`/api/auth/google/callback?code=auth-code&state=${expiredState}`);
      assert.equal(expiredRes.status, 403);
    });
  });

  describe('SEC-004: Email Header Injection Protection', () => {
    it('blocks CRLF injection and malformed recipients while allowing valid single and multiple recipients', async () => {
      const agent = request.agent(app);
      await agent.get('/api/auth/status');

      // CRLF in recipient
      const crlfTo = await agent.post('/api/mail/send').send({
        to: 'victim@example.com\r\nBcc: attacker@evil.com',
        subject: 'Normal Subject',
        body: 'Body'
      });
      assert.equal(crlfTo.status, 400);

      // CRLF in subject
      const crlfSubj = await agent.post('/api/mail/send').send({
        to: 'victim@example.com',
        subject: 'Subject\nBcc: attacker@evil.com',
        body: 'Body'
      });
      assert.equal(crlfSubj.status, 400);

      // Malformed recipient
      const malformed = await agent.post('/api/mail/send').send({
        to: 'not-an-email',
        subject: 'Subject',
        body: 'Body'
      });
      assert.equal(malformed.status, 400);

      // Empty recipient
      const emptyTo = await agent.post('/api/mail/send').send({
        to: '   ',
        subject: 'Subject',
        body: 'Body'
      });
      assert.equal(emptyTo.status, 400);

      // Valid multiple recipients
      const multiOk = await agent.post('/api/mail/send').send({
        to: 'one@example.com, two@example.com',
        subject: 'Valid Multi-Recipient',
        body: 'Hello both'
      });
      assert.equal(multiOk.status, 201);
      assert.equal(multiOk.body.data.recipient.email, 'one@example.com, two@example.com');

      // Service-layer enforcement in GmailMailService
      const gmail = new GmailMailService({});
      await assert.rejects(
        () =>
          gmail.sendEmail({
            to: 'victim@example.com\r\nBcc: evil@example.com',
            subject: 'Test',
            body: 'Body'
          }),
        /invalid control characters/i
      );
    });
  });
});
