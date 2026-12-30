import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { setupFetchMock } from '../test/mockApi';

describe('Phase 7.4 Defect Fixes Regression Suite', () => {
  describe('Defect 1: Reply Threading (threadId forwarding)', () => {
    it('includes original threadId in send payload for replies while keeping confirmation safeguard', async () => {
      const user = userEvent.setup();
      const fetchSpy = setupFetchMock();
      render(<App />);

      await user.click(await screen.findByText('Project Update & Q3 Milestones'));
      await user.click(await screen.findByTitle('Reply'));

      expect(await screen.findByRole('dialog', { name: /compose email message/i })).toBeInTheDocument();
      await user.click(screen.getByRole('button', { name: /send email/i }));

      // Confirmation safeguard must still appear before sending
      expect(await screen.findByRole('dialog', { name: /confirm email send/i })).toBeInTheDocument();
      expect(fetchSpy).not.toHaveBeenCalledWith('/api/mail/send', expect.anything());

      await user.click(screen.getByRole('button', { name: /confirm & send now/i }));

      await waitFor(() => {
        const sendCall = fetchSpy.mock.calls.find(([url]) => url === '/api/mail/send');
        expect(sendCall).toBeDefined();
        const body = JSON.parse((sendCall![1] as RequestInit).body as string);
        expect(body.to).toBe('sarah@skynet-research.org');
        expect(body.subject).toBe('Re: Project Update & Q3 Milestones');
        expect(body.threadId).toBe('thread-1');
      });
    });

    it('does not include threadId for ordinary new email sends', async () => {
      const user = userEvent.setup();
      const fetchSpy = setupFetchMock();
      render(<App />);

      await screen.findByText('Project Update & Q3 Milestones');
      await user.click(screen.getByRole('button', { name: /compose/i }));

      await user.type(screen.getByRole('textbox', { name: /recipient email address/i }), 'new@example.com');
      await user.type(screen.getByRole('textbox', { name: /email subject/i }), 'Fresh Topic');
      await user.type(screen.getByRole('textbox', { name: /email message body/i }), 'Hello!');

      await user.click(screen.getByRole('button', { name: /send email/i }));
      await user.click(await screen.findByRole('button', { name: /confirm & send now/i }));

      await waitFor(() => {
        const sendCall = fetchSpy.mock.calls.find(([url]) => url === '/api/mail/send');
        expect(sendCall).toBeDefined();
        const body = JSON.parse((sendCall![1] as RequestInit).body as string);
        expect(body.threadId).toBeUndefined();
      });
    });
  });

  describe('Defect 2: clearFilters() stale closure fix', () => {
    it('fetches unfiltered Inbox immediately when clicking Clear All', async () => {
      const user = userEvent.setup();
      setupFetchMock();
      render(<App />);

      await screen.findByText('Weekly Sync & Schedule Confirmation');

      // Apply Unread filter -> David's read email disappears
      await user.click(screen.getByRole('button', { name: /toggle unread emails filter/i }));
      await waitFor(() => {
        expect(screen.queryByText('Weekly Sync & Schedule Confirmation')).not.toBeInTheDocument();
      });

      // Click Clear All -> must immediately re-fetch without unread=true and restore David's email
      await user.click(screen.getByRole('button', { name: /clear all active filters/i }));
      expect(await screen.findByText('Weekly Sync & Schedule Confirmation')).toBeInTheDocument();
    });
  });

  describe('Defect 3: Inbox unreadCount badge accuracy', () => {
    it('preserves Inbox unread badge across Sent navigation, filtering, searching, and updates on read', async () => {
      const user = userEvent.setup();
      setupFetchMock();
      render(<App />);

      // Initial Inbox has 1 unread email
      await screen.findByText('Project Update & Q3 Milestones');
      expect(screen.getByText('1')).toBeInTheDocument();

      // Switch to Sent -> Inbox unread badge must still show 1
      await user.click(screen.getByRole('button', { name: /^sent$/i }));
      await screen.findByText('UI Wireframes Feedback');
      expect(screen.getByText('1')).toBeInTheDocument();

      // Switch back to Inbox and apply sender filter matching only a read email -> badge still 1
      await user.click(screen.getByRole('button', { name: /inbox/i }));
      await screen.findByText('Weekly Sync & Schedule Confirmation');
      await user.click(screen.getByRole('button', { name: /toggle sender filter input/i }));
      await user.type(screen.getByRole('textbox', { name: /filter by sender name or email/i }), 'David');

      await waitFor(() => {
        expect(screen.queryByText('Project Update & Q3 Milestones')).not.toBeInTheDocument();
      });
      expect(screen.getByText('1')).toBeInTheDocument();

      // Clear filters and open the unread email -> badge decrements to 0 (not rendered)
      await user.click(screen.getByRole('button', { name: /clear all active filters/i }));
      await user.click(await screen.findByText('Project Update & Q3 Milestones'));

      await waitFor(() => {
        expect(screen.queryByText('1')).not.toBeInTheDocument();
      });
    });

    it('displays no unread badge when Inbox is empty', async () => {
      setupFetchMock({ inbox: [] });
      render(<App />);

      await screen.findByText('Your inbox is empty.');
      expect(screen.queryByText('1')).not.toBeInTheDocument();
    });
  });
});
