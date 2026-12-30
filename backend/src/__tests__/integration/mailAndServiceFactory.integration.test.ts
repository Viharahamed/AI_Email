import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../../index';
import { authService } from '../../services/authService';
import { GmailMailService } from '../../services/gmailMailService';

describe('Backend Integration: Mailbox, Compose/Send & Service Factory (Sections B, C, E)', () => {
  const origIsAuth = authService.isAuthenticated.bind(authService);
  const origGetClient = authService.getOAuth2ClientForSession.bind(authService);
  const origGmailGetInbox = GmailMailService.prototype.getInbox;
  const origGmailSendEmail = GmailMailService.prototype.sendEmail;

  beforeEach(() => {
    (authService as any).isAuthenticated = () => false;
    (authService as any).getOAuth2ClientForSession = () => authService.createOAuth2Client();
  });

  afterEach(() => {
    (authService as any).isAuthenticated = origIsAuth;
    (authService as any).getOAuth2ClientForSession = origGetClient;
    GmailMailService.prototype.getInbox = origGmailGetInbox;
    GmailMailService.prototype.sendEmail = origGmailSendEmail;
  });

  async function createSessionAgent() {
    const agent = request.agent(app);
    await agent.get('/api/auth/status');
    return agent;
  }

  it('GET /api/mail/inbox returns mock inbox emails and supports filters', async () => {
    const agent = await createSessionAgent();
    const allRes = await agent.get('/api/mail/inbox');
    assert.equal(allRes.status, 200);
    assert.equal(allRes.body.success, true);
    assert.ok(Array.isArray(allRes.body.data));
    assert.ok(allRes.body.count >= 3);

    const unreadRes = await agent.get('/api/mail/inbox?unread=true');
    assert.equal(unreadRes.status, 200);
    assert.ok(unreadRes.body.data.every((e: any) => e.isRead === false));

    const senderRes = await agent.get('/api/mail/inbox?sender=sarah');
    assert.equal(senderRes.status, 200);
    assert.equal(senderRes.body.count, 1);
    assert.equal(senderRes.body.data[0].sender.name, 'Sarah Connor');

    const emptyRes = await agent.get('/api/mail/inbox?sender=nonexistent-person');
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.body.count, 0);
    assert.deepEqual(emptyRes.body.data, []);
  });

  it('GET /api/mail/sent returns sent emails', async () => {
    const agent = await createSessionAgent();
    const res = await agent.get('/api/mail/sent');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.ok(res.body.count >= 1);
    assert.ok(res.body.data.every((e: any) => e.folder === 'sent'));
  });

  it('GET /api/mail/email/:id returns email details and 404 for unknown ID', async () => {
    const agent = await createSessionAgent();
    const okRes = await agent.get('/api/mail/email/email-2');
    assert.equal(okRes.status, 200);
    assert.equal(okRes.body.success, true);
    assert.equal(okRes.body.data.id, 'email-2');

    const notFoundRes = await agent.get('/api/mail/email/does-not-exist');
    assert.equal(notFoundRes.status, 404);
    assert.equal(notFoundRes.body.success, false);
  });

  it('GET /api/mail/search returns matching emails and empty list for unmatched query', async () => {
    const agent = await createSessionAgent();
    const matchRes = await agent.get('/api/mail/search?q=Milestones');
    assert.equal(matchRes.status, 200);
    assert.equal(matchRes.body.count, 1);
    assert.equal(matchRes.body.data[0].id, 'email-1');

    const emptyRes = await agent.get('/api/mail/search?q=zzzzznomatch');
    assert.equal(emptyRes.status, 200);
    assert.equal(emptyRes.body.count, 0);
  });

  it('POST /api/mail/send validates required fields and sends via MockMailService when valid', async () => {
    const agent = await createSessionAgent();
    const badRes = await agent.post('/api/mail/send').send({ to: 'a@b.com', subject: '' });
    assert.equal(badRes.status, 400);
    assert.equal(badRes.body.success, false);

    const badThreadRes = await agent.post('/api/mail/send').send({
      to: 'a@b.com',
      subject: 'Test',
      body: 'Body',
      threadId: 12345
    });
    assert.equal(badThreadRes.status, 400);
    assert.equal(badThreadRes.body.success, false);

    const okRes = await agent.post('/api/mail/send').send({
      to: 'qa@example.com',
      subject: 'Integration Test Subject',
      body: 'Integration test body content.'
    });
    assert.equal(okRes.status, 201);
    assert.equal(okRes.body.success, true);
    assert.equal(okRes.body.data.recipient.email, 'qa@example.com');
    assert.equal(okRes.body.data.folder, 'sent');
    assert.equal(okRes.body.data.threadId, undefined);

    const threadedRes = await agent.post('/api/mail/send').send({
      to: 'sarah@example.com',
      subject: 'Re: Thread Test',
      body: 'Threaded reply body.',
      threadId: 'thread-abc-123'
    });
    assert.equal(threadedRes.status, 201);
    assert.equal(threadedRes.body.success, true);
    assert.equal(threadedRes.body.data.threadId, 'thread-abc-123');
  });

  it('POST /api/mail/send forwards threadId to GmailMailService when authenticated', async () => {
    (authService as any).isAuthenticated = () => true;
    let capturedPayload: any = null;
    GmailMailService.prototype.sendEmail = async (payload) => {
      capturedPayload = payload;
      return {
        id: 'gmail-sent-1',
        threadId: payload.threadId,
        sender: { name: 'Me', email: 'me' },
        recipient: { name: 'Sarah', email: payload.to },
        subject: payload.subject,
        snippet: payload.body,
        body: payload.body,
        date: new Date().toISOString(),
        isRead: true,
        folder: 'sent'
      };
    };

    const agent = await createSessionAgent();
    const res = await agent.post('/api/mail/send').send({
      to: 'sarah@example.com',
      subject: 'Re: Project Update',
      body: 'Replying in thread',
      threadId: 'gmail-thread-999'
    });

    assert.equal(res.status, 201);
    assert.equal(capturedPayload.threadId, 'gmail-thread-999');
    assert.equal(res.body.data.threadId, 'gmail-thread-999');
  });

  it('Service Factory routes to GmailMailService when authenticated and handles errors safely', async () => {
    (authService as any).isAuthenticated = () => true;
    let gmailCalled = false;
    GmailMailService.prototype.getInbox = async () => {
      gmailCalled = true;
      return [
        {
          id: 'gmail-mock-1',
          sender: { name: 'Gmail Sender', email: 'gmail@example.com' },
          recipient: { name: 'Me', email: 'me@gmail.com' },
          subject: 'Mocked Gmail Message',
          snippet: 'Hello from mocked Gmail service',
          body: 'Hello from mocked Gmail service',
          date: new Date().toISOString(),
          isRead: false,
          folder: 'inbox'
        }
      ];
    };

    const agent = await createSessionAgent();
    const res = await agent.get('/api/mail/inbox');
    assert.equal(res.status, 200);
    assert.equal(gmailCalled, true);
    assert.equal(res.body.data[0].id, 'gmail-mock-1');

    GmailMailService.prototype.getInbox = async () => {
      throw new Error('Mocked Gmail API error');
    };
    const errRes = await agent.get('/api/mail/inbox');
    assert.equal(errRes.status, 500);
    assert.equal(errRes.body.success, false);
    assert.equal(errRes.body.error, 'Mocked Gmail API error');
  });
});
