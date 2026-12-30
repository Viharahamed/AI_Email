import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import mailRoutes from './routes/mailRoutes';
import authRoutes from './routes/authRoutes';
import aiRoutes from './routes/aiRoutes';
import { globalApiLimiter } from './middleware/rateLimiters';
import { getSafeErrorMessage } from './utils/errorResponse';
import { encryptedTokenStore } from './services/tokenStore';
import { validateFrontendRedirectUrl } from './utils/redirectValidation';

// Load .env from root project directory or backend folder
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config();

export function resolveBindHost(): string {
  const explicit = process.env.HOST?.trim();
  if (explicit) return explicit;
  if (
    process.env.RAILWAY_ENVIRONMENT ||
    process.env.RAILWAY_PROJECT_ID ||
    process.env.RENDER ||
    process.env.RENDER_SERVICE_ID
  ) {
    return '0.0.0.0';
  }
  return '127.0.0.1';
}

const app = express();
const PORT = Number(process.env.PORT) || 5000;
const HOST = resolveBindHost();

// Enable trust proxy only when explicitly configured for reverse-proxy deployments
if (process.env.TRUST_PROXY === 'true' || process.env.TRUST_PROXY === '1') {
  app.set('trust proxy', 1);
}

// Security headers via Helmet (HSTS enabled only in HTTPS production)
app.use(
  helmet({
    contentSecurityPolicy: false,
    hsts:
      process.env.NODE_ENV === 'production'
        ? { maxAge: 31536000, includeSubDomains: true }
        : false
  })
);

// Explicit origin-validation allowlist (supports CORS_ORIGINS, falling back to FRONTEND_URL)
const allowedOrigins = new Set<string>();
const corsOriginSource = process.env.CORS_ORIGINS || process.env.FRONTEND_URL;

if (corsOriginSource) {
  corsOriginSource.split(',').forEach(url => {
    const trimmed = url.trim().replace(/\/+$/, '');
    if (trimmed) allowedOrigins.add(trimmed);
  });
}

// Development origins (enabled outside production)
if (process.env.NODE_ENV !== 'production') {
  allowedOrigins.add('http://localhost:5173');
  allowedOrigins.add('http://127.0.0.1:5173');
} else if (allowedOrigins.size === 0) {
  console.warn('[CORS] Warning: FRONTEND_URL is not configured in production mode.');
}

app.use(cors({
  origin: (origin, callback) => {
    // Allow non-browser requests (e.g. server-to-server, curl) with no Origin header
    if (!origin) {
      return callback(null, true);
    }
    const normalizedOrigin = origin.replace(/\/+$/, '');
    if (allowedOrigins.has(normalizedOrigin)) {
      return callback(null, true);
    }
    return callback(new Error(`Not allowed by CORS: Origin ${origin} is not authorized.`));
  },
  credentials: true
}));
app.use(express.json());
app.use('/api', globalApiLimiter);

// Health Check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// API Routes
app.use('/api/mail', mailRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/ai', aiRoutes);

// Serve built frontend static assets in production (single-origin Tailscale / reverse-proxy support)
const frontendDistDir = path.resolve(__dirname, '../../frontend/dist');
if (
  (process.env.NODE_ENV === 'production' || process.env.SERVE_FRONTEND === 'true') &&
  fs.existsSync(path.join(frontendDistDir, 'index.html'))
) {
  app.use(express.static(frontendDistDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) {
      return next();
    }
    return res.sendFile(path.join(frontendDistDir, 'index.html'));
  });
}

// Global Error Handler (including CORS rejections)
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (err && err.message && err.message.startsWith('Not allowed by CORS')) {
    return res.status(403).json({
      success: false,
      error: err.message
    });
  }
  return res.status(500).json({
    success: false,
    error: getSafeErrorMessage(err, 'Internal server error')
  });
});

export function validateProductionConfig(): void {
  if (process.env.NODE_ENV !== 'production') {
    return;
  }

  const sessionSecret = process.env.SESSION_SECRET?.trim();
  if (!sessionSecret || sessionSecret.length < 16) {
    throw new Error('Startup blocked: SESSION_SECRET (at least 16 characters) is required in production.');
  }

  if (!encryptedTokenStore.isConfigured()) {
    throw new Error(
      'Startup blocked: TOKEN_ENCRYPTION_KEY must be a valid 32-byte key (64 hex chars or 44-char base64) in production.'
    );
  }

  if (!process.env.FRONTEND_URL || !process.env.FRONTEND_URL.trim()) {
    throw new Error('Startup blocked: FRONTEND_URL is required in production.');
  }

  validateFrontendRedirectUrl(process.env.FRONTEND_URL);
}

export { app };
export default app;

if (require.main === module) {
  validateProductionConfig();
  const server = app.listen(PORT, HOST, () => {
    console.log(`[AI Mail Backend] Server running on http://${HOST}:${PORT}`);
    console.log(`[AI Mail Backend] OAuth Client ID loaded: ${process.env.GMAIL_CLIENT_ID ? 'YES' : 'NO'}`);
    console.log(`[AI Mail Backend] Token encryption key configured: ${encryptedTokenStore.isConfigured() ? 'YES' : 'NO'}`);
    console.log(`[AI Mail Backend] Custom TOKEN_STORE_PATH configured: ${process.env.TOKEN_STORE_PATH ? 'YES' : 'NO'}`);
  });

  const gracefulShutdown = (signal: string) => {
    console.log(`[AI Mail Backend] Received ${signal}, shutting down gracefully...`);
    server.close(() => {
      process.exit(0);
    });
  };
  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}
