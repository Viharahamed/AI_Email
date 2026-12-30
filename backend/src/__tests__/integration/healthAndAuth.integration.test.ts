import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../../index';
import { authService } from '../../services/authService';

describe('Backend Integration: Health, Auth & CORS (Section A)', () => {
  const origIsAuth = authService.isAuthenticated.bind(authService);
  const origGetProfile = authService.getUserProfile.bind(authService);
  const origGenUrl = authService.generateAuthUrl.bind(authService);
  const origLogout = authService.logout.bind(authService);

  beforeEach(() => {
    (authService as any).isAuthenticated = () => false;
    (authService as any).getUserProfile = async () => null;
    (authService as any).generateAuthUrl = () => 'https://accounts.google.com/o/oauth2/v2/auth?mock=true&state=abc';
    (authService as any).logout = async () => {};
  });

  afterEach(() => {
    (authService as any).isAuthenticated = origIsAuth;
    (authService as any).getUserProfile = origGetProfile;
    (authService as any).generateAuthUrl = origGenUrl;
    (authService as any).logout = origLogout;
  });

  it('GET /api/health returns 200 ok with timestamp', async () => {
    const res = await request(app).get('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.ok(typeof res.body.timestamp === 'string');
  });

  it('GET /api/auth/status issues HttpOnly session cookie and returns Mock Mode when unauthenticated', async () => {
    const res = await request(app).get('/api/auth/status');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.authenticated, false);
    assert.equal(res.body.provider, 'mock');
    assert.equal(res.body.user, null);
    const setCookie = res.headers['set-cookie'];
    assert.ok(Array.isArray(setCookie) && setCookie[0].includes('auramail_sid='));
    assert.ok(setCookie[0].includes('HttpOnly'));
  });

  it('GET /api/auth/status returns Gmail Mode with profile when authenticated', async () => {
    (authService as any).isAuthenticated = () => true;
    (authService as any).getUserProfile = async () => ({
      name: 'Test User',
      email: 'test.user@gmail.com',
      picture: 'https://example.com/avatar.png'
    });

    const res = await request(app).get('/api/auth/status');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.authenticated, true);
    assert.equal(res.body.provider, 'gmail');
    assert.equal(res.body.user.email, 'test.user@gmail.com');
  });

  it('GET /api/auth/google/url returns valid OAuth URL structure', async () => {
    const res = await request(app).get('/api/auth/google/url');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.body.url.startsWith('https://accounts.google.com/'));
  });

  it('GET /api/auth/google/url returns 500 when URL generation fails', async () => {
    (authService as any).generateAuthUrl = () => {
      throw new Error('OAuth config error');
    };

    const res = await request(app).get('/api/auth/google/url');
    assert.equal(res.status, 500);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error, 'OAuth config error');
  });

  it('GET /api/auth/google/callback returns 400 when code is missing', async () => {
    const res = await request(app).get('/api/auth/google/callback');
    assert.equal(res.status, 400);
  });

  it('POST /api/auth/logout succeeds with valid session without touching real token files', async () => {
    let logoutCalled = false;
    (authService as any).logout = async () => {
      logoutCalled = true;
    };

    const agent = request.agent(app);
    await agent.get('/api/auth/status');
    const res = await agent.post('/api/auth/logout');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(logoutCalled, true);
  });

  it('rejects unauthorized CORS origins with 403', async () => {
    const res = await request(app)
      .get('/api/health')
      .set('Origin', 'https://malicious-site.example');
    assert.equal(res.status, 403);
    assert.equal(res.body.success, false);
    assert.ok(res.body.error.includes('Not allowed by CORS'));
  });
});
