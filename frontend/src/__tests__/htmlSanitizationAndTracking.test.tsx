import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App from '../App';
import { setupFetchMock } from '../test/mockApi';
import { sanitizeEmailHtml } from '../components/EmailDetailView';
import { Email } from '../types/mail';

describe('Phase 8.3 HTML Sanitization & Remote Image Protection (SEC-007)', () => {
  it('blocks scripts, event handlers, SVG payloads, iframes, embeds, javascript/vbscript URLs, and unsafe CSS', () => {
    const maliciousHtml = `
      <div>
        <p onclick="alert('xss')" style="color: red; width: expression(alert(1))">Safe text</p>
        <script>alert('script')</script>
        <svg onload="alert('svg')"><script>alert(2)</script></svg>
        <iframe src="https://evil.example/frame"></iframe>
        <object data="evil.swf"></object>
        <embed src="evil.swf" />
        <form action="https://evil.example"><input type="text" /></form>
        <a href="javascript:alert(1)">Bad JS Link</a>
        <a href="vbscript:msgbox(1)">Bad VB Link</a>
        <a href="https://trusted.example">Good Link</a>
      </div>
    `;

    const { sanitizedHtml } = sanitizeEmailHtml(maliciousHtml, false);

    expect(sanitizedHtml).toContain('Safe text');
    expect(sanitizedHtml).toContain('https://trusted.example');
    expect(sanitizedHtml).not.toContain('<script');
    expect(sanitizedHtml).not.toContain('onclick=');
    expect(sanitizedHtml).not.toContain('<svg');
    expect(sanitizedHtml).not.toContain('onload=');
    expect(sanitizedHtml).not.toContain('<iframe');
    expect(sanitizedHtml).not.toContain('<object');
    expect(sanitizedHtml).not.toContain('<embed');
    expect(sanitizedHtml).not.toContain('<form');
    expect(sanitizedHtml).not.toContain('javascript:');
    expect(sanitizedHtml).not.toContain('vbscript:');
    expect(sanitizedHtml).not.toContain('expression(');
  });

  it('blocks remote tracking images by default while preserving cid: and data:image inline images, and allows user opt-in', async () => {
    const user = userEvent.setup();
    const trackingEmail: Email = {
      id: 'email-tracking-1',
      sender: { name: 'Marketing', email: 'promo@example.com' },
      recipient: { name: 'Me', email: 'user@example.com' },
      subject: 'Newsletter with Tracking Pixel',
      snippet: 'Newsletter...',
      body: 'Fallback text',
      htmlBody: `
        <div>
          <p>Monthly Newsletter</p>
          <img src="https://tracker.evil.example/pixel.gif" alt="tracker" />
          <img src="cid:inline-logo-123" alt="logo" />
        </div>
      `,
      date: new Date().toISOString(),
      isRead: false,
      folder: 'inbox'
    };

    setupFetchMock({ inbox: [trackingEmail] });
    render(<App />);

    await user.click(await screen.findByText('Newsletter with Tracking Pixel'));

    // Remote image warning banner appears
    expect(await screen.findByText(/remote images were blocked to protect your privacy/i)).toBeInTheDocument();

    const iframeBefore = screen.getByTitle('Email Content');
    const docBefore = iframeBefore.getAttribute('srcdoc') || '';
    expect(docBefore).toContain('img-src data: cid:;');
    expect(docBefore).toContain('cid:inline-logo-123');
    expect(docBefore).not.toContain('https://tracker.evil.example/pixel.gif');

    // User clicks "Load remote images"
    await user.click(screen.getByRole('button', { name: /load remote images/i }));

    expect(screen.queryByText(/remote images were blocked/i)).not.toBeInTheDocument();
    const iframeAfter = screen.getByTitle('Email Content');
    const docAfter = iframeAfter.getAttribute('srcdoc') || '';
    expect(docAfter).toContain('img-src data: cid: https: http:;');
    expect(docAfter).toContain('https://tracker.evil.example/pixel.gif');
    expect(docAfter).toContain("script-src 'none'");
  });

  it('still renders plain-text emails cleanly without remote image banner', async () => {
    const user = userEvent.setup();
    setupFetchMock();
    render(<App />);

    await user.click(await screen.findByText('Project Update & Q3 Milestones'));
    expect(await screen.findByText(/upcoming sprint goals/i)).toBeInTheDocument();
    expect(screen.queryByText(/remote images were blocked/i)).not.toBeInTheDocument();
  });
});
