import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import request from 'supertest';
import { app } from '../../index';
import { authService } from '../../services/authService';

describe('Phase 8.9.1 OAuth Callback Diagnostics & Pre-Flight Key Check', () => {
  let savedEncKey: string | undefined;
  const origCreateClient = authService.createOAuth2Client.bind(authService);
  const origConsoleError = console.error;

  beforeEach(() => {
    savedEncKey = process.env.TOKEN_ENCRYPTION_KEY;
  });

  afterEach(() => {
    if (savedEncKey !== undefined) process.env.TOKEN_ENCRYPTION_KEY = savedEncKey;
    else delete process.env.TOKEN_ENCRYPTION_KEY;
    (authService as any).createOAuth2Client = origCreateClient;
    console.error = origConsoleError;
  });

  it('fails fast on /api/auth/google/url when TOKEN_ENCRYPTION_KEY is missing', async () => {
    delete process.env.TOKEN_ENCRYPTION_KEY;

    const agent = request.agent(app);
    await agent.get('/api/auth/status');
    const res = await agent.get('/api/auth/google/url');

    assert.equal(res.status, 500);
    assert.equal(res.body.success, false);
    assert.ok(res.body.error.includes('TOKEN_ENCRYPTION_KEY'));
  });

  it('logs safe structured diagnostics without leaking secrets when token exchange fails', async () => {
    process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

    const agent = request.agent(app);
    await agent.get('/api/auth/status');
    const urlRes = await agent.get('/api/auth/google/url');
    const validState = new URL(urlRes.body.url).searchParams.get('state')!;

    const secretCode = '4/0AcvDMr-secret-auth-code-never-log';
    (authService as any).createOAuth2Client = () => ({
      getToken: async () => {
        const err: any = new Error('invalid_grant');
        err.response = {
          status: 400,
          data: {
            error: 'redirect_uri_mismatch',
            error_description: 'Redirect URI does not match registered URI.'
          }
        };
        throw err;
      }
    });

    const loggedLines: string[] = [];
    console.error = (...args: any[]) => {
      loggedLines.push(args.map(String).join(' '));
    };

    const cbRes = await agent.get(
      `/api/auth/google/callback?code=${encodeURIComponent(secretCode)}&state=${encodeURIComponent(validState)}`
    );

    assert.equal(cbRes.status, 302);
    assert.ok(cbRes.headers.location.includes('auth=error'));

    const logStr = loggedLines.join('\n');
    assert.ok(logStr.includes('[OAuth Callback Error]'));
    assert.ok(logStr.includes('"stage":"token_exchange"'));
    assert.ok(logStr.includes('"googleErrorCode":"redirect_uri_mismatch"'));
    assert.ok(logStr.includes('"httpStatus":400'));
    assert.ok(logStr.includes('"stateValidated":true'));
    assert.ok(logStr.includes('"tokenExchangeCompleted":false'));
    assert.ok(!logStr.includes(secretCode), 'Authorization code must never be logged');
    assert.ok(!logStr.includes(validState), 'OAuth state must never be logged');
  });

  it('logs token_persistence stage when TOKEN_ENCRYPTION_KEY disappears before callback', async () => {
    process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');

    const agent = request.agent(app);
    await agent.get('/api/auth/status');
    const urlRes = await agent.get('/api/auth/google/url');
    const validState = new URL(urlRes.body.url).searchParams.get('state')!;

    (authService as any).createOAuth2Client = () => ({
      setCredentials: () => {},
      getToken: async () => ({
        tokens: { access_token: 'secret-access', refresh_token: 'secret-refresh' }
      })
    });

    delete process.env.TOKEN_ENCRYPTION_KEY;

    const loggedLines: string[] = [];
    console.error = (...args: any[]) => {
      loggedLines.push(args.map(String).join(' '));
    };

    const cbRes = await agent.get(
      `/api/auth/google/callback?code=sample-code&state=${encodeURIComponent(validState)}`
    );

    assert.equal(cbRes.status, 302);
    const logStr = loggedLines.join('\n');
    assert.ok(logStr.includes('"stage":"token_persistence"'));
    assert.ok(logStr.includes('"tokenExchangeCompleted":true'));
    assert.ok(logStr.includes('"tokenPersistenceCompleted":false'));
    assert.ok(!logStr.includes('secret-access'));
    assert.ok(!logStr.includes('secret-refresh'));
  });
});
