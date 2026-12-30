import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface StoredTokenRecord {
  tokens: Record<string, any>;
  updatedAt: string;
}

interface EncryptedEnvelope {
  iv: string;
  tag: string;
  data: string;
}

const DEFAULT_STORE_PATH = path.join(__dirname, '../../.sessions.enc.json');

export class TokenEncryptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TokenEncryptionError';
  }
}

export class EncryptedTokenStore {
  private explicitStorePath?: string;
  private writeLock: Promise<void> = Promise.resolve();

  constructor(storePath?: string) {
    this.explicitStorePath = storePath;
  }

  public getStorePath(): string {
    const envPath = process.env.TOKEN_STORE_PATH?.trim();
    return this.explicitStorePath || envPath || DEFAULT_STORE_PATH;
  }

  private getKey(): Buffer {
    const rawKey = process.env.TOKEN_ENCRYPTION_KEY;
    if (!rawKey || !rawKey.trim()) {
      throw new TokenEncryptionError('TOKEN_ENCRYPTION_KEY is not configured.');
    }

    const trimmed = rawKey.trim();
    if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
      return Buffer.from(trimmed, 'hex');
    }
    const b64 = Buffer.from(trimmed, 'base64');
    if (b64.length === 32) {
      return b64;
    }

    throw new TokenEncryptionError(
      'TOKEN_ENCRYPTION_KEY must be a 32-byte key (64 hex characters or 44-character base64).'
    );
  }

  public isConfigured(): boolean {
    try {
      this.getKey();
      return true;
    } catch {
      return false;
    }
  }

  private encrypt(plaintext: string): EncryptedEnvelope {
    const key = this.getKey();
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return {
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      data: encrypted.toString('base64')
    };
  }

  private decrypt(envelope: EncryptedEnvelope): string {
    const key = this.getKey();
    const iv = Buffer.from(envelope.iv, 'base64');
    const tag = Buffer.from(envelope.tag, 'base64');
    const data = Buffer.from(envelope.data, 'base64');

    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString('utf8');
  }

  private readAllEnvelopes(): Record<string, EncryptedEnvelope> {
    const storePath = this.getStorePath();
    if (!fs.existsSync(storePath)) {
      return {};
    }
    const raw = fs.readFileSync(storePath, 'utf8');
    if (!raw.trim()) return {};
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new TokenEncryptionError('Encrypted token store format is invalid.');
      }
      return parsed as Record<string, EncryptedEnvelope>;
    } catch (err) {
      if (err instanceof TokenEncryptionError) throw err;
      throw new TokenEncryptionError('Encrypted token store is corrupted.');
    }
  }

  private writeAllEnvelopesAtomic(records: Record<string, EncryptedEnvelope>): void {
    const storePath = this.getStorePath();
    const dir = path.dirname(storePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const payload = JSON.stringify(records, null, 2);
    const tmpPath = `${storePath}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
    try {
      fs.writeFileSync(tmpPath, payload, { mode: 0o600 });
      fs.renameSync(tmpPath, storePath);
    } catch (err) {
      if (fs.existsSync(tmpPath)) {
        try {
          fs.unlinkSync(tmpPath);
        } catch {
          // Ignore cleanup error
        }
      }
      throw err;
    }
  }

  public saveTokens(sessionId: string, tokens: Record<string, any>): void {
    const record: StoredTokenRecord = {
      tokens,
      updatedAt: new Date().toISOString()
    };
    const envelope = this.encrypt(JSON.stringify(record));
    const all = this.readAllEnvelopes();
    all[sessionId] = envelope;
    this.writeAllEnvelopesAtomic(all);
  }

  public async saveTokensLocked(sessionId: string, tokens: Record<string, any>): Promise<void> {
    const run = this.writeLock.then(() => {
      this.saveTokens(sessionId, tokens);
    });
    this.writeLock = run.catch(() => {});
    return run;
  }

  public getTokens(sessionId: string): Record<string, any> | null {
    const all = this.readAllEnvelopes();
    const envelope = all[sessionId];
    if (!envelope) return null;

    const json = this.decrypt(envelope);
    const parsed = JSON.parse(json) as StoredTokenRecord;
    return parsed.tokens || null;
  }

  public deleteTokens(sessionId: string): void {
    const storePath = this.getStorePath();
    if (!fs.existsSync(storePath)) return;
    const all = this.readAllEnvelopes();
    if (all[sessionId]) {
      delete all[sessionId];
      this.writeAllEnvelopesAtomic(all);
    }
  }

  public async deleteTokensLocked(sessionId: string): Promise<void> {
    const run = this.writeLock.then(() => {
      this.deleteTokens(sessionId);
    });
    this.writeLock = run.catch(() => {});
    return run;
  }
}

export const encryptedTokenStore = new EncryptedTokenStore();
