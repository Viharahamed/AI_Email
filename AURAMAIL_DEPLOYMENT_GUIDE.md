# AuraMail — Deployment Guide

This guide covers deploying **AuraMail** in a controlled, single-instance private production environment.

---

## 1. Recommended Deployment Architecture
- **Topology**: Single-instance, same-origin HTTPS behind a TLS reverse proxy (Caddy, Nginx, or Cloudflare Tunnel/ALB).
  - **Static Frontend**: Serve `frontend/dist/` at `/`.
  - **Backend API**: Run `node backend/dist/index.js` on `127.0.0.1:5000` and proxy `/api/*` to `http://127.0.0.1:5000`.
- **Why Same-Origin**:
  - The frontend calls relative `/api/*` routes (`frontend/src/services/api.ts`).
  - Session cookies (`auramail_sid`) use `HttpOnly; SameSite=Lax; Secure` (`backend/src/middleware/authMiddleware.ts`), which requires same-origin or same-site HTTPS.
- **Single-Instance Constraint**:
  - `aiConsentStore`, `oauthStates`, and `express-rate-limit` use in-process memory, and `EncryptedTokenStore` writes to local `backend/.sessions.enc.json`. Do **not** run multiple backend instances against this codebase without migrating those stores to a shared backend (e.g., Redis/database).

---

## 2. Required Environment Variables
Create `.env` (in root or `backend/.env`; never commit `.env` to Git). Generate two 32-byte hex keys via:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

| Variable | Required | Value Guidance |
| :--- | :--- | :--- |
| `NODE_ENV` | **Yes** | `production` |
| `PORT` | Optional | `5000` (default) |
| `FRONTEND_URL` | **Yes** | Single HTTPS origin, e.g. `https://mail.example.com` (no path, query, or credentials) |
| `CORS_ORIGINS` | Recommended | Comma-separated allowed origins, e.g. `https://mail.example.com` |
| `SESSION_SECRET` | **Yes** | Random 32-byte hex string (`>= 16` chars required) |
| `TOKEN_ENCRYPTION_KEY` | **Yes** | Random 32-byte key (64 hex chars or 44-char base64) |
| `GMAIL_CLIENT_ID` | **Yes** (Gmail) | Google Cloud OAuth 2.0 Web Client ID |
| `GMAIL_CLIENT_SECRET` | **Yes** (Gmail) | Google Cloud OAuth 2.0 Client Secret (backend-only) |
| `GMAIL_REDIRECT_URI` | **Yes** (Gmail) | `https://mail.example.com/api/auth/google/callback` |
| `GEMINI_API_KEY` | Optional | Google Gemini API key (omit for local rule-based fallback only) |
| `TRUST_PROXY` | Behind Proxy | `true` when behind a trusted TLS reverse proxy |
| `RATE_LIMIT_GLOBAL_MAX`, `RATE_LIMIT_AUTH_MAX`, `RATE_LIMIT_AI_MAX`, `RATE_LIMIT_MAIL_MAX` | Optional | 15-minute window limits (defaults: `500`, `40`, `40`, `200`) |

---

## 3. Google OAuth Configuration
1. In **Google Cloud Console → APIs & Services → Credentials**, select your OAuth 2.0 Web Client.
2. Add your exact production callback URI under **Authorized redirect URIs**:
   `https://<your-domain>/api/auth/google/callback`
3. Add `https://<your-domain>` under **Authorized JavaScript origins** (if prompted).
4. Ensure `GMAIL_REDIRECT_URI` in `.env` matches character-for-character.

---

## 4. HTTPS & Reverse Proxy Setup
- Terminate TLS at your reverse proxy (Caddy/Nginx) and forward `X-Forwarded-Proto: https` and `X-Forwarded-For` to `127.0.0.1:5000`.
- Set `TRUST_PROXY=true` in `.env` so Express reads the proxy-provided client IP (`req.ip`) and protocol (`req.secure`) without trusting arbitrary client headers directly.
- With `NODE_ENV=production`, Helmet automatically enables `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
- Restrict access to authorized users via VPN/Tailscale, IP allowlist, or reverse-proxy authentication.

---

## 5. Building & Starting Services
```bash
# 1. Build Backend
cd backend
npm ci --omit=dev
npm run build

# 2. Build Frontend
cd ../frontend
npm ci
npm run build
```
Serve `frontend/dist/` from your web server/reverse proxy, and start the backend under a process supervisor (`systemd`, `pm2`, or Docker):
```bash
cd backend
npm start
```
Verify startup logs show:
- `[AI Mail Backend] Server running on port 5000`
- `[AI Mail Backend] OAuth Client ID loaded: YES`
- `[AI Mail Backend] Token encryption key configured: YES`

---

## 6. Encrypted Token Persistence & Backups
- OAuth tokens are stored encrypted (AES-256-GCM) in `backend/.sessions.enc.json` (`0600` permissions) using atomic temp-file-rename writes.
- **Backup**: Back up `.env` (securely, encrypted) and `backend/.sessions.enc.json` together—`backend/.sessions.enc.json` can only be decrypted with the matching `TOKEN_ENCRYPTION_KEY`.
- **Restore**: Restore both `.env` and `backend/.sessions.enc.json` (`chmod 600 backend/.sessions.enc.json`) before starting the backend.
- **Key Loss Recovery**: If `TOKEN_ENCRYPTION_KEY` is lost, stop the backend, delete `backend/.sessions.enc.json`, set a new `TOKEN_ENCRYPTION_KEY`, restart, and have users reconnect via Google OAuth.

---

## 7. Post-Deployment Verification
1. **Health Check**:
   ```bash
   curl -i https://<your-domain>/api/health
   ```
   Confirm `200 OK`, `{"status":"ok",...}`, `Strict-Transport-Security`, and `X-Content-Type-Options: nosniff`.
2. **OAuth Verification**: Click **Connect** in AuraMail → complete Google consent → verify redirect to `https://<your-domain>?auth=success`, `auramail_sid` cookie (`HttpOnly; Secure; SameSite=Lax`), and persistence across page refresh and backend restart.
3. **Gmail Workflow Verification**:
   - Verify Inbox and Sent load real Gmail data.
   - Test Search, Unread toggle, Sender filter, and **Clear All**.
   - Send a controlled test email **to your own Gmail address** (confirming the confirmation modal and that it appears in both Sent and Inbox).
   - Reply to that test email and confirm thread continuity in Gmail.
   - Test Cloud AI consent (**Local Mode Only**, **Allow Cloud AI**, **Revoke**) and Disconnect/Logout.

---

## 8. Rollback Procedure
1. Keep the previous `backend/dist/` and `frontend/dist/` directories before deploying updates.
2. Stop the backend process, restore the previous `backend/dist/` and `frontend/dist/` (and previous `.env` if changed), and restart the backend.
3. Do **not** delete `backend/.sessions.enc.json` during rollback unless `TOKEN_ENCRYPTION_KEY` changed.
