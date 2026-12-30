import React, { useState, useEffect } from 'react';
import DOMPurify from 'dompurify';
import { useApp } from '../context/AppContext';
import { Reply, Forward, Tag, Mail, Trash2, ArrowLeft, Send, ShieldAlert, Image as ImageIcon } from 'lucide-react';

export function sanitizeEmailHtml(
  raw: string,
  allowRemoteImages: boolean
): { sanitizedHtml: string; hasBlockedRemoteImages: boolean } {
  let hasBlockedRemoteImages = false;

  const fragment = DOMPurify.sanitize(raw, {
    RETURN_DOM_FRAGMENT: true,
    FORBID_TAGS: [
      'script',
      'style',
      'iframe',
      'object',
      'embed',
      'applet',
      'form',
      'input',
      'button',
      'textarea',
      'select',
      'meta',
      'link',
      'base',
      'svg',
      'math'
    ],
    FORBID_ATTR: ['srcdoc', 'formaction', 'xlink:href'],
    ALLOW_DATA_ATTR: false,
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|cid):|data:image\/(?:png|jpeg|jpg|gif|webp);base64,|[^a-z]|[a-z+.\-]+(?:[^a-z+.\-:]|$))/i
  });

  const container = document.createElement('div');
  if (fragment) {
    container.appendChild(fragment);
  }

  // Block external remote images (tracking pixels) unless explicitly allowed by user
  const imgs = container.querySelectorAll('img');
  imgs.forEach((img) => {
    const src = img.getAttribute('src') || '';
    const srcset = img.getAttribute('srcset') || '';
    const isRemoteSrc = /^https?:\/\//i.test(src.trim());
    const isRemoteSrcset = /https?:\/\//i.test(srcset);

    if ((isRemoteSrc || isRemoteSrcset) && !allowRemoteImages) {
      hasBlockedRemoteImages = true;
      img.removeAttribute('src');
      img.removeAttribute('srcset');
      if (!img.getAttribute('alt')) {
        img.setAttribute('alt', '[Blocked remote image]');
      }
    }
  });

  // Strip unsafe CSS url() / expression() from inline style attributes
  const styledElements = container.querySelectorAll('[style]');
  styledElements.forEach((el) => {
    const styleVal = el.getAttribute('style') || '';
    if (/expression\s*\(|javascript:/i.test(styleVal)) {
      el.removeAttribute('style');
      return;
    }
    if (!allowRemoteImages && /url\s*\(\s*['"]?\s*https?:\/\//i.test(styleVal)) {
      hasBlockedRemoteImages = true;
      el.removeAttribute('style');
    }
  });

  return {
    sanitizedHtml: container.innerHTML,
    hasBlockedRemoteImages
  };
}

export const EmailDetailView: React.FC = () => {
  const { currentEmail, setCurrentView, openCompose, isLoading } = useApp();
  const [allowRemoteImages, setAllowRemoteImages] = useState<boolean>(false);

  useEffect(() => {
    setAllowRemoteImages(false);
  }, [currentEmail?.id]);

  // Loading state
  if (isLoading) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-slate-400 bg-white h-full">
        <div className="w-8 h-8 border-2 border-sky-500 border-t-transparent rounded-full animate-spin mb-3"></div>
        <p className="text-xs font-semibold text-slate-500">Loading email details...</p>
      </div>
    );
  }

  // Empty state when no email is selected
  if (!currentEmail) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 bg-white h-full text-slate-400 text-center">
        <div className="w-16 h-16 rounded-3xl bg-slate-100 flex items-center justify-center mb-4 border border-slate-200">
          <Mail className="w-8 h-8 text-slate-400" />
        </div>
        <h3 className="text-base font-bold text-slate-700 mb-1">No email selected</h3>
        <p className="text-xs text-slate-400 max-w-xs leading-relaxed">
          Select an email from the mailbox list on the left to read its contents and reply.
        </p>
      </div>
    );
  }

  const handleReply = () => {
    openCompose({
      to: currentEmail.sender.email,
      subject: currentEmail.subject.startsWith('Re:') ? currentEmail.subject : `Re: ${currentEmail.subject}`,
      body: `\n\n--- On ${new Date(currentEmail.date).toLocaleString()}, ${currentEmail.sender.name} wrote:\n> ${currentEmail.body.replace(/\n/g, '\n> ')}`,
      mode: 'reply',
      replyToEmailId: currentEmail.id,
      threadId: currentEmail.threadId
    });
  };

  const handleForward = () => {
    openCompose({
      to: '',
      subject: currentEmail.subject.startsWith('Fwd:') ? currentEmail.subject : `Fwd: ${currentEmail.subject}`,
      body: `\n\n---------- Forwarded message ---------\nFrom: ${currentEmail.sender.name} <${currentEmail.sender.email}>\nDate: ${new Date(currentEmail.date).toLocaleString()}\nSubject: ${currentEmail.subject}\nTo: ${currentEmail.recipient.name} <${currentEmail.recipient.email}>\n\n${currentEmail.body}`,
      mode: 'forward'
    });
  };

  const formatDate = (isoString: string) => {
    const d = new Date(isoString);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return `Today ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    }
    return d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  };

  const avatarLetter = currentEmail.sender.name ? currentEmail.sender.name.charAt(0).toUpperCase() : '?';

  const htmlContent = currentEmail.htmlBody || (
    /<!DOCTYPE|<html|<body|<div|<p>|<table|<br\s*\/?>/i.test(currentEmail.body) 
      ? currentEmail.body 
      : ''
  );
  const isHtml = Boolean(htmlContent && htmlContent.trim());

  const { sanitizedHtml, hasBlockedRemoteImages } = isHtml
    ? sanitizeEmailHtml(htmlContent, allowRemoteImages)
    : { sanitizedHtml: '', hasBlockedRemoteImages: false };

  const getSanitizedHtmlDoc = (cleanBody: string): string => {
    const imgCsp = allowRemoteImages ? 'data: cid: https: http:' : 'data: cid:';

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${imgCsp}; style-src 'unsafe-inline'; font-src data:; frame-src 'none'; script-src 'none';">
  <base target="_blank">
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 14px;
      line-height: 1.6;
      color: #1e293b;
      margin: 16px;
      padding: 0;
      background-color: #ffffff;
      word-break: break-word;
    }
    img { max-width: 100%; height: auto; }
    table { max-width: 100%; }
    a { color: #0284c7; text-decoration: underline; }
  </style>
</head>
<body>
  ${cleanBody}
</body>
</html>`;
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-white overflow-hidden text-slate-800">
      {/* Top Toolbar (Inspired by Reference Screenshot) */}
      <div className="px-6 py-3 border-b border-slate-100 flex items-center justify-between bg-white">
        <div className="flex items-center space-x-2">
          <button
            onClick={() => setCurrentView('inbox')}
            className="p-2 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-600 text-xs font-semibold flex items-center space-x-1.5 transition-all border border-slate-200/80 cursor-pointer"
            title="Back to List"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
        </div>

        {/* Action Icons: Reply, Forward, Delete */}
        <div className="flex items-center space-x-2 text-slate-500">
          <button
            onClick={handleReply}
            title="Reply"
            className="p-2 rounded-xl bg-slate-50 hover:bg-sky-50 hover:text-sky-600 border border-slate-200/80 transition-all cursor-pointer"
          >
            <Reply className="w-4 h-4" />
          </button>
          <button
            onClick={handleForward}
            title="Forward"
            className="p-2 rounded-xl bg-slate-50 hover:bg-sky-50 hover:text-sky-600 border border-slate-200/80 transition-all cursor-pointer"
          >
            <Forward className="w-4 h-4" />
          </button>
          <button
            onClick={() => setCurrentView('inbox')}
            title="Delete"
            className="p-2 rounded-xl bg-slate-50 hover:bg-rose-50 hover:text-rose-600 border border-slate-200/80 transition-all cursor-pointer"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Email Body Workspace */}
      <div className="flex-1 overflow-y-auto p-6 md:p-8 space-y-6 max-w-4xl w-full mx-auto">
        {/* Email Header: Sender Avatar, Name, Timestamp */}
        <div className="flex items-start justify-between pb-4 border-b border-slate-100">
          <div className="flex items-center space-x-3.5">
            <div className="w-12 h-12 rounded-full bg-slate-900 text-white flex items-center justify-center font-bold text-lg shadow-sm flex-shrink-0">
              {avatarLetter}
            </div>
            <div>
              <h2 className="font-bold text-base text-slate-900 leading-tight">
                {currentEmail.sender.name}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">
                {currentEmail.sender.email}
              </p>
            </div>
          </div>

          <div className="text-right text-xs text-slate-400 font-medium">
            {formatDate(currentEmail.date)}
          </div>
        </div>

        {/* Email Subject Heading */}
        <div>
          {currentEmail.labels && currentEmail.labels.length > 0 && (
            <div className="flex items-center space-x-1.5 mb-2">
              {currentEmail.labels.map((label, i) => (
                <span key={i} className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-700 border border-sky-200 text-[10px] font-bold uppercase tracking-wider flex items-center space-x-1">
                  <Tag className="w-2.5 h-2.5" />
                  <span>{label}</span>
                </span>
              ))}
            </div>
          )}
          <h1 className="text-xl font-bold text-slate-900 leading-snug">
            {currentEmail.subject}
          </h1>
          <p className="text-xs text-slate-400 mt-1">
            To: <span className="text-slate-600 font-semibold">{currentEmail.recipient.name}</span> ({currentEmail.recipient.email})
          </p>
        </div>

        {/* Full Email Body Container */}
        {isHtml ? (
          <div className="space-y-2.5">
            {hasBlockedRemoteImages && !allowRemoteImages && (
              <div className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200/80 text-xs text-amber-800">
                <div className="flex items-center space-x-2">
                  <ShieldAlert className="w-4 h-4 text-amber-600 flex-shrink-0" />
                  <span>Remote images were blocked to protect your privacy.</span>
                </div>
                <button
                  type="button"
                  onClick={() => setAllowRemoteImages(true)}
                  className="px-3 py-1 rounded-lg bg-white hover:bg-amber-100 text-amber-900 font-semibold border border-amber-300 transition-colors flex items-center space-x-1.5 cursor-pointer flex-shrink-0"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  <span>Load remote images</span>
                </button>
              </div>
            )}
            <div className="w-full rounded-2xl border border-slate-200/80 bg-white overflow-hidden shadow-sm">
              <iframe
                title="Email Content"
                sandbox="allow-popups allow-popups-to-escape-sandbox"
                srcDoc={getSanitizedHtmlDoc(sanitizedHtml)}
                className="w-full min-h-[450px] h-[65vh] border-0 bg-white"
              />
            </div>
          </div>
        ) : (
          <div className="bg-slate-50/70 rounded-2xl p-6 border border-slate-200/80 text-slate-800 text-sm leading-relaxed whitespace-pre-wrap font-sans min-h-[200px]">
            {currentEmail.body}
          </div>
        )}

        {/* Quick Reply Dock Bar (Matching Reference Screenshot Style) */}
        <div className="pt-4 border-t border-slate-100">
          <div className="flex items-center justify-between p-3 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs">
            <span className="text-slate-400 font-medium pl-2">Click reply to respond to {currentEmail.sender.name}...</span>
            <button
              onClick={handleReply}
              className="px-4 py-2 rounded-xl coral-btn text-white font-bold text-xs shadow-sm flex items-center space-x-1.5 cursor-pointer"
            >
              <Send className="w-3 h-3" />
              <span>Reply</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
