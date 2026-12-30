# AuraMail Phase 8.15 — Render Free-Tier Deployment Preparation Report

**Date:** 2026-12-30  
**Workspace:** `C:\Users\vihar\Music\Projects\Email_hiring`  
**Final Classification:** `PREPARED WITH FREE-TIER LIMITATIONS`

---

## 1. Executive Summary

AuraMail has been audited and minimally updated for monolithic deployment on **Render Free Web Service** (Node.js runtime serving both the Express API and the compiled React SPA from `frontend/dist` on a single HTTPS origin).

### Minimal Compatibility Changes Applied
1. **`backend/src/index.ts` (`resolveBindHost`)**: Updated host resolution so that when `RENDER` or `RENDER_SERVICE_ID` is present in the environment (and `HOST` is not explicitly overridden), the server binds to `0.0.0.0` instead of `127.0.0.1`, matching Render's port-binding requirement while preserving `127.0.0.1` as the local default.
2. **`package.json` (`build:all`)**: Updated `"build:all"` to `"npm install --include=dev --prefix backend && npm install --include=dev --prefix frontend && npm run build:frontend && npm run build:backend"` so that build-time devDependencies (`vite`, `tailwindcss`, `tsc`, `@types/*`) are installed even when `NODE_ENV=production` is set during Render's build phase.
3. **`backend/src/__tests__/deploymentConfig.test.ts`**: Added an assertion verifying `resolveBindHost()` returns `'0.0.0.0'` when `RENDER='true'` is set.
4. **`AURAMAIL_RENDER_DEPLOYMENT_GUIDE.md`**: Created a step-by-step Render Free Web Service deployment guide.

All existing security controls (HMAC-signed HttpOnly session cookies, AES-256-GCM encrypted token storage, OAuth `state` CSRF validation, Helmet, CORS allowlist, rate limiting, DOMPurify/iframe sandboxing, server-side Cloud AI consent, and human-in-the-loop send confirmation) remain intact.

---

## 2. Render Compatibility Audit

| Component / Area | Status | Notes |
| --- | --- | --- |
| **Monorepo Root & Scripts** | Compatible | Root `package.json` defines `build:all` and `start` (`npm start --prefix backend`). |
| **PORT & HOST Binding** | Compatible | `backend/src/index.ts` reads `process.env.PORT` (Render-injected) and `resolveBindHost()` now resolves `0.0.0.0` on Render (`RENDER` / `RENDER_SERVICE_ID`). |
| **Frontend Static Serving** | Compatible | When `NODE_ENV=production`, Express serves `frontend/dist` and falls back to `index.html` for non-API routes, keeping frontend and `/api/*` same-origin. |
| **Health Check (`/api/health`)** | Compatible | Exposed at `GET /api/health` returning HTTP `200`. |
| **Production Env Validation** | Compatible | `validateProductionConfig()` fails fast on startup if `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `FRONTEND_URL`, `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, or `GMAIL_REDIRECT_URI` are missing or invalid. |
| **Session Cookies & `TRUST_PROXY`** | Compatible | Behind Render's TLS reverse proxy, `TRUST_PROXY=1` enables accurate client IP extraction for rate limiting and `Secure` cookie handling over HTTPS (`SameSite=Lax`, `HttpOnly`). |
| **OAuth Callback & Origins** | Compatible | `GMAIL_REDIRECT_URI`, `FRONTEND_URL`, and `CORS_ORIGINS` must match the assigned `https://<service>.onrender.com` URL. |
| **Storage & In-Memory State** | Free-Tier Limitation | See Section 5 below. |

---

## 3. Exact Render Service Configuration

- **Root Directory:** Repository root (`/`)
- **Runtime:** `Node`
- **Instance Type:** `Free`
- **Build Command:** `npm run build:all`
- **Start Command:** `npm start`
- **Health Check Path:** `/api/health`

---

## 4. Environment Variable Checklist

### Required (Must Be Set in Render Environment)
| Variable | Purpose / Expected Value |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` (optional if relying on automatic `RENDER` detection, recommended explicit) |
| `TRUST_PROXY` | `1` (single reverse proxy hop in front of Express on Render) |
| `FRONTEND_URL` | `https://<your-render-service>.onrender.com` (no trailing slash) |
| `CORS_ORIGINS` | `https://<your-render-service>.onrender.com` |
| `SESSION_SECRET` | High-entropy random secret (at least 32 characters; never commit or expose) |
| `TOKEN_ENCRYPTION_KEY` | 64-character hex string (32-byte AES-256-GCM key; never commit or expose) |
| `GMAIL_CLIENT_ID` | Google Cloud OAuth 2.0 Web Client ID |
| `GMAIL_CLIENT_SECRET` | Google Cloud OAuth 2.0 Web Client Secret |
| `GMAIL_REDIRECT_URI` | `https://<your-render-service>.onrender.com/api/auth/google/callback` |

### Optional
| Variable | Purpose / Notes |
| --- | --- |
| `GEMINI_API_KEY` | Enables Cloud AI via Gemini REST API when the user explicitly grants session-scoped consent; if omitted, AuraMail runs in Local deterministic fallback mode. |
| `TOKEN_STORE_PATH` | Optional override for encrypted session/token file path. Defaults to `backend/.sessions.enc.json`. On Render Free tier, no persistent disk is attached, so any local path remains ephemeral. |

### Do Not Manually Configure
| Variable | Reason |
| --- | --- |
| `PORT` | Injected automatically by Render at runtime. Do not hardcode it. |

---

## 5. Free-Tier Ephemeral Storage & In-Memory State Limitations

Render Free Web Services **do not support Persistent Disks** and **spin down after ~15 minutes of inactivity**, as well as wiping the container filesystem on every redeploy or restart:

1. **Encrypted Token Store (`backend/.sessions.enc.json`)**: While OAuth tokens remain encrypted at rest with AES-256-GCM (`TOKEN_ENCRYPTION_KEY`), the file resides on an ephemeral filesystem. Any Render spin-down, restart, or redeploy wipes the file, requiring the user to re-authenticate via Google OAuth on the next session.
2. **In-Memory Stores (`aiConsentStore`, `oauthStates`, `express-rate-limit` memory store)**:
   - Cloud AI consent resets on restart/spin-down (fail-safe: user is prompted again before cloud AI calls).
   - Pending OAuth `state` entries are cleared on restart (if a spin-down occurred mid-login, the user simply restarts login).
   - Rate-limit counters reset on restart.
3. **Single-Instance Constraint**: AuraMail must run as a single instance/replica only (Render Free runs 1 instance).
4. **Cold-Start Latency**: After 15 minutes of inactivity, the first request to a spun-down Free service will experience a cold-start delay (typically 30–60 seconds).

*Note:* Upgrading to a paid Render plan with a Persistent Disk mounted (e.g., `/data`) and setting `TOKEN_STORE_PATH=/data/.sessions.enc.json` resolves token persistence across restarts without code changes.

---

## 6. Google Cloud OAuth Setup Instructions

After creating the Render Web Service and obtaining its `https://<your-render-service>.onrender.com` URL:

1. Open **Google Cloud Console → APIs & Services → Credentials** for your OAuth 2.0 Web Client.
2. Under **Authorized JavaScript origins**, add:
   - `https://<your-render-service>.onrender.com`
3. Under **Authorized redirect URIs**, add:
   - `https://<your-render-service>.onrender.com/api/auth/google/callback`
4. Save changes (allow a few minutes for propagation) before testing live Gmail OAuth login.

---

## 7. Automated Verification Results

All automated checks were executed after the final Phase 8.15 edits:

| Check | Command | Result |
| --- | --- | --- |
| **Backend Unit Tests** | `cd backend; npm test` | **61 passed, 0 failed** (26 suites) |
| **Backend Integration Tests** | `cd backend; npm run test:integration` | **48 passed, 0 failed** (7 suites) |
| **Backend TypeScript Check** | `cd backend; npx tsc --noEmit` | **Passed** (exit code `0`) |
| **Backend Production Build** | `cd backend; npm run build` | **Passed** (exit code `0`) |
| **Frontend Automated Tests** | `cd frontend; npm test` | **36 passed, 0 failed** (9 test files) |
| **Frontend TypeScript Check** | `cd frontend; npx tsc --noEmit` | **Passed** (exit code `0`) |
| **Frontend Production Build** | `cd frontend; npm run build` | **Passed** (exit code `0`, `vite build` output in `frontend/dist`) |

---

## 8. Remaining Manual Steps (Not Executed Automatically)

1. Push the Phase 8.15 changes (`package.json`, `backend/src/index.ts`, `backend/src/__tests__/deploymentConfig.test.ts`, `AURAMAIL_RENDER_DEPLOYMENT_GUIDE.md`, `phase_8_15_render_deployment_preparation_report.md`) to GitHub when ready.
2. Create the Render Free Web Service connected to the repository using the settings in Section 3 and environment variables in Section 4.
3. Update Google Cloud Console Authorized JavaScript origins and Authorized redirect URIs with the assigned Render HTTPS domain.
4. Verify `/api/health`, Google OAuth login, Inbox/Sent/Search/Compose/Reply, and AI consent live on the deployed Render URL.

---

## 9. Final Classification

**`PREPARED WITH FREE-TIER LIMITATIONS`**

AuraMail is ready for monolithic deployment on Render Free Web Service with all security controls preserved and all automated tests/builds passing, subject to Render Free's ephemeral filesystem (OAuth re-login required after ~15m inactivity spin-down or redeploy) and single-instance cold-start behavior.
