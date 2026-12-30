import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../../index';

describe('Backend Integration: AI Assistant Endpoint (Section D)', () => {
  let savedApiKey: string | undefined;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    savedApiKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;
  });

  afterEach(() => {
    if (savedApiKey !== undefined) {
      process.env.GEMINI_API_KEY = savedApiKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
    globalThis.fetch = origFetch;
  });

  async function createSessionAgent() {
    const agent = request.agent(app);
    await agent.get('/api/auth/status');
    return agent;
  }

  it('POST /api/ai/process rejects missing or invalid prompt with 400', async () => {
    const agent = await createSessionAgent();
    const emptyRes = await agent.post('/api/ai/process').send({});
    assert.equal(emptyRes.status, 400);
    assert.equal(emptyRes.body.success, false);

    const nonStringRes = await agent.post('/api/ai/process').send({ prompt: 12345 });
    assert.equal(nonStringRes.status, 400);
    assert.equal(nonStringRes.body.success, false);
  });

  it('POST /api/ai/process executes deterministic actions and stages drafts without sending', async () => {
    const agent = await createSessionAgent();
    const searchRes = await agent.post('/api/ai/process').send({
      prompt: 'find interview notes',
      context: { currentView: 'inbox' }
    });
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.body.success, true);
    assert.equal(searchRes.body.action.type, 'search_emails');
    assert.equal(searchRes.body.action.query, 'interview notes');

    const draftRes = await agent.post('/api/ai/process').send({
      prompt: 'send an email to dev@example.com about release notes',
      context: { currentView: 'inbox' }
    });
    assert.equal(draftRes.status, 200);
    assert.equal(draftRes.body.action.type, 'draft_email');
    assert.equal(draftRes.body.action.draft.to, 'dev@example.com');
  });

  it('POST /api/ai/process uses mocked Gemini response when GEMINI_API_KEY is set', async () => {
    process.env.GEMINI_API_KEY = 'fake-test-key-never-real';
    globalThis.fetch = (async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    message: 'Opened email from Sarah.',
                    action: { type: 'open_email', targetSender: 'Sarah' }
                  })
                }
              ]
            }
          }
        ]
      })
    })) as any;

    const agent = await createSessionAgent();
    const res = await agent.post('/api/ai/process').send({
      prompt: 'Open the email from Sarah',
      context: { currentView: 'inbox' }
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.action.type, 'open_email');
    assert.equal(res.body.action.targetSender, 'Sarah');
  });

  it('POST /api/ai/process falls back to deterministic rules when Gemini API fails', async () => {
    process.env.GEMINI_API_KEY = 'fake-test-key-never-real';
    globalThis.fetch = (async () => ({
      ok: false,
      status: 503
    })) as any;

    const agent = await createSessionAgent();
    const res = await agent.post('/api/ai/process').send({
      prompt: 'go to sent',
      context: { currentView: 'inbox' }
    });

    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.action.type, 'navigate');
    assert.equal(res.body.action.view, 'sent');
  });
});
