import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { setupFetchMock, jsonResponse, mockInboxEmails } from '../test/mockApi';

describe('Application Rendering, Email List, Navigation & Responsive UI (Sections A, B, G)', () => {
  it('renders application shell, sidebar, header, and inbox emails by default', async () => {
    setupFetchMock();
    render(<App />);

    expect(screen.getByRole('button', { name: /compose/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /search emails/i })).toBeInTheDocument();

    expect(await screen.findByText('Project Update & Q3 Milestones')).toBeInTheDocument();
    expect(screen.getByText('Sarah Connor')).toBeInTheDocument();
    expect(screen.getByText('Weekly Sync & Schedule Confirmation')).toBeInTheDocument();
    // Unread badge shows 1 unread email in mockInboxEmails
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('renders empty inbox state when there are no emails', async () => {
    setupFetchMock({ inbox: [] });
    render(<App />);

    expect(await screen.findByText('No emails found')).toBeInTheDocument();
    expect(screen.getByText('Your inbox is empty.')).toBeInTheDocument();
  });

  it('renders loading state while inbox fetch is pending', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation((input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.startsWith('/api/auth/status')) {
        return Promise.resolve(jsonResponse({ success: true, authenticated: false, provider: 'mock' }));
      }
      return new Promise(() => {}); // keep inbox request pending
    });

    render(<App />);
    expect(await screen.findByText('Loading emails...')).toBeInTheDocument();
  });

  it('opens reading workspace when selecting an email and returns to list on Back', async () => {
    const user = userEvent.setup();
    setupFetchMock();
    render(<App />);

    const emailCard = await screen.findByText('Project Update & Q3 Milestones');
    await user.click(emailCard);

    expect(await screen.findByRole('button', { name: /back/i })).toBeInTheDocument();
    expect(screen.getByText('sarah@skynet-research.org')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /back/i }));

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /back/i })).not.toBeInTheDocument();
    });
    expect(await screen.findByText('Weekly Sync & Schedule Confirmation')).toBeInTheDocument();
  });

  it('navigates between Inbox and Sent views', async () => {
    const user = userEvent.setup();
    setupFetchMock();
    render(<App />);

    expect(await screen.findByText('Project Update & Q3 Milestones')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /^sent$/i }));

    expect(await screen.findByText('UI Wireframes Feedback')).toBeInTheDocument();
    expect(screen.getByText('To: Alex Rivera')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /inbox/i }));
    expect(await screen.findByText('Project Update & Q3 Milestones')).toBeInTheDocument();
  });

  it('updates visible email list on search and shows empty search state when no matches', async () => {
    const user = userEvent.setup();
    setupFetchMock();
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');

    const searchInput = screen.getByRole('textbox', { name: /search emails/i });
    await user.type(searchInput, 'Weekly');

    await waitFor(() => {
      expect(screen.queryByText('Project Update & Q3 Milestones')).not.toBeInTheDocument();
      expect(screen.getByText('Weekly Sync & Schedule Confirmation')).toBeInTheDocument();
    });

    await user.clear(searchInput);
    await user.type(searchInput, 'nonexistent-query-xyz');

    expect(await screen.findByText('No emails found')).toBeInTheDocument();
    expect(screen.getByText(/no emails match your current search criteria/i)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /clear active filters/i }));
    expect(await screen.findByText('Project Update & Q3 Milestones')).toBeInTheDocument();
  });

  it('filters emails using Unread toggle, sender filter, and Clear All', async () => {
    const user = userEvent.setup();
    setupFetchMock();
    render(<App />);

    await screen.findByText('Weekly Sync & Schedule Confirmation');

    await user.click(screen.getByRole('button', { name: /toggle unread emails filter/i }));

    await waitFor(() => {
      expect(screen.getByText('Project Update & Q3 Milestones')).toBeInTheDocument();
      expect(screen.queryByText('Weekly Sync & Schedule Confirmation')).not.toBeInTheDocument();
    });

    expect(screen.getByText('Unread Only')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /remove unread filter/i }));

    expect(await screen.findByText('Weekly Sync & Schedule Confirmation')).toBeInTheDocument();

    // Sender filter
    await user.click(screen.getByRole('button', { name: /toggle sender filter input/i }));
    const senderInput = screen.getByRole('textbox', { name: /filter by sender name or email/i });
    await user.type(senderInput, 'David');

    await waitFor(() => {
      expect(screen.getByText('Weekly Sync & Schedule Confirmation')).toBeInTheDocument();
      expect(screen.queryByText('Project Update & Q3 Milestones')).not.toBeInTheDocument();
    });
  });

  it('supports mobile navigation drawer toggle and closes on Escape', async () => {
    const user = userEvent.setup();
    setupFetchMock({ inbox: mockInboxEmails });
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');

    const menuButton = screen.getByRole('button', { name: /toggle navigation menu/i });
    await user.click(menuButton);

    const closeMobileBtns = screen.getAllByRole('button', { name: /close sidebar navigation/i });
    expect(closeMobileBtns).toHaveLength(2);

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.getAllByRole('button', { name: /close sidebar navigation/i })).toHaveLength(1);
    });
  });
});
