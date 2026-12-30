import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { setupFetchMock } from '../test/mockApi';

describe('AI Assistant Sidebar & Tool Safeguards (Section E)', () => {
  it('opens and closes AssistantSidebar via launcher button, close button, and Escape', async () => {
    const user = userEvent.setup();
    setupFetchMock();
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');

    await user.click(screen.getByRole('button', { name: /open ai assistant/i }));
    expect(screen.getByRole('dialog', { name: /aura ai assistant panel/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /close assistant drawer/i }));
    expect(screen.queryByRole('dialog', { name: /aura ai assistant panel/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /open ai assistant/i }));
    expect(screen.getByRole('dialog', { name: /aura ai assistant panel/i })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: /aura ai assistant panel/i })).not.toBeInTheDocument();
  });

  it('shows loading state, renders AI response, and executes filter actions', async () => {
    const user = userEvent.setup();
    let resolveAi: (val: any) => void;
    const aiPromise = new Promise(resolve => {
      resolveAi = resolve;
    });

    setupFetchMock({
      aiHandler: () => aiPromise as Promise<{ json: any }>
    });
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');
    await user.click(screen.getByRole('button', { name: /open ai assistant/i }));

    const promptInput = screen.getByRole('textbox', { name: /ask ai assistant prompt/i });
    await user.type(promptInput, 'Show unread emails');
    await user.click(screen.getByRole('button', { name: /send ai prompt/i }));

    expect(await screen.findByText(/aura ai is evaluating request/i)).toBeInTheDocument();

    resolveAi!({
      ok: true,
      status: 200,
      json: {
        success: true,
        message: 'Applied unread filter.',
        action: { type: 'apply_filter', filter: { unreadOnly: true } }
      }
    });

    expect(await screen.findByText('Applied unread filter.')).toBeInTheDocument();
    expect(screen.getByText(/applied filters \(unreadOnly\)/i)).toBeInTheDocument();
  });

  it('displays error message when AI API fails', async () => {
    const user = userEvent.setup();
    setupFetchMock({
      aiHandler: () => ({
        ok: false,
        status: 503,
        json: { success: false, message: 'AI service unavailable' }
      })
    });
    render(<App />);

    await screen.findByText('Project Update & Q3 Milestones');
    await user.click(screen.getByRole('button', { name: /open ai assistant/i }));

    const promptInput = screen.getByRole('textbox', { name: /ask ai assistant prompt/i });
    await user.type(promptInput, 'Summarize this email');
    await user.click(screen.getByRole('button', { name: /send ai prompt/i }));

    expect(await screen.findByText(/error processing request:/i)).toBeInTheDocument();
  });

  it('stages AI draft_email and reply_email in ComposeModal without bypassing send confirmation', async () => {
    const user = userEvent.setup();
    const fetchSpy = setupFetchMock({
      aiHandler: (body) => {
        if (body.prompt.includes('Draft')) {
          return {
            json: {
              success: true,
              message: 'Prepared draft for review.',
              action: {
                type: 'draft_email',
                draft: {
                  to: 'lead@example.com',
                  subject: 'Status Report',
                  body: 'Here is the weekly status.'
                }
              }
            }
          };
        }
        return {
          json: {
            success: true,
            message: 'Prepared reply for review.',
            action: {
              type: 'reply_email',
              draft: {
                to: 'sarah@skynet-research.org',
                subject: 'Re: Project Update & Q3 Milestones',
                body: 'Thanks Sarah, looks great!',
                replyToEmailId: 'email-1'
              }
            }
          }
        };
      }
    });

    render(<App />);
    await screen.findByText('Project Update & Q3 Milestones');

    await user.click(screen.getByRole('button', { name: /open ai assistant/i }));
    const promptInput = screen.getByRole('textbox', { name: /ask ai assistant prompt/i });

    // Trigger draft_email
    await user.type(promptInput, 'Draft status report');
    await user.click(screen.getByRole('button', { name: /send ai prompt/i }));

    expect(await screen.findByRole('dialog', { name: /compose email message/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /recipient email address/i })).toHaveValue('lead@example.com');
    expect(screen.getByRole('textbox', { name: /email subject/i })).toHaveValue('Status Report');
    expect(screen.getByRole('textbox', { name: /email message body/i })).toHaveValue('Here is the weekly status.');

    // Verify AI did NOT send the email automatically
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining('/api/mail/send'), expect.anything());

    // Close compose and test reply_email
    await user.click(screen.getByRole('button', { name: /close compose modal/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /compose email message/i })).not.toBeInTheDocument();
    });

    await user.type(promptInput, 'Reply to Sarah');
    await user.click(screen.getByRole('button', { name: /send ai prompt/i }));

    expect(await screen.findByRole('dialog', { name: /compose email message/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /recipient email address/i })).toHaveValue('sarah@skynet-research.org');
    expect(screen.getByRole('textbox', { name: /email subject/i })).toHaveValue('Re: Project Update & Q3 Milestones');
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringContaining('/api/mail/send'), expect.anything());
  });
});
