# AuraMail — Phase 8.7: Deployment Preparation & Live OAuth Verification Report

## 1. Executive Summary
AuraMail has completed security hardening (Phases 8.2–8.6) and deployment-readiness preparation (Phase 8.7). Production startup now validates required secrets (`SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `FRONTEND_URL`) before listening when `NODE_ENV=production`, and zero backend secrets are bundled into the frontend build.

- **Controlled Private Deployment**: **READY** (single-instance deployment behind an HTTPS reverse proxy with required production environment variables configured, pending live manual Google OAuth & Gmail verification).
- **Public Multi-Tenant Production Deployment**: **NOT RECOMMENDED** without shared distributed storage (Redis/database) for sessions, encrypted tokens, OAuth `state`, AI consent, and rate limiters.

---

## 2. Deployment Architecture
- **Intended Deployment Model**: Single-instance Node.js/Express backend (`:5000`) + static Vite/React SPA (`frontend/dist`) served **same-origin** (or same-site HTTPS) behind a TLS reverse proxy (e.g., Nginx, Caddy, Cloudflare, or ALB) that serves `frontend/dist` at `/` and proxies `/api/*` to the Express backend.
- **Why Same-Origin / Same-Site is Required**:
  - [frontend/src/services/api.ts](file:///c:/Users/vihar/Music/Projects/Email_hiring/frontend/src/services/api.ts) uses relative `/api/*` paths.
  - `auramail_sid` uses `SameSite=Lax; HttpOnly; Secure` ([authMiddleware.ts](file:///c:/Users/vihar/Music/Projects/Email_hiring/backend/src/middleware/authMiddleware.ts)), which requires same-origin or same-site HTTPS without weakening cookie security.
- **No Paid Infrastructure Added**: All persistence remains local/in-process (`backend/.sessions.enc.json` for encrypted OAuth tokens; in-memory `Map`s for OAuth `state`, AI consent, and rate limiters).

---

## 3. Production Configuration Requirements & Exact Environment Variables

| Variable Name | Scope | Required in Prod? | Purpose & Validation |
| :--- | :--- | :--- | :--- |
| `NODE_ENV` | Backend | **Mandatory** (`production`) | Enables HSTS, `Secure` cookies, production error masking, strict startup validation, and disables dev localhost CORS. |
| `PORT` | Backend | Optional (default `5000`) | Express listening port. |
| `FRONTEND_URL` | Backend | **Mandatory** | Single HTTPS origin for OAuth callback redirect (`https://...`); validated at startup via `validateFrontendRedirectUrl`. |
| `CORS_ORIGINS` | Backend | Recommended | Comma-separated allowed origins for CORS (falls back to `FRONTEND_URL`). |
| `SESSION_SECRET` | Backend | **Mandatory** (`>= 16` chars, 32-byte hex recommended) | HMAC-SHA256 signing key for `auramail_sid`; validated at startup in production. |
| `TOKEN_ENCRYPTION_KEY` | Backend | **Mandatory** (32-byte hex or base64) | AES-256-GCM key for `backend/.sessions.enc.json`; validated at startup in production. |
| `GMAIL_CLIENT_ID` | Backend | Mandatory for Gmail OAuth | Google OAuth 2.0 Client ID. |
| `GMAIL_CLIENT_SECRET` | Backend | Mandatory for Gmail OAuth | Google OAuth 2.0 Client Secret (backend-only). |
| `GMAIL_REDIRECT_URI` | Backend | Mandatory for Gmail OAuth | Explicit HTTPS callback URL (`https://<domain>/api/auth/google/callback`). |
| `GEMINI_API_KEY` | Backend | Optional | Enables Cloud AI (`gemini-1.5-flash`) when consented; omit for local-only rule mode. |
| `TRUST_PROXY` | Backend | Conditional (`true` behind reverse proxy) | Sets `app.set('trust proxy', 1)` so `req.ip` reflects the proxy's client IP without trusting arbitrary client headers directly. |
| `RATE_LIMIT_GLOBAL_MAX`, `RATE_LIMIT_AUTH_MAX`, `RATE_LIMIT_AI_MAX`, `RATE_LIMIT_MAIL_MAX` | Backend | Optional | Override default 15-minute rate-limit thresholds (`500`, `40`, `40`, `200`). |

---

## 4. Verification Status Matrix (Source Code, Tests, Config & Live Services)

| Area | Status | Verification Basis |
| :--- | :--- | :--- |
| **Secret Safety & Frontend Bundle** | **VERIFIED / PASS** | Source scan of `frontend/src/` confirms zero references to `GEMINI_API_KEY`, `GMAIL_CLIENT_SECRET`, `SESSION_SECRET`, or `TOKEN_ENCRYPTION_KEY`. `.gitignore` excludes `.env*`, `*.tokens.json`, `.sessions.enc.json`. |
| **Startup Fail-Fast Validation** | **VERIFIED / PASS** | Added `validateProductionConfig()` in [backend/src/index.ts](file:///c:/Users/vihar/Music/Projects/Email_hiring/backend/src/index.ts) + 3 unit tests in [deploymentConfig.test.ts](file:///c:/Users/vihar/Music/Projects/Email_hiring/backend/src/__tests__/deploymentConfig.test.ts). |
| **HTTPS, Cookies & Session Expiry** | **VERIFIED / PASS** | `HttpOnly`, `SameSite=Lax`, `Secure` in prod/HTTPS, HMAC-signed `expiresAt` (7 days), OAuth `sessionId` rotation. |
| **CORS & Reverse Proxy** | **VERIFIED / PASS** | `CORS_ORIGINS` / `FRONTEND_URL` allowlist, localhost disabled when `NODE_ENV=production`, `TRUST_PROXY` opt-in. |
| **OAuth Security (`state` & Revocation)** | **VERIFIED / PASS** | 32-byte `state` bound to session, 10-min TTL, single-use, `revokeCredentials()` best-effort + local cleanup on logout. |
| **Token Encryption (`AES-256-GCM`)** | **VERIFIED / PASS** | Atomic temp-file-rename (`0600`), serialized writes, no plaintext fallback. |
| **AI Consent & Prompt Isolation** | **VERIFIED / PASS** | Server-side `aiConsentStore` (`POST /api/ai/consent`), native `systemInstruction`, Zod `.strict()` validation, human-in-the-loop send confirmation. |
| **HTML Sanitization & Input Validation** | **VERIFIED / PASS** | `DOMPurify`, sandboxed iframe (`script-src 'none'`), remote image blocking, CRLF & Gmail sender operator-injection rejection. |
| **Live Google OAuth & Gmail Workflows** | **NEEDS MANUAL VERIFICATION** | Verified in source code and mocked integration tests; live Google consent screen, token refresh, and Gmail API send/thread grouping require a real Google account in the target environment. |
| **Backend `uuid` Dependency Advisories** | **ACCEPTED RISK** | 4 Moderate `uuid <11.1.1` via `googleapis@137.1.0` (`GHSA-w5hq-g745-h8pq`); non-exploitable in AuraMail. |

---

## 5. Automated Test & Build Results (Observed)
- **Backend Unit Tests (`cd backend; npm test`)**: **58 passed, 0 failed** (includes 3 new `deploymentConfig.test.ts` tests).
- **Backend Integration Tests (`cd backend; npm run test:integration`)**: **45 passed, 0 failed** (22 suites).
- **Frontend Tests (`cd frontend; npm test`)**: **36 passed, 0 failed** (9 files).
- **TypeScript (`npx tsc --noEmit`)**: Backend **0 errors**, Frontend **0 errors**.
- **Production Builds (`npm run build`)**: Backend **passed**, Frontend **passed (`1508 modules`)**.
- **Dependency Audits (`npm audit --omit=dev`)**: Frontend **0 vulnerabilities**; Backend **4 Moderate** (`uuid <11.1.1` via `googleapis@137.1.0`).

---

## 6. Secret Rotation & Recovery Procedures
- **Rotating `SESSION_SECRET`**: Replace `SESSION_SECRET` with a new 32-byte hex value and restart the backend. All existing `auramail_sid` cookies immediately become invalid (`401`), forcing clean re-initialization.
- **Rotating or Losing `TOKEN_ENCRYPTION_KEY`**:
  - If `TOKEN_ENCRYPTION_KEY` is lost, existing `backend/.sessions.enc.json` records cannot be decrypted (`TokenEncryptionError`).
  - **Recovery**: Stop the backend, remove `backend/.sessions.enc.json`, configure the new `TOKEN_ENCRYPTION_KEY`, restart the backend, and have users re-connect via Google OAuth.

---

## 7. Manual Live OAuth & Gmail Verification Checklist (Run in Target Environment)
1. **Production Startup**: Start backend with `NODE_ENV=production` and all mandatory env vars; confirm `/api/health` returns `200 {"status":"ok",...}` and `Strict-Transport-Security` header is present over HTTPS.
2. **OAuth Login & Cookie**: Click **Connect** in Sidebar → approve Google OAuth consent → confirm redirect to `${FRONTEND_URL}?auth=success`, `auramail_sid` has `HttpOnly; Secure; SameSite=Lax`, and `backend/.sessions.enc.json` contains encrypted envelopes only.
3. **Live Gmail Workflows**:
   - Verify Inbox, Sent, Search, Sender filter, and Email Detail rendering (HTML + remote image block/opt-in).
   - Compose a new email → verify confirmation modal → send → confirm delivery in Gmail.
   - Reply to an existing Gmail email → confirm delivery and **verify Gmail groups the reply in the original thread**.
4. **AI Consent**: Verify Cloud AI privacy notice appears when `GEMINI_API_KEY` is set; test **Local Mode Only**, **Allow Cloud AI**, and **Revoke**.
5. **Logout & Restart**: Click Disconnect/Logout → verify `Mock Mode` returns and `backend/.sessions.enc.json` removes the session's token entry.

---

## 8. Deployment Blockers, Rollback & Final Recommendation
- **Deployment Blockers for Public Multi-Tenant Scale**: In-memory rate limiters, `oauthStates`, `aiConsentStore`, and local file `backend/.sessions.enc.json` restrict AuraMail to a **single backend instance**.
- **Rollback Guidance**: Keep the previous `backend/dist` and `frontend/dist` artifacts; if a deployment fails, restore the previous build artifacts and `.env` without deleting `backend/.sessions.enc.json` (unless `TOKEN_ENCRYPTION_KEY` changed).
- **Final Recommendation**: **Ready for controlled private deployment** (single-instance behind HTTPS with production environment variables configured). Complete the Manual Live OAuth & Gmail Verification Checklist above before opening to trusted users.
