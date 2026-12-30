import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';

const realFetch = globalThis.fetch.bind(globalThis);
const baseUrl = (globalThis as any).process?.env?.VITE_TEST_BACKEND_URL || '';

describe('Frontend + Backend Full-Stack Workflow Integration (Phase 7.3)', () => {
  beforeEach(async () => {
    expect(baseUrl).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);

    // Reset test server auth state to Mock Mode before each workflow
    await realFetch(`${baseUrl}/__test__/auth-mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connected: false })
    });

    // Simulate browser cookie jar for jsdom requests to the real Express test server
    const cookieJar = new Map<string, string>();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/')) {
        const headers = new Headers(init?.headers || {});
        if (cookieJar.size > 0) {
          headers.set(
            'Cookie',
            Array.from(cookieJar.entries())
              .map(([k, v]) => `${k}=${v}`)
              .join('; ')
          );
        }
        const res = await realFetch(`${baseUrl}${url}`, { ...init, headers });
        const setCookies = typeof (res.headers as any).getSetCookie === 'function'
          ? ((res.headers as any).getSetCookie() as string[])
          : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie') as string] : []);
        for (const sc of setCookies) {
          const firstPair = sc.split(';')[0];
          const eq = firstPair.indexOf('=');
          if (eq > 0) {
            const name = firstPair.slice(0, eq).trim();
            const val = firstPair.slice(eq + 1).trim();
            if (!val || sc.toLowerCase().includes('max-age=0')) {
              cookieJar.delete(name);
            } else {
              cookieJar.set(name, val);
            }
          }
        }
        return res;
      }
      return realFetch(input, init);
    });
  });

  it('Workflow 1: Mock Mode Inbox load, email open, reading workspace, and return to list', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByText('Mock Mode')).toBeInTheDocument();
    expect(await screen.findByText('Project Update & Q3 Milestones')).toBeInTheDocument();

    await user.click(screen.getByText('Project Update & Q3 Milestones'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Project Update & Q3 Milestones' })).toBeInTheDocument();
    expect(screen.getByText(/completed 80% of our targets/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /back/i }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /back/i })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Weekly Sync & Schedule Confirmation')).toBeInTheDocument();
  });

  it('Workflow 2: Search and filtering through real backend API', async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');

    const searchInput = screen.getByRole('textbox', { name: /search emails/i });
    await user.type(searchInput, 'Milestones');

    await waitFor(() => {
      expect(screen.getByText('Project Update & Q3 Milestones')).toBeInTheDocument();
      expect(screen.queryByText('Weekly Sync & Schedule Confirmation')).not.toBeInTheDocument();
    });

    await user.clear(searchInput);
    await user.type(searchInput, 'unmatched-search-token');
    expect(await screen.findByText('No emails found')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /clear search/i }));
    expect(await screen.findByText('Weekly Sync & Schedule Confirmation')).toBeInTheDocument();
  });

  it('Workflow 3: Compose and send requires explicit confirmation and persists to Sent', async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');
    await user.click(screen.getByRole('button', { name: /compose/i }));

    await user.type(screen.getByRole('textbox', { name: /recipient email address/i }), 'e2e@example.com');
    await user.type(screen.getByRole('textbox', { name: /email subject/i }), 'E2E Integration Email');
    await user.type(screen.getByRole('textbox', { name: /email message body/i }), 'Sent via real backend API.');

    await user.click(screen.getByRole('button', { name: /send email/i }));
    expect(await screen.findByRole('dialog', { name: /confirm email send/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /confirm & send now/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /compose email message/i })).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /^sent$/i }));
    expect(await screen.findByText('E2E Integration Email')).toBeInTheDocument();
  });

  it('Workflow 4: Reply and Forward stage email context into Compose with confirmation safeguard', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByText('Weekly Sync & Schedule Confirmation'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Weekly Sync & Schedule Confirmation' })).toBeInTheDocument();

    await user.click(screen.getByTitle('Reply'));
    expect(await screen.findByRole('dialog', { name: /compose email message/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /recipient email address/i })).toHaveValue('david.m@acme-corp.com');
    expect(screen.getByRole('textbox', { name: /email subject/i })).toHaveValue('Re: Weekly Sync & Schedule Confirmation');

    await user.click(screen.getByRole('button', { name: /send email/i }));
    expect(await screen.findByRole('dialog', { name: /confirm email send/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
  });

  it('Workflow 5: AI Assistant drafts via real backend AIService without sending automatically', async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');
    await user.click(screen.getByRole('button', { name: /open ai assistant/i }));

    const promptInput = screen.getByRole('textbox', { name: /ask ai assistant prompt/i });
    await user.type(promptInput, 'Draft an email to lead@example.com about sprint review');
    await user.click(screen.getByRole('button', { name: /send ai prompt/i }));

    expect(await screen.findByRole('dialog', { name: /compose email message/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /recipient email address/i })).toHaveValue('lead@example.com');
    expect(screen.getByRole('textbox', { name: /email subject/i })).toHaveValue('Sprint Review');
  });

  it('Workflow 6: Gmail authentication state transitions and disconnect flow', async () => {
    const user = userEvent.setup();

    await realFetch(`${baseUrl}/__test__/auth-mode`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ connected: true })
    });

    render(<App />);

    expect(await screen.findByText('Gmail OAuth')).toBeInTheDocument();
    expect(screen.getByText('Integration Tester')).toBeInTheDocument();
    expect(await screen.findByText('Mocked Gmail Inbox Item')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /disconnect gmail account/i }));

    expect(await screen.findByText('Mock Mode')).toBeInTheDocument();
    expect(await screen.findByText('Project Update & Q3 Milestones')).toBeInTheDocument();
  });
});
