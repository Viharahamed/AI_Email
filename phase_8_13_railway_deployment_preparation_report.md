# AuraMail — Phase 8.13: Railway Cloud Deployment Preparation Report

## Final Classification
**`RAILWAY DEPLOYMENT PREPARED — NEEDS RAILWAY CONFIGURATION`**

AuraMail is prepared for single-service Railway deployment (one Node.js web service serving `frontend/dist` and `/api/*`, with a persistent `/data` volume for AES-256-GCM encrypted OAuth tokens). Live Railway deployment has not been executed and requires creating the Railway service, attaching the `/data` volume, generating the Railway HTTPS domain, and registering the OAuth redirect URI in Google Cloud Console.

---

## 1. Architecture Findings & Changes Made
1. **Monorepo Build & Start Scripts ([package.json](file:///c:/Users/vihar/Music/Projects/Email_hiring/package.json))**:
   - Added `"build:all": "npm install --prefix backend && npm install --prefix frontend && npm run build:frontend && npm run build:backend"` and `"start": "node backend/dist/index.js"` at the repository root.
   - Preserves all existing `dev:*` and `build:*` scripts.
2. **Railway Host Binding & Graceful Shutdown ([backend/src/index.ts](file:///c:/Users/vihar/Music/Projects/Email_hiring/backend/src/index.ts))**:
   - Added `resolveBindHost()`: returns `HOST` if explicitly set, `'0.0.0.0'` when Railway runtime variables (`RAILWAY_ENVIRONMENT` or `RAILWAY_PROJECT_ID`) are present, and `'127.0.0.1'` otherwise (preserving localhost-only binding for Windows Tailscale).
   - Added `SIGTERM` / `SIGINT` graceful shutdown (`server.close(() => process.exit(0))`) for clean Railway redeploys.
3. **Persistent Encrypted Token Storage Path ([tokenStore.ts](file:///c:/Users/vihar/Music/Projects/Email_hiring/backend/src/services/tokenStore.ts), [.env.example](file:///c:/Users/vihar/Music/Projects/Email_hiring/.env.example))**:
   - Added runtime support for `TOKEN_STORE_PATH` (e.g., `/data/.sessions.enc.json` on a Railway Volume) while keeping `backend/.sessions.enc.json` as the local default and preserving AES-256-GCM encryption, atomic temp-file-rename writes, `0600` file permissions, and corruption handling.

---

## 2. Railway Configuration Summary
- **Build Command**: `npm run build:all`
- **Start Command**: `npm start`
- **Healthcheck Path**: `/api/health`
- **Volume Mount Path**: `/data` (with `TOKEN_STORE_PATH=/data/.sessions.enc.json`)
- **Replicas**: `1` (strictly single-instance)
- **Variables**: `NODE_ENV=production`, `HOST=0.0.0.0`, `TRUST_PROXY=true`, `TOKEN_STORE_PATH=/data/.sessions.enc.json`, `FRONTEND_URL`, `CORS_ORIGINS`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REDIRECT_URI`, optional `GEMINI_API_KEY`.
- **Full Step-by-Step Guide**: See [AURAMAIL_RAILWAY_DEPLOYMENT_GUIDE.md](file:///c:/Users/vihar/Music/Projects/Email_hiring/AURAMAIL_RAILWAY_DEPLOYMENT_GUIDE.md).

---

## 3. Security & Single-Instance Constraints
- **Security Controls Preserved**: `auramail_sid` (`HttpOnly; SameSite=Lax; Secure` behind `TRUST_PROXY=true`), server-enforced session expiry, OAuth `state` CSRF validation, Helmet + HSTS, IP/session rate limiting, `DOMPurify` + iframe CSP, server-side Cloud AI consent, Zod AI action allowlist, and `500` error masking.
- **Single-Instance Constraints**: `aiConsentStore`, `oauthStates`, `express-rate-limit`, and `/data/.sessions.enc.json` are process-local / volume-local. Do not scale beyond 1 replica. On redeploy, encrypted OAuth tokens persist on `/data`, while in-memory AI consent and rate-limit counters reset (consent defaults safely to `false`).

---

## 4. Automated Test & Build Results
- **Backend Unit Tests (`cd backend; npm test`)**: **61 passed, 0 failed** (59 existing + 2 new tests in [deploymentConfig.test.ts](file:///c:/Users/vihar/Music/Projects/Email_hiring/backend/src/__tests__/deploymentConfig.test.ts) for `resolveBindHost()` and `TOKEN_STORE_PATH`).
- **Backend Integration Tests (`cd backend; npm run test:integration`)**: **48 passed, 0 failed** (exit `0`).
- **Backend TypeScript & Build (`tsc --noEmit` & `npm run build`)**: **Passed (exit `0`)**.
- **Frontend Tests, TypeScript & Build (`npm test`, `tsc --noEmit`, `npm run build`)**: **36 passed, 0 failed** across 9 files; TypeScript & Vite build **passed (exit `0`, `1508 modules`)**.

---

## 5. Remaining Blockers & Manual Steps
- **External Railway Setup (`NEEDS MANUAL CONFIGURATION`)**: Create Railway project/service, attach `/data` volume, generate public HTTPS domain, set service variables, add Railway callback URI to Google Cloud Console, deploy, and execute the post-deployment Gmail & OAuth verification checklist in [AURAMAIL_RAILWAY_DEPLOYMENT_GUIDE.md](file:///c:/Users/vihar/Music/Projects/Email_hiring/AURAMAIL_RAILWAY_DEPLOYMENT_GUIDE.md).
- **Rollback**: Use Railway **Deployments → Rollback** without deleting the `/data` volume.
