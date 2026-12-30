import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { setupFetchMock } from '../test/mockApi';

describe('Compose Email & Human-in-the-Loop Confirmation (Section D)', () => {
  it('opens and closes ComposeModal via Compose button, Discard Draft, and Escape', async () => {
    const user = userEvent.setup();
    setupFetchMock();
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');

    await user.click(screen.getByRole('button', { name: /compose/i }));
    expect(screen.getByRole('dialog', { name: /compose email message/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /discard draft/i }));
    expect(screen.queryByRole('dialog', { name: /compose email message/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /compose/i }));
    expect(screen.getByRole('dialog', { name: /compose email message/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /compose email message/i })).not.toBeInTheDocument();
  });

  it('validates required fields and requires explicit user confirmation before sending', async () => {
    const user = userEvent.setup();
    const fetchSpy = setupFetchMock();
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');
    await user.click(screen.getByRole('button', { name: /compose/i }));

    // Attempting to submit empty form should NOT open confirmation or call /api/mail/send
    await user.click(screen.getByRole('button', { name: /send email/i }));
    expect(screen.queryByRole('dialog', { name: /confirm email send/i })).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining('/api/mail/send'), expect.anything());

    // Fill recipient, subject, body
    await user.type(screen.getByRole('textbox', { name: /recipient email address/i }), 'partner@example.com');
    await user.type(screen.getByRole('textbox', { name: /email subject/i }), 'Launch Plan');
    await user.type(screen.getByRole('textbox', { name: /email message body/i }), 'Ready for launch!');

    // Click Send Email -> opens confirmation dialog, still has NOT sent
    await user.click(screen.getByRole('button', { name: /send email/i }));
    expect(await screen.findByRole('dialog', { name: /confirm email send/i })).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining('/api/mail/send'), expect.anything());

    // Cancel confirmation -> still has NOT sent
    await user.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(screen.queryByRole('dialog', { name: /confirm email send/i })).not.toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining('/api/mail/send'), expect.anything());

    // Click Send Email again and confirm
    await user.click(screen.getByRole('button', { name: /send email/i }));
    await user.click(await screen.findByRole('button', { name: /confirm & send now/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledWith(
        '/api/mail/send',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            to: 'partner@example.com',
            subject: 'Launch Plan',
            body: 'Ready for launch!'
          })
        })
      );
    });

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /compose email message/i })).not.toBeInTheDocument();
    });
  });

  it('displays error banner when send API fails', async () => {
    const user = userEvent.setup();
    setupFetchMock({
      sendHandler: () => ({
        ok: true,
        status: 500,
        json: { success: false, error: 'SMTP relay unavailable' }
      })
    });
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');
    await user.click(screen.getByRole('button', { name: /compose/i }));

    await user.type(screen.getByRole('textbox', { name: /recipient email address/i }), 'a@b.com');
    await user.type(screen.getByRole('textbox', { name: /email subject/i }), 'Test');
    await user.type(screen.getByRole('textbox', { name: /email message body/i }), 'Body');

    await user.click(screen.getByRole('button', { name: /send email/i }));
    await user.click(await screen.findByRole('button', { name: /confirm & send now/i }));

    expect(await screen.findByText('SMTP relay unavailable')).toBeInTheDocument();
  });
});
