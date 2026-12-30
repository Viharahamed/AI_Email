import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { resolveBindHost, validateProductionConfig } from '../index';
import { EncryptedTokenStore } from '../services/tokenStore';

describe('Phase 8.7 & 8.13 Production & Railway Configuration Validation', () => {
  let savedEnv: NodeJS.ProcessEnv;

  beforeEach(() => {
    savedEnv = { ...process.env };
  });

  afterEach(() => {
    process.env = savedEnv;
  });

  it('allows non-production startup without strict production secrets', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.SESSION_SECRET;
    delete process.env.TOKEN_ENCRYPTION_KEY;
    delete process.env.FRONTEND_URL;
    assert.doesNotThrow(() => validateProductionConfig());
  });

  it('fails safely in production when SESSION_SECRET, TOKEN_ENCRYPTION_KEY, or FRONTEND_URL are missing or invalid', () => {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = 'short';
    process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    process.env.FRONTEND_URL = 'https://mail.example.com';

    assert.throws(() => validateProductionConfig(), /SESSION_SECRET/);

    process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.TOKEN_ENCRYPTION_KEY = 'invalid-key';
    assert.throws(() => validateProductionConfig(), /TOKEN_ENCRYPTION_KEY/);

    process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    delete process.env.FRONTEND_URL;
    assert.throws(() => validateProductionConfig(), /FRONTEND_URL/);

    process.env.FRONTEND_URL = 'http://evil.example.com';
    assert.throws(() => validateProductionConfig(), /untrusted protocol/i);
  });

  it('passes validation when all required production secrets and HTTPS origin are configured', () => {
    process.env.NODE_ENV = 'production';
    process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');
    process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
    process.env.FRONTEND_URL = 'https://mail.example.com';

    assert.doesNotThrow(() => validateProductionConfig());
  });

  it('resolves bind host safely for local (127.0.0.1), explicit HOST, Railway, and Render (0.0.0.0)', () => {
    delete process.env.HOST;
    delete process.env.RAILWAY_ENVIRONMENT;
    delete process.env.RAILWAY_PROJECT_ID;
    delete process.env.RENDER;
    delete process.env.RENDER_SERVICE_ID;
    assert.equal(resolveBindHost(), '127.0.0.1');

    process.env.RAILWAY_ENVIRONMENT = 'production';
    assert.equal(resolveBindHost(), '0.0.0.0');

    delete process.env.RAILWAY_ENVIRONMENT;
    process.env.RENDER = 'true';
    assert.equal(resolveBindHost(), '0.0.0.0');

    process.env.HOST = '127.0.0.1';
    assert.equal(resolveBindHost(), '127.0.0.1');
  });

  it('persists AES-256-GCM encrypted tokens to TOKEN_STORE_PATH when configured', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'auramail-railway-vol-'));
    try {
      const customPath = path.join(tmpDir, 'data', '.sessions.enc.json');
      process.env.TOKEN_ENCRYPTION_KEY = crypto.randomBytes(32).toString('hex');
      process.env.TOKEN_STORE_PATH = customPath;

      const store = new EncryptedTokenStore();
      assert.equal(store.getStorePath(), customPath);

      await store.saveTokensLocked('railway-sess-1', { access_token: 'secret-tok', refresh_token: 'secret-ref' });
      assert.equal(fs.existsSync(customPath), true);
      assert.equal(store.getTokens('railway-sess-1')?.access_token, 'secret-tok');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
