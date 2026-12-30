export class RedirectValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RedirectValidationError';
  }
}

export function validateFrontendRedirectUrl(rawUrl: string | undefined): string {
  const candidate = (rawUrl || 'http://localhost:5173').trim();
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new RedirectValidationError('Configured FRONTEND_URL is malformed.');
  }

  if (parsed.username || parsed.password) {
    throw new RedirectValidationError('Redirect URL must not contain credentials.');
  }

  const isProd = process.env.NODE_ENV === 'production';
  const isLocalHost = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';

  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && (!isProd || isLocalHost))) {
    throw new RedirectValidationError('Redirect URL uses an untrusted protocol.');
  }

  if (parsed.search || parsed.hash) {
    throw new RedirectValidationError('Redirect URL must not include query or hash components.');
  }

  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    throw new RedirectValidationError('Redirect URL must not include an unexpected path.');
  }

  return parsed.origin;
}

export function validateGoogleAuthUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new RedirectValidationError('Invalid OAuth URL.');
  }

  if (parsed.protocol !== 'https:' || parsed.hostname !== 'accounts.google.com') {
    throw new RedirectValidationError('Untrusted OAuth provider origin.');
  }
  if (parsed.username || parsed.password) {
    throw new RedirectValidationError('OAuth URL must not contain credentials.');
  }

  return parsed.toString();
}
