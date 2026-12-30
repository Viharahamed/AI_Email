import { describe, it, expect } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { setupFetchMock } from '../test/mockApi';
import { Email } from '../types/mail';

describe('Email Reading Workspace & HTML Sandboxing (Section C)', () => {
  it('displays subject, sender, recipient, labels, and plain-text body, and wires Reply/Forward actions', async () => {
    const user = userEvent.setup();
    setupFetchMock();
    render(<App />);

    await user.click(await screen.findByText('Project Update & Q3 Milestones'));

    expect(await screen.findByRole('heading', { level: 1, name: 'Project Update & Q3 Milestones' })).toBeInTheDocument();
    expect(screen.getByText('sarah@skynet-research.org')).toBeInTheDocument();
    expect(screen.getByText(/user@example\.com/)).toBeInTheDocument();
    expect(screen.getByText('work')).toBeInTheDocument();
    expect(screen.getByText(/upcoming sprint goals/i)).toBeInTheDocument();

    // Reply action opens ComposeModal pre-filled
    await user.click(screen.getByTitle('Reply'));
    expect(await screen.findByRole('dialog', { name: /compose email message/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /recipient email address/i })).toHaveValue('sarah@skynet-research.org');
    expect(screen.getByRole('textbox', { name: /email subject/i })).toHaveValue('Re: Project Update & Q3 Milestones');

    // Close compose modal and test Forward
    await user.click(screen.getByRole('button', { name: /close compose modal/i }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /compose email message/i })).not.toBeInTheDocument();
    });

    await user.click(screen.getByTitle('Forward'));
    expect(await screen.findByRole('dialog', { name: /compose email message/i })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /recipient email address/i })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: /email subject/i })).toHaveValue('Fwd: Project Update & Q3 Milestones');
  });

  it('renders HTML emails inside a sandboxed iframe and strips unsafe scripts, handlers, and javascript: URLs', async () => {
    const user = userEvent.setup();
    const htmlEmail: Email = {
      id: 'email-html-1',
      sender: { name: 'Security Test', email: 'sec@example.com' },
      recipient: { name: 'Me', email: 'user@example.com' },
      subject: 'HTML Security Check',
      snippet: 'HTML content...',
      body: 'Safe fallback text',
      htmlBody: `
        <div>
          <p onclick="alert('xss')">Hello World</p>
          <script>window.__xssExecuted = true;</script>
          <object data="evil.swf"></object>
          <embed src="evil.swf"></embed>
          <a href="javascript:alert(1)">Click me</a>
        </div>
      `,
      date: new Date().toISOString(),
      isRead: false,
      folder: 'inbox'
    };

    setupFetchMock({ inbox: [htmlEmail] });
    render(<App />);

    await user.click(await screen.findByText('HTML Security Check'));

    const iframe = await screen.findByTitle('Email Content');
    expect(iframe).toBeInTheDocument();
    expect(iframe).toHaveAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');

    const srcDoc = iframe.getAttribute('srcdoc') || '';
    expect(srcDoc).toContain("script-src 'none'");
    expect(srcDoc).toContain('Hello World');
    expect(srcDoc).not.toContain('<script');
    expect(srcDoc).not.toContain('__xssExecuted');
    expect(srcDoc).not.toContain('onclick=');
    expect(srcDoc).not.toContain('javascript:alert(1)');
    expect(srcDoc).not.toContain('<object');
    expect(srcDoc).not.toContain('<embed');
    expect((window as any).__xssExecuted).toBeUndefined();
  });
});
