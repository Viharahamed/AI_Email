import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { setupFetchMock, jsonResponse } from '../test/mockApi';

describe('Authentication & Gmail Connection UI (Section F)', () => {
  it('renders Mock Mode UI and Connect action when unauthenticated', async () => {
    setupFetchMock({
      authStatus: { authenticated: false, provider: 'mock', user: null }
    });
    render(<App />);

    expect(await screen.findByText('Mock Mode')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /connect gmail oauth/i })).toBeInTheDocument();
    expect(screen.getByText('Mike Manson')).toBeInTheDocument();
  });

  it('renders connected Gmail profile and supports disconnecting to Mock Mode', async () => {
    const user = userEvent.setup();
    let isConnected = true;

    const baseSpy = setupFetchMock({
      authStatus: {
        authenticated: true,
        provider: 'gmail',
        user: { name: 'Jane Doe', email: 'jane.doe@gmail.com' }
      }
    });

    const originalImpl = baseSpy.getMockImplementation()!;
    baseSpy.mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/auth/logout')) {
        isConnected = false;
        return jsonResponse({ success: true, message: 'Logged out' });
      }
      if (url.startsWith('/api/auth/status')) {
        return jsonResponse(
          isConnected
            ? { success: true, authenticated: true, provider: 'gmail', user: { name: 'Jane Doe', email: 'jane.doe@gmail.com' } }
            : { success: true, authenticated: false, provider: 'mock', user: null }
        );
      }
      return originalImpl(input, init);
    });

    render(<App />);

    expect(await screen.findByText('Gmail OAuth')).toBeInTheDocument();
    expect(screen.getByText('Jane Doe')).toBeInTheDocument();
    expect(screen.getByText('jane.doe@gmail.com')).toBeInTheDocument();

    const disconnectBtn = screen.getByRole('button', { name: /disconnect gmail account/i });
    await user.click(disconnectBtn);

    await waitFor(() => {
      expect(screen.getByText('Mock Mode')).toBeInTheDocument();
    });
  });

  it('handles auth URL errors gracefully when Connect fails', async () => {
    const user = userEvent.setup();
    setupFetchMock({
      authStatus: { authenticated: false, provider: 'mock', user: null },
      authUrlHandler: () => ({
        ok: true,
        status: 500,
        json: { success: false, error: 'OAuth client ID not configured' }
      })
    });
    render(<App />);

    const connectBtn = await screen.findByRole('button', { name: /connect gmail oauth/i });
    await user.click(connectBtn);

    // Open compose to observe error banner surfaced by AppContext
    await user.click(screen.getByRole('button', { name: /compose/i }));
    expect(await screen.findByText('OAuth client ID not configured')).toBeInTheDocument();
  });
});
