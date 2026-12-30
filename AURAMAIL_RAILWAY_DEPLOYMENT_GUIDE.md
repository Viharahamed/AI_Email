# AuraMail — Railway Cloud Deployment Guide

This guide explains how to deploy **AuraMail** to **Railway** as a single Node.js web service with a persistent volume for AES-256-GCM encrypted OAuth tokens.

---

## 1. Architecture on Railway
- **Single Service (`node backend/dist/index.js`)**: Serves `frontend/dist/` at `/` and `/api/*` from the same Railway HTTPS origin (`https://<your-app>.up.railway.app`).
- **Persistent Volume (`/data`)**: Stores `backend/.sessions.enc.json` at `/data/.sessions.enc.json` (`TOKEN_STORE_PATH=/data/.sessions.enc.json`) so encrypted OAuth sessions survive redeployments.
- **Single Replica Only**: Keep **1 active replica** (no horizontal scaling) because `aiConsentStore`, `oauthStates`, and `express-rate-limit` use in-process memory.

---

## 2. Step-by-Step Railway Setup

### Step 1–3: Create Project & Configure Build/Start Commands
1. Create a new Railway project and connect your GitHub repository.
2. Keep the **Root Directory** as `/` (monorepo root).
3. In **Service Settings → Build & Deploy**:
   - **Build Command**: `npm run build:all`
   - **Start Command**: `npm start`
   - **Healthcheck Path**: `/api/health`
   - **Replicas**: `1`

*(Note: Railway Volumes are not mounted at build time; `npm run build:all` only builds `frontend/dist` and `backend/dist`.)*

### Step 4: Add a Persistent Volume
1. In your Railway service, click **+ New → Volume** (or **Settings → Volumes → Add Volume**).
2. Set the **Mount Path** to:
   `/data`

### Step 5: Generate a Public Domain
1. Under **Settings → Networking → Public Networking**, click **Generate Domain**.
2. Copy the generated HTTPS URL (e.g., `https://<your-service>.up.railway.app`).

### Step 6: Configure Service Environment Variables
In **Variables**, set (never commit secrets to Git):

| Variable | Value |
| :--- | :--- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `TRUST_PROXY` | `true` |
| `TOKEN_STORE_PATH` | `/data/.sessions.enc.json` |
| `FRONTEND_URL` | `https://<your-service>.up.railway.app` |
| `CORS_ORIGINS` | `https://<your-service>.up.railway.app` |
| `SESSION_SECRET` | 32-byte random hex string |
| `TOKEN_ENCRYPTION_KEY` | 32-byte random hex/base64 key |
| `GMAIL_CLIENT_ID` | Your Google OAuth Client ID |
| `GMAIL_CLIENT_SECRET` | Your Google OAuth Client Secret |
| `GMAIL_REDIRECT_URI` | `https://<your-service>.up.railway.app/api/auth/google/callback` |
| `GEMINI_API_KEY` | *(Optional)* Your Gemini API key |

*(Note: `PORT` is injected automatically by Railway—do not hardcode it.)*

### Step 7–8: Configure Google Cloud OAuth
1. Open **Google Cloud Console → APIs & Services → Credentials** and select your OAuth 2.0 Web Client.
2. Under **Authorized JavaScript origins**, add:
   `https://<your-service>.up.railway.app`
3. Under **Authorized redirect URIs**, add:
   `https://<your-service>.up.railway.app/api/auth/google/callback`
4. Save changes.

### Step 9–10: Deploy & Verify
1. Trigger a deploy on Railway and inspect startup logs:
   - `[AI Mail Backend] Server running on http://0.0.0.0:<PORT>`
   - `[AI Mail Backend] OAuth Client ID loaded: YES`
   - `[AI Mail Backend] Token encryption key configured: YES`
   - `[AI Mail Backend] Custom TOKEN_STORE_PATH configured: YES`
2. Verify `/api/health` returns `200 {"status":"ok",...}` with `Strict-Transport-Security` and `X-Content-Type-Options: nosniff`.
3. Open `https://<your-service>.up.railway.app`, connect Gmail via OAuth, and verify Inbox, Sent, Search, self-send, Reply thread continuity, Cloud AI consent, and persistence across a Railway redeploy.

---

## 3. Rollback & Redeploy Behavior
- **Redeploys**: Encrypted OAuth tokens in `/data/.sessions.enc.json` persist across redeploys; in-memory `aiConsentStore` and rate-limit counters reset cleanly (AI consent defaults to `false`).
- **Rollback**: Use Railway's **Deployments → Rollback** to revert to the previous working deployment without deleting the `/data` volume.
