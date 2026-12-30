import { vi } from 'vitest';
import { Email } from '../types/mail';

export const mockInboxEmails: Email[] = [
  {
    id: 'email-1',
    threadId: 'thread-1',
    sender: { name: 'Sarah Connor', email: 'sarah@skynet-research.org' },
    recipient: { name: 'Me', email: 'user@example.com' },
    subject: 'Project Update & Q3 Milestones',
    snippet: 'Hi team, here is the quick summary of our Q3 progress...',
    body: 'Hi team,\n\nHere is the quick summary of our Q3 progress and upcoming sprint goals.',
    date: new Date().toISOString(),
    isRead: false,
    folder: 'inbox',
    labels: ['work', 'important']
  },
  {
    id: 'email-2',
    threadId: 'thread-2',
    sender: { name: 'David Miller', email: 'david.m@acme-corp.com' },
    recipient: { name: 'Me', email: 'user@example.com' },
    subject: 'Weekly Sync & Schedule Confirmation',
    snippet: 'Hey, let us confirm the agenda for tomorrow call...',
    body: 'Hey,\n\nLet us confirm the agenda for tomorrow call.',
    date: new Date(Date.now() - 1000 * 60 * 60 * 2).toISOString(),
    isRead: true,
    folder: 'inbox',
    labels: ['meeting']
  }
];

export const mockSentEmails: Email[] = [
  {
    id: 'email-4',
    threadId: 'thread-4',
    sender: { name: 'Me', email: 'user@example.com' },
    recipient: { name: 'Alex Rivera', email: 'alex@design-studio.io' },
    subject: 'UI Wireframes Feedback',
    snippet: 'Thanks Alex! The wireframes look great.',
    body: 'Thanks Alex!\n\nThe wireframes look great.',
    date: new Date(Date.now() - 1000 * 60 * 60 * 24).toISOString(),
    isRead: true,
    folder: 'sent',
    labels: ['design']
  }
];

export interface MockFetchOptions {
  authStatus?: {
    authenticated: boolean;
    provider: 'gmail' | 'mock';
    user?: { name?: string; email?: string; picture?: string } | null;
  };
  inbox?: Email[];
  sent?: Email[];
  emailById?: Record<string, Email>;
  searchResult?: Email[];
  aiHandler?: (body: any) => Promise<{ ok?: boolean; status?: number; json: any }> | { ok?: boolean; status?: number; json: any };
  sendHandler?: (body: any) => Promise<{ ok?: boolean; status?: number; json: any }> | { ok?: boolean; status?: number; json: any };
  authUrlHandler?: () => { ok?: boolean; status?: number; json: any };
}

export function jsonResponse(data: any, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data)
  } as unknown as Response;
}

export function setupFetchMock(options: MockFetchOptions = {}) {
  const authStatus = options.authStatus ?? {
    authenticated: false,
    provider: 'mock',
    user: null
  };
  const inbox = options.inbox ?? mockInboxEmails;
  const sent = options.sent ?? mockSentEmails;

  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString();

    if (url.startsWith('/api/auth/status')) {
      return jsonResponse({ success: true, ...authStatus });
    }

    if (url.startsWith('/api/auth/google/url')) {
      if (options.authUrlHandler) {
        const res = options.authUrlHandler();
        return jsonResponse(res.json, res.ok ?? true, res.status ?? 200);
      }
      return jsonResponse({ success: true, url: 'https://accounts.google.com/o/oauth2/v2/auth?mock=1' });
    }

    if (url.startsWith('/api/auth/logout')) {
      return jsonResponse({ success: true, message: 'Logged out successfully' });
    }

    if (url.startsWith('/api/mail/inbox')) {
      const parsed = new URL(url, 'http://localhost');
      let result = [...inbox];
      if (parsed.searchParams.get('unread') === 'true') {
        result = result.filter(e => !e.isRead);
      }
      const sender = parsed.searchParams.get('sender');
      if (sender) {
        const s = sender.toLowerCase();
        result = result.filter(
          e => e.sender.name.toLowerCase().includes(s) || e.sender.email.toLowerCase().includes(s)
        );
      }
      return jsonResponse({ success: true, count: result.length, data: result });
    }

    if (url.startsWith('/api/mail/sent')) {
      return jsonResponse({ success: true, count: sent.length, data: sent });
    }

    if (url.startsWith('/api/mail/search')) {
      if (options.searchResult !== undefined) {
        return jsonResponse({ success: true, count: options.searchResult.length, data: options.searchResult });
      }
      const parsed = new URL(url, 'http://localhost');
      const q = (parsed.searchParams.get('q') || '').toLowerCase();
      const result = [...inbox, ...sent].filter(
        e =>
          e.subject.toLowerCase().includes(q) ||
          e.snippet.toLowerCase().includes(q) ||
          e.sender.name.toLowerCase().includes(q)
      );
      return jsonResponse({ success: true, count: result.length, data: result });
    }

    if (url.startsWith('/api/mail/email/')) {
      const id = url.split('/api/mail/email/')[1].split('?')[0];
      const found = options.emailById?.[id] ?? [...inbox, ...sent].find(e => e.id === id);
      if (!found) {
        return jsonResponse({ success: false, error: 'Email not found' }, false, 404);
      }
      return jsonResponse({ success: true, data: found });
    }

    if (url.startsWith('/api/mail/send')) {
      const body = init?.body ? JSON.parse(init.body as string) : {};
      if (options.sendHandler) {
        const res = await options.sendHandler(body);
        return jsonResponse(res.json, res.ok ?? true, res.status ?? 201);
      }
      return jsonResponse(
        {
          success: true,
          data: {
            id: `sent-${Date.now()}`,
            sender: { name: 'Me', email: 'user@example.com' },
            recipient: { name: body.to?.split('@')[0] || 'Recipient', email: body.to },
            subject: body.subject,
            snippet: body.body?.slice(0, 50) || '',
            body: body.body,
            date: new Date().toISOString(),
            isRead: true,
            folder: 'sent'
          }
        },
        true,
        201
      );
    }

    if (url.startsWith('/api/ai/process')) {
      const body = init?.body ? JSON.parse(init.body as string) : {};
      if (options.aiHandler) {
        const res = await options.aiHandler(body);
        return jsonResponse(res.json, res.ok ?? true, res.status ?? 200);
      }
      return jsonResponse({
        success: true,
        message: 'Processed mock AI command.',
        action: { type: 'none' }
      });
    }

    return jsonResponse({ success: false, error: `Unhandled mock URL: ${url}` }, false, 404);
  });
}
