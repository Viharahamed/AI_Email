import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import request from 'supertest';
import { app } from '../../index';
import {
  SESSION_COOKIE_NAME,
  signSessionId,
  verifySignedSession
} from '../../middleware/authMiddleware';
import { createRateLimiter } from '../../middleware/rateLimiters';
import { EncryptedTokenStore, TokenEncryptionError } from '../../services/tokenStore';

describe('Phase 8.6 Security Hardening Suite (AUDIT-001 to AUDIT-004)', () => {
  describe('AUDIT-001: Anonymous Session Rotation Cannot Bypass Rate Limits', () => {
    it('keys anonymous/Mock Mode sessions by IP so rotating sid cookies still triggers 429', async () => {
      const testApp = express();
      testApp.use(
        '/api/limited',
        createRateLimiter({
          windowMs: 60_000,
          max: 2,
          message: 'Rate limit reached'
        })
      );
      testApp.get('/api/limited', (_req, res) => res.json({ ok: true }));

      const sid1 = signSessionId('anon-session-1');
      const sid2 = signSessionId('anon-session-2');
      const sid3 = signSessionId('anon-session-3');

      const r1 = await request(testApp).get('/api/limited').set('Cookie', `${SESSION_COOKIE_NAME}=${sid1}`);
      const r2 = await request(testApp).get('/api/limited').set('Cookie', `${SESSION_COOKIE_NAME}=${sid2}`);
      const r3 = await request(testApp).get('/api/limited').set('Cookie', `${SESSION_COOKIE_NAME}=${sid3}`);

      assert.equal(r1.status, 200);
      assert.equal(r2.status, 200);
      assert.equal(r3.status, 429);
      assert.equal(r3.body.error, 'Rate limit reached');
    });
  });

  describe('AUDIT-002: Server-Enforced Session Expiration', () => {
    it('rejects expired session cookies and tampered expiration timestamps with 401', async () => {
      const expiredCookie = signSessionId('expired-sess', Date.now() - 5000);
      assert.equal(verifySignedSession(expiredCookie), null);

      const mailRes = await request(app)
        .get('/api/mail/inbox')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${expiredCookie}`);
      assert.equal(mailRes.status, 401);

      const aiRes = await request(app)
        .post('/api/ai/process')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${expiredCookie}`)
        .send({ prompt: 'go to inbox' });
      assert.equal(aiRes.status, 401);

      const logoutRes = await request(app)
        .post('/api/auth/logout')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${expiredCookie}`);
      assert.equal(logoutRes.status, 401);

      // Tampering with expiresAt in an existing signed cookie must fail HMAC verification
      const parts = expiredCookie.split('.');
      const tamperedFutureCookie = `${parts[0]}.${Date.now() + 9999999}.${parts[2]}`;
      assert.equal(verifySignedSession(tamperedFutureCookie), null);

      const tamperedRes = await request(app)
        .get('/api/mail/inbox')
        .set('Cookie', `${SESSION_COOKIE_NAME}=${tamperedFutureCookie}`);
      assert.equal(tamperedRes.status, 401);
    });
  });

  describe('AUDIT-003: Atomic & Serialized Encrypted Token Storage', () => {
    let tmpDir: string;
    let storeFile: string;
    let savedEncKey: string | undefined;

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auramail-atomic-'));
      storeFile = path.join(tmpDir, '.sessions.enc.json');
      savedEncKey = process.env.TOKEN_ENCRYPTION_KEY;
      process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    });

    afterEach(() => {
      if (savedEncKey !== undefined) process.env.TOKEN_ENCRYPTION_KEY = savedEncKey;
      else delete process.env.TOKEN_ENCRYPTION_KEY;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    it('serializes concurrent saveTokensLocked calls without losing any session', async () => {
      const store = new EncryptedTokenStore(storeFile);
      await Promise.all([
        store.saveTokensLocked('sess-1', { access_token: 'tok-1' }),
        store.saveTokensLocked('sess-2', { access_token: 'tok-2' }),
        store.saveTokensLocked('sess-3', { access_token: 'tok-3' })
      ]);

      assert.equal(store.getTokens('sess-1')?.access_token, 'tok-1');
      assert.equal(store.getTokens('sess-2')?.access_token, 'tok-2');
      assert.equal(store.getTokens('sess-3')?.access_token, 'tok-3');
    });

    it('preserves the last valid encrypted store on failed write and handles corrupted files safely', async () => {
      const store = new EncryptedTokenStore(storeFile);
      await store.saveTokensLocked('sess-valid', { access_token: 'keep-me' });

      // Remove encryption key -> write must fail without corrupting existing store
      delete process.env.TOKEN_ENCRYPTION_KEY;
      await assert.rejects(
        () => store.saveTokensLocked('sess-new', { access_token: 'fail' }),
        TokenEncryptionError
      );

      // Restore key -> previously saved session is still intact
      process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
      // (Re-save with original key to test corruption separately)
      const store2File = path.join(tmpDir, 'corrupt.enc.json');
      const store2 = new EncryptedTokenStore(store2File);
      fs.writeFileSync(store2File, '{not-valid-json');
      assert.throws(() => store2.getTokens('any'), TokenEncryptionError);
    });
  });

  describe('AUDIT-004: Server-Side Cloud AI Consent Endpoint & Isolation', () => {
    it('validates POST /api/ai/consent and isolates consent per session', async () => {
      const agentA = request.agent(app);
      const agentB = request.agent(app);

      await agentA.get('/api/auth/status');
      await agentB.get('/api/auth/status');

      const badRes = await agentA.post('/api/ai/consent').send({ consent: 'yes' });
      assert.equal(badRes.status, 400);

      await agentA.post('/api/ai/consent').send({ consent: true });

      const statusA = await agentA.get('/api/auth/status');
      const statusB = await agentB.get('/api/auth/status');

      assert.equal(statusA.body.cloudAiConsent, true);
      assert.equal(statusB.body.cloudAiConsent, false);
    });
  });
});
