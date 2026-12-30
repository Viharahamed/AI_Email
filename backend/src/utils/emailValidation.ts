const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;
const CONTROL_CHARS_REGEX = /[\r\n\0]/;

export interface ValidatedEmailFields {
  to: string;
  subject: string;
}

export class EmailValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'EmailValidationError';
  }
}

export function validateRecipientList(rawTo: unknown): string {
  if (typeof rawTo !== 'string') {
    throw new EmailValidationError('Recipient must be a string.');
  }
  if (CONTROL_CHARS_REGEX.test(rawTo)) {
    throw new EmailValidationError('Recipient contains invalid control characters.');
  }

  const trimmed = rawTo.trim();
  if (!trimmed) {
    throw new EmailValidationError('Recipient email address is required.');
  }

  const recipients = trimmed.split(',').map(r => r.trim()).filter(Boolean);
  if (recipients.length === 0) {
    throw new EmailValidationError('Recipient email address is required.');
  }

  for (const addr of recipients) {
    if (addr.length > 254 || !EMAIL_REGEX.test(addr)) {
      throw new EmailValidationError(`Invalid recipient email address: ${addr}`);
    }
  }

  return recipients.join(', ');
}

export function validateSubject(rawSubject: unknown): string {
  if (typeof rawSubject !== 'string') {
    throw new EmailValidationError('Subject must be a string.');
  }
  if (CONTROL_CHARS_REGEX.test(rawSubject)) {
    throw new EmailValidationError('Subject contains invalid control characters.');
  }

  const trimmed = rawSubject.trim();
  if (!trimmed) {
    throw new EmailValidationError('Subject is required.');
  }
  if (trimmed.length > 998) {
    throw new EmailValidationError('Subject exceeds maximum allowed length.');
  }

  return trimmed;
}

export function validateEmailFields(to: unknown, subject: unknown): ValidatedEmailFields {
  return {
    to: validateRecipientList(to),
    subject: validateSubject(subject)
  };
}

const SAFE_SENDER_FILTER_REGEX = /^[a-zA-Z0-9 ._%+@'-]+$/;

export function validateSenderFilter(rawSender: unknown): string {
  if (typeof rawSender !== 'string') {
    throw new EmailValidationError('Sender filter must be a string.');
  }
  if (CONTROL_CHARS_REGEX.test(rawSender)) {
    throw new EmailValidationError('Sender filter contains invalid control characters.');
  }
  const trimmed = rawSender.trim();
  if (!trimmed) return '';
  if (trimmed.length > 254) {
    throw new EmailValidationError('Sender filter exceeds maximum length.');
  }
  // Block Gmail search operators (:, quotes, parens, braces, boolean keywords)
  if (!SAFE_SENDER_FILTER_REGEX.test(trimmed) || /\b(?:OR|AND|NOT)\b/.test(trimmed)) {
    throw new EmailValidationError('Sender filter contains unsupported characters or search operators.');
  }
  return trimmed;
}
