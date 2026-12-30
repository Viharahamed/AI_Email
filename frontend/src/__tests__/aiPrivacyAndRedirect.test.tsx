import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { setupFetchMock, jsonResponse } from '../test/mockApi';

describe('Phase 8.4/8.6 AI Privacy Consent & OAuth Redirect Validation (SEC-010, SEC-011, AUDIT-004)', () => {
  it('enforces explicit server-backed session consent before allowing Cloud AI and supports revoking/declining', async () => {
    const user = userEvent.setup();
    const fetchSpy = setupFetchMock({
      authStatus: {
        authenticated: false,
        provider: 'mock',
        user: null
      }
    });

    let serverConsent = false;
    const origImpl = fetchSpy.getMockImplementation()!;
    fetchSpy.mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/auth/status')) {
        return jsonResponse({
          success: true,
          authenticated: false,
          provider: 'mock',
          user: null,
          cloudAiEnabled: true,
          cloudAiConsent: serverConsent
        });
      }
      if (url.startsWith('/api/ai/consent')) {
        const body = init?.body ? JSON.parse(init.body as string) : {};
        serverConsent = Boolean(body.consent);
        return jsonResponse({ success: true, cloudAiConsent: serverConsent });
      }
      return origImpl(input, init);
    });

    render(<App />);
    await screen.findByText('Project Update & Q3 Milestones');

    await user.click(screen.getByRole('button', { name: /open ai assistant/i }));
    expect(await screen.findByText(/cloud ai privacy notice/i)).toBeInTheDocument();

    // 1. Declining consent -> calls POST /api/ai/consent { consent: false }
    await user.click(screen.getByRole('button', { name: /local mode only/i }));
    expect(screen.getByText(/local mode only \(no cloud ai\)/i)).toBeInTheDocument();

    await waitFor(() => {
      const consentCall = fetchSpy.mock.calls.find(([u]) => u === '/api/ai/consent');
      expect(consentCall).toBeDefined();
      expect(JSON.parse((consentCall![1] as RequestInit).body as string)).toEqual({ consent: false });
    });

    // 2. Granting consent -> calls POST /api/ai/consent { consent: true }
    await user.click(screen.getByRole('button', { name: /enable cloud ai/i }));
    expect(await screen.findByText(/cloud ai consent granted/i)).toBeInTheDocument();

    await waitFor(() => {
      const consentCalls = fetchSpy.mock.calls.filter(([u]) => u === '/api/ai/consent');
      expect(JSON.parse((consentCalls[consentCalls.length - 1][1] as RequestInit).body as string)).toEqual({
        consent: true
      });
    });

    // 3. Revoking consent -> calls POST /api/ai/consent { consent: false } and returns to notice
    await user.click(screen.getByRole('button', { name: /revoke/i }));
    expect(await screen.findByText(/cloud ai privacy notice/i)).toBeInTheDocument();
  });

  it('rejects untrusted OAuth redirect URLs on the frontend without navigating', async () => {
    const user = userEvent.setup();
    setupFetchMock({
      authUrlHandler: () => ({
        ok: true,
        status: 200,
        json: { success: true, url: 'https://evil.example/phishing' }
      })
    });

    render(<App />);
    const connectBtn = await screen.findByRole('button', { name: /connect gmail oauth/i });
    await user.click(connectBtn);

    await user.click(screen.getByRole('button', { name: /compose/i }));
    expect(await screen.findByText(/untrusted oauth redirect url/i)).toBeInTheDocument();
  });
});
