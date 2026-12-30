# AuraMail — Phase 8.9: Production Deployment Execution & Live Acceptance Report

> [!IMPORTANT]
> **Environment Boundary**: This phase was executed in the local workspace (`C:\Users\vihar\Music\Projects\Email_hiring`). No external cloud hosting account, public domain, TLS certificate, or user-authorized Google account was provided. Per Phase 8.9 rules, no paid hosting was created, no public deployment was performed, and no real Google account was accessed. All live OAuth and Gmail workflows are therefore marked **NEEDS MANUAL VERIFICATION**.

---

## A. Deployment Summary & Platform Assessment

- **Recommended Hosting Platform (Private Single-Instance)**: A single private VM / VPS (or local private Docker/Node host) running **Caddy or Nginx** as a TLS reverse proxy in front of `node backend/dist/index.js` (`:5000`), serving `frontend/dist` at `/` and proxying `/api/*` to `127.0.0.1:5000`.
- **Private Access Restriction**: Restrict ingress via VPN / Tailscale, SSH tunnel, or reverse-proxy IP allowlist (`TRUST_PROXY=true` only for the trusted proxy).
- **Deployment Type**: Single-instance, same-origin HTTPS.
- **Private / Public Access Status**: Private only (not deployed publicly).
- **HTTPS Status**: **NEEDS MANUAL VERIFICATION** on target host (HSTS `max-age=31536000; includeSubDomains` and `Secure` cookies activate automatically when `NODE_ENV=production` and TLS is terminated at the reverse proxy).
- **Frontend & Backend Origins**: Same-origin `https://<your-private-domain>` (`FRONTEND_URL` and `CORS_ORIGINS` set to this single origin).
- **Production Configuration**: `NODE_ENV=production` enforces `validateProductionConfig()` at startup (`SESSION_SECRET` `>=16` chars, 32-byte `TOKEN_ENCRYPTION_KEY`, valid HTTPS `FRONTEND_URL`).
- **Persistent Storage Configuration**: `backend/.sessions.enc.json` (`0600` file mode, AES-256-GCM encrypted, atomic temp-file-rename writes).

---

## B. OAuth Verification

| # | OAuth Verification Item | Automated / Source Status | Live Environment Status |
| :--- | :--- | :--- | :--- |
| 1 | OAuth login initiation (`/api/auth/google/url`) | **PASS** (mocked/integration) | **NEEDS MANUAL VERIFICATION** |
| 2 | Correct Google consent screen | **NOT APPLICABLE** (external UI) | **NEEDS MANUAL VERIFICATION** |
| 3 | OAuth callback (`/api/auth/google/callback`) | **PASS** (state/code checks) | **NEEDS MANUAL VERIFICATION** |
| 4 | State validation (32-byte random, single-use, 10m TTL) | **PASS** | **NEEDS MANUAL VERIFICATION** |
| 5 | Session binding (`entry.sessionId === reqSessionId`) | **PASS** | **NEEDS MANUAL VERIFICATION** |
| 6 | Session rotation after callback (`createNewSessionId`) | **PASS** (source verified) | **NEEDS MANUAL VERIFICATION** |
| 7 | Secure cookie issuance (`HttpOnly; SameSite=Lax; Secure`) | **PASS** | **NEEDS MANUAL VERIFICATION** |
| 8 | Successful Gmail authorization | **PASS** (mocked) | **NEEDS MANUAL VERIFICATION** |
| 9 | Encrypted token persistence (`backend/.sessions.enc.json`) | **PASS** (AES-256-GCM tested) | **NEEDS MANUAL VERIFICATION** |
| 10 | Token refresh (`client.on('tokens', ...)`) | **VERIFIED** (source) | **NEEDS MANUAL VERIFICATION** |
| 11 | App restart with persisted credentials | **PASS** (store persistence tested) | **NEEDS MANUAL VERIFICATION** |
| 12 | Invalid or expired session rejection (`401`) | **PASS** | **NEEDS MANUAL VERIFICATION** |
| 13 | Logout (`/api/auth/logout`) | **PASS** | **NEEDS MANUAL VERIFICATION** |
| 14 | Best-effort Google token revocation | **PASS** (mocked) | **NEEDS MANUAL VERIFICATION** |
| 15 | Local session and token cleanup | **PASS** | **NEEDS MANUAL VERIFICATION** |

---

## C. Gmail Functional Results

| Workflow | Automated / Mocked Status | Live Gmail Status |
| :--- | :--- | :--- |
| Inbox & Sent loading | **PASS** (Mock + mocked Gmail) | **NEEDS MANUAL VERIFICATION** |
| Email reading & HTML sanitization (`DOMPurify` + iframe CSP) | **PASS** | **NEEDS MANUAL VERIFICATION** |
| Remote image blocking & per-email opt-in | **PASS** | **NEEDS MANUAL VERIFICATION** |
| Search & sender filtering (incl. operator-injection block) | **PASS** | **NEEDS MANUAL VERIFICATION** |
| Compose & explicit send confirmation | **PASS** | **NEEDS MANUAL VERIFICATION** |
| Reply & Gmail `threadId` continuity | **PASS** (`threadId` forwarded) | **NEEDS MANUAL VERIFICATION** |

---

## D. AI Privacy and Behavior
- **Cloud AI Consent (`POST /api/ai/consent`)**: **PASS** — stored server-side per session (`aiConsentStore`), defaults to `false`, cleared on logout/rotation; `req.body.cloudConsent` is ignored.
- **Local Fallback (`parsePromptWithRules`)**: **PASS** — operates when consent is absent/revoked or `GEMINI_API_KEY` is unset.
- **Prompt Isolation & Zod Validation**: **PASS** — native `systemInstruction`, `<UNTRUSTED_EMAIL_DATA>` delimiters, strict `.strict()` Zod schema allowlist.
- **Send Safeguards**: **PASS** — AI cannot send emails autonomously (`send_email` excluded; `draft_email`/`reply_email` stage into `ComposeModal` requiring user confirmation).
- **Live Gemini API Inference**: **NEEDS MANUAL VERIFICATION** (requires live `GEMINI_API_KEY` + user consent).

---

## E. Persistence and Recovery
- **Encrypted Token Persistence**: **PASS** — `EncryptedTokenStore` uses atomic `writeFileSync(tmp)` + `renameSync`, in-process write serialization, and throws `TokenEncryptionError` on corruption without plaintext fallback.
- **Session Expiration**: **PASS** — server-enforced `expiresAt` (7 days) inside HMAC-SHA256 signed `auramail_sid`.
- **Restart Behavior**: Encrypted tokens in `backend/.sessions.enc.json` persist across restarts; in-memory `aiConsentStore`, `oauthStates`, and rate-limit counters reset on restart (consent defaults safely to `false`).
- **Recovery**: If `TOKEN_ENCRYPTION_KEY` is lost or `.sessions.enc.json` is corrupted, stop the backend, remove `.sessions.enc.json`, set a valid key, restart, and reconnect Gmail via OAuth.

---

## F. Automated Verification Results (Observed in Phase 8.9)
- **Backend Unit Tests (`cd backend; npm test`)**: **58 passed, 0 failed** (exit `0`).
- **Backend Integration Tests (`cd backend; npm run test:integration`)**: **45 passed, 0 failed** (exit `0`).
- **Frontend Tests (`cd frontend; npm test`)**: **36 passed, 0 failed** across 9 files (exit `0`).
- **TypeScript (`npx tsc --noEmit`)**: Backend **exit `0`**, Frontend **exit `0`**.
- **Production Builds (`npm run build`)**: Backend **exit `0`**, Frontend **exit `0` (`1508 modules`)**.
- **Dependency Audits (`npm audit --omit=dev`)**: Frontend **0 vulnerabilities**; Backend **4 Moderate** (`uuid <11.1.1` via `googleapis@137.1.0`).

---

## G. Known Risks
1. **4 Moderate `uuid` Advisories (`ACCEPTED RISK`)**: Inherited via `googleapis@137.1.0` → `googleapis-common@7.2.0` → `gaxios@6.7.1` → `uuid@<11.1.1` (`GHSA-w5hq-g745-h8pq`). Not practically exploitable in AuraMail; resolving requires a breaking upgrade to `googleapis@191.0.0`.
2. **Single-Instance Deployment Restriction**: In-memory `aiConsentStore`, `oauthStates`, `express-rate-limit`, and local `backend/.sessions.enc.json` do not support multi-instance horizontal scaling.
3. **Unverified Live External Services**: Real Google OAuth consent, live token refresh, live Gmail thread continuity, and live HTTPS reverse-proxy termination require manual execution in the target host environment.

---

## H. Final Status & User Action Required
- **Source Code, Security Controls & Build Artifacts**: **VERIFIED / PASS**
- **Automated Unit, Integration & Full-Stack Regression**: **PASS**
- **Target Private Deployment & Live OAuth/Gmail Acceptance**: **NEEDS MANUAL VERIFICATION**

### Exact Steps for User to Complete Live Acceptance
1. Provision a private HTTPS host/reverse proxy serving `frontend/dist` at `/` and proxying `/api/*` to `node backend/dist/index.js`.
2. Configure `.env` with `NODE_ENV=production`, `FRONTEND_URL`, `CORS_ORIGINS`, `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REDIRECT_URI`, `TRUST_PROXY=true` (and optional `GEMINI_API_KEY`).
3. Start the backend (`cd backend && npm start`) and execute the **Manual Verification Checklist** in [phase_8_8_controlled_deployment_report.md](file:///c:/Users/vihar/Music/Projects/Email_hiring/phase_8_8_controlled_deployment_report.md) using an authorized test Google account.
