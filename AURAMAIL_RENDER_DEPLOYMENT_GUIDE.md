# AuraMail — Render Free-Tier Deployment Guide

This guide explains how to deploy **AuraMail** as a single monolithic Node.js Web Service on **Render's Free Tier**.

---

## 1. Render Service Configuration
In **Render Dashboard → New → Web Service**:
- **Repository**: Connect your GitHub repository.
- **Root Directory**: `/` *(repository root)*
- **Runtime**: `Node`
- **Build Command**: `npm run build:all`
- **Start Command**: `npm start`
- **Health Check Path**: `/api/health`
- **Instance Type**: `Free` (1 instance)

---

## 2. Environment Variables Checklist
Add these in **Render → Environment** (never commit secrets to Git):

| Variable | Status | Value Guidance |
| :--- | :--- | :--- |
| `NODE_ENV` | **Required** | `production` |
| `HOST` | **Recommended** | `0.0.0.0` *(auto-detected when `RENDER=true`, setting explicitly is recommended)* |
| `PORT` | **Do NOT set** | Provided automatically by Render at runtime |
| `TRUST_PROXY` | **Required** | `true` *(behind Render's TLS reverse proxy)* |
| `FRONTEND_URL` | **Required** | `https://<your-service>.onrender.com` *(single origin, no trailing slash or path)* |
| `CORS_ORIGINS` | **Required** | `https://<your-service>.onrender.com` |
| `SESSION_SECRET` | **Required** | 32-byte random hex string |
| `TOKEN_ENCRYPTION_KEY` | **Required** | 32-byte random hex or 44-char base64 key |
| `TOKEN_STORE_PATH` | **Optional / Omit** | Omit on Render Free (defaults to `backend/.sessions.enc.json` on ephemeral disk) |
| `GMAIL_CLIENT_ID` | **Required** (Gmail) | Google OAuth 2.0 Web Client ID |
| `GMAIL_CLIENT_SECRET` | **Required** (Gmail) | Google OAuth 2.0 Client Secret |
| `GMAIL_REDIRECT_URI` | **Required** (Gmail) | `https://<your-service>.onrender.com/api/auth/google/callback` |
| `GEMINI_API_KEY` | **Optional** | Google Gemini API key (omit for local rule-based fallback only) |

---

## 3. Google Cloud OAuth Setup
1. Open **Google Cloud Console → APIs & Services → Credentials** and select your OAuth 2.0 Web Client.
2. Under **Authorized JavaScript origins**, add:
   `https://<your-service>.onrender.com`
3. Under **Authorized redirect URIs**, add:
   `https://<your-service>.onrender.com/api/auth/google/callback`
4. Save changes.

---

## 4. Free-Tier Storage & Spin-Down Limitations
- **Ephemeral Filesystem**: Render Free Web Services do **not** include persistent disks and spin down after ~15 minutes of inactivity.
- **Impact**: `backend/.sessions.enc.json` (encrypted OAuth tokens), in-memory `aiConsentStore`, `oauthStates`, and rate-limit counters are wiped on spin-down, restart, or redeploy.
- **User Behavior**: After a spin-down or redeploy, Mock Mode remains immediately available and Gmail users simply click **Connect** to re-authenticate via Google OAuth. Cloud AI consent resets safely to `false`.

---

## 5. Post-Deployment Verification
1. Open `https://<your-service>.onrender.com/api/health` → confirm `200 {"status":"ok",...}` and `Strict-Transport-Security`.
2. Open `https://<your-service>.onrender.com` → confirm UI loads with zero console errors.
3. Click **Connect** → complete Google OAuth → test Inbox, Sent, Search, self-send + Reply thread continuity, Cloud AI consent, and Disconnect/Logout.
