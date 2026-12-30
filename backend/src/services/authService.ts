import crypto from 'crypto';
import { google } from 'googleapis';
import { encryptedTokenStore, TokenEncryptionError } from './tokenStore';
import { aiConsentStore } from './aiConsentStore';
import { createNewSessionId } from '../middleware/authMiddleware';

interface OAuthStateEntry {
  sessionId: string;
  expiresAt: number;
}

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes

export class OAuthStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'OAuthStateError';
  }
}

export class AuthService {
  private oauthStates: Map<string, OAuthStateEntry> = new Map();

  public createOAuth2Client() {
    const clientId = process.env.GMAIL_CLIENT_ID || '';
    const clientSecret = process.env.GMAIL_CLIENT_SECRET || '';
    const redirectUri = process.env.GMAIL_REDIRECT_URI || 'http://localhost:5000/api/auth/google/callback';

    return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
  }

  public getOAuth2ClientForSession(sessionId: string) {
    const client = this.createOAuth2Client();
    const tokens = encryptedTokenStore.getTokens(sessionId);
    if (tokens) {
      client.setCredentials(tokens);
    }

    // Persist refreshed tokens securely when googleapis refreshes an expired access_token
    client.on('tokens', (newTokens) => {
      try {
        const existing = encryptedTokenStore.getTokens(sessionId) || {};
        const merged = { ...existing, ...newTokens };
        void encryptedTokenStore.saveTokensLocked(sessionId, merged).catch(() => {
          console.error('[AuthService] Failed to persist refreshed OAuth tokens');
        });
      } catch {
        console.error('[AuthService] Failed to persist refreshed OAuth tokens');
      }
    });

    return client;
  }

  public generateAuthUrl(sessionId: string): string {
    if (!encryptedTokenStore.isConfigured()) {
      throw new TokenEncryptionError(
        'TOKEN_ENCRYPTION_KEY is not configured. Configure a 32-byte key in .env before connecting Gmail.'
      );
    }

    const client = this.createOAuth2Client();
    const state = crypto.randomBytes(32).toString('hex');

    // Prune expired states
    const now = Date.now();
    for (const [k, v] of this.oauthStates.entries()) {
      if (v.expiresAt <= now) {
        this.oauthStates.delete(k);
      }
    }

    this.oauthStates.set(state, {
      sessionId,
      expiresAt: now + STATE_TTL_MS
    });

    const scopes = [
      'https://www.googleapis.com/auth/gmail.readonly',
      'https://www.googleapis.com/auth/gmail.send',
      'https://www.googleapis.com/auth/gmail.modify',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/userinfo.profile'
    ];

    return client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'consent',
      scope: scopes,
      state
    });
  }

  public validateAndConsumeState(state: string | undefined, sessionId: string | null): void {
    if (!state || typeof state !== 'string') {
      throw new OAuthStateError('Missing OAuth state parameter.');
    }
    if (!sessionId) {
      throw new OAuthStateError('Missing application session for OAuth callback.');
    }

    const entry = this.oauthStates.get(state);
    // Single-use: always delete immediately if present
    this.oauthStates.delete(state);

    if (!entry) {
      throw new OAuthStateError('Invalid or already used OAuth state parameter.');
    }
    if (entry.expiresAt <= Date.now()) {
      throw new OAuthStateError('OAuth state parameter has expired.');
    }

    const a = Buffer.from(entry.sessionId);
    const b = Buffer.from(sessionId);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      throw new OAuthStateError('OAuth state does not match the initiating session.');
    }
  }

  public async handleCallback(code: string, state: string | undefined, currentSessionId: string | null) {
    let stage: 'state_validation' | 'token_exchange' | 'token_persistence' | 'session_cleanup' = 'state_validation';
    let stateValidated = false;
    let tokenExchangeCompleted = false;
    let tokenPersistenceCompleted = false;

    try {
      this.validateAndConsumeState(state, currentSessionId);
      stateValidated = true;

      stage = 'token_exchange';
      const client = this.createOAuth2Client();
      const { tokens } = await client.getToken(code);
      client.setCredentials(tokens);
      tokenExchangeCompleted = true;

      stage = 'token_persistence';
      // Rotate session ID on authentication to prevent session fixation
      const newSessionId = createNewSessionId();
      await encryptedTokenStore.saveTokensLocked(newSessionId, tokens as Record<string, any>);
      tokenPersistenceCompleted = true;

      stage = 'session_cleanup';
      // Clean up any prior session tokens and AI consent if present
      if (currentSessionId) {
        await encryptedTokenStore.deleteTokensLocked(currentSessionId);
        aiConsentStore.clearConsent(currentSessionId);
      }

      return { newSessionId };
    } catch (err: any) {
      if (err && typeof err === 'object') {
        err._oauthDiagnostics = {
          stage,
          stateValidated,
          tokenExchangeCompleted,
          tokenPersistenceCompleted
        };
      }
      throw err;
    }
  }

  public isAuthenticated(sessionId?: string): boolean {
    if (!sessionId) return false;
    try {
      const tokens = encryptedTokenStore.getTokens(sessionId);
      return !!(tokens && (tokens.access_token || tokens.refresh_token));
    } catch {
      return false;
    }
  }

  public async getUserProfile(sessionId: string) {
    if (!this.isAuthenticated(sessionId)) return null;
    try {
      const client = this.getOAuth2ClientForSession(sessionId);
      const oauth2 = google.oauth2({ version: 'v2', auth: client });
      const res = await oauth2.userinfo.get();
      return {
        email: res.data.email,
        name: res.data.name,
        picture: res.data.picture
      };
    } catch {
      console.error('[AuthService] Error fetching user profile');
      return null;
    }
  }

  public async logout(sessionId: string): Promise<void> {
    try {
      if (this.isAuthenticated(sessionId)) {
        const client = this.getOAuth2ClientForSession(sessionId);
        await client.revokeCredentials().catch(() => {});
      }
    } finally {
      aiConsentStore.clearConsent(sessionId);
      await encryptedTokenStore.deleteTokensLocked(sessionId);
    }
  }
}

export const authService = new AuthService();
