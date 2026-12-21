# Sendora — Production Deployment & Operations Guide

> **Tagline:** *Send Smarter. Reach Further.*

---

## 1. Pre-Deployment Security & Environment Checklist

Before starting Sendora with `NODE_ENV=production`, `server/src/config/env.ts` enforces strict startup checks (`assertProductionSecurity()`). Ensure all variables in `.env` are properly set:

| Variable | Requirement in Production |
| --- | --- |
| `NODE_ENV` | `production` |
| `APP_NAME` | `Sendora` |
| `APP_TAGLINE` | `Send Smarter. Reach Further.` |
| `APP_BASE_URL` | `https://app.yourdomain.com` (must use `https://`, no `localhost`) |
| `SERVER_BASE_URL` | `https://app.yourdomain.com` (must use `https://`, no `localhost`) |
| `CORS_ORIGINS` | Comma-separated allowed origins (e.g. `https://app.yourdomain.com`) |
| `JWT_SECRET` | Random secret >= 32 characters (`openssl rand -base64 48`) |
| `TOKEN_ENCRYPTION_KEY` | 64-char hex string (`openssl rand -hex 32`) |
| `ADMIN_EMAIL` | Your primary administrator email |
| `ADMIN_PASSWORD` | Strong unique password (never `ChangeMeNow!2026`) |
| `ALLOW_SELF_REGISTRATION` | `true` for open SaaS signups, `false` for invite/admin-only |
| `GOOGLE_CLIENT_ID` | Google Cloud OAuth 2.0 Web Client ID |
| `GOOGLE_CLIENT_SECRET` | Google Cloud OAuth 2.0 Web Client Secret |
| `GOOGLE_REDIRECT_URI` | `https://app.yourdomain.com/api/gmail/oauth/callback` |
| `GMAIL_SENDER_ADDRESS` | Verified sender email address |
| `GMAIL_SENDER_NAME` | Display name in outbound `From:` header |
| `SOCIETY_CONTACT_EMAIL` | Contact/reply email shown in email compliance footer |
| `SOCIETY_CONTACT_ADDRESS` | Physical mailing address required by CAN-SPAM / GDPR |

---

## 2. Domain Authentication (SPF, DKIM, DMARC)

For custom domains on Google Workspace (or external SMTP providers), publish these DNS TXT records and verify them under **Sender & Security → Run DNS Authentication Check**:

- **SPF (`@` TXT):**
  `v=spf1 include:_spf.google.com ~all`
- **DKIM (`google._domainkey` TXT):**
  Generate in Google Workspace Admin Console → *Apps → Google Workspace → Gmail → Authenticate email*.
- **DMARC (`_dmarc` TXT):**
  `v=DMARC1; p=quarantine; rua=mailto:dmarc-reports@yourdomain.com; pct=100; adkim=s; aspf=s`

*(For `@gmail.com` senders via Gmail API, Google signs outbound messages automatically with Gmail's DKIM and SPF.)*

---

## 3. HTTPS & Reverse Proxy Configuration (Caddy / Nginx)

Run Sendora behind a TLS-terminating reverse proxy so `HttpOnly; Secure` cookies and SSE streams work reliably:

### Option A: Caddy (Automatic HTTPS)
```caddyfile
app.yourdomain.com {
  reverse_proxy 127.0.0.1:4000 {
    flush_interval -1
  }
}
```

### Option B: Nginx
```nginx
server {
  listen 443 ssl http2;
  server_name app.yourdomain.com;

  ssl_certificate /etc/letsencrypt/live/app.yourdomain.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/app.yourdomain.com/privkey.pem;

  client_max_body_size 20M;

  location / {
    proxy_pass http://127.0.0.1:4000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_buffering off; # Required for real-time SSE campaign stream
  }
}
```

---

## 4. Build & Run (Single-Platform Deployment Recommended)

Sendora's [Dockerfile](./Dockerfile) compiles **both** the React frontend (`client/dist`) and the Express backend (`server/dist`) into one container on port `4000`. Deploying on a single platform gives you same-origin `SameSite=Lax` cookies, live SSE progress streams, and persistent SQLite storage with zero CORS issues.

### Option A: Railway (Single Platform — Fastest)
1. In [Railway](https://railway.com/), click **New Project → Deploy from GitHub repo** and select `sriyamini985/Sendora` (`railway.json` + `Dockerfile` are auto-detected).
2. Add a **Volume** mounted at `/app/server/data`.
3. Generate a Railway public domain (`https://<your-app>.up.railway.app`).
4. Set Environment Variables on the service:
   - `NODE_ENV=production`
   - `SQLITE_DB_PATH=/app/server/data/sendora.sqlite`
   - `APP_BASE_URL=https://<your-app>.up.railway.app`
   - `SERVER_BASE_URL=https://<your-app>.up.railway.app`
   - `CORS_ORIGINS=https://<your-app>.up.railway.app`
   - `COOKIE_SAME_SITE=lax`
   - `JWT_SECRET` (random 48+ char string)
   - `TOKEN_ENCRYPTION_KEY` (64 hex chars)
   - `ADMIN_EMAIL` & `ADMIN_PASSWORD` (strong password)
   - `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI=https://<your-app>.up.railway.app/api/gmail/oauth/callback`
   - `GMAIL_SENDER_ADDRESS=brainandspinesociety.bass@gmail.com`, `GMAIL_SENDER_NAME=Sendora`
5. In **Google Cloud Console → OAuth Client**, add `https://<your-app>.up.railway.app` (JavaScript origin) and `https://<your-app>.up.railway.app/api/gmail/oauth/callback` (Redirect URI).

### Option B: Render (Single Platform via `render.yaml`)
1. In [Render](https://render.com/), click **New → Blueprint** and connect `sriyamini985/Sendora` (`render.yaml` provisions the `sendora` Starter web service with a 1 GB persistent disk at `/app/server/data`).
2. Fill in the prompted `sync: false` variables using your Render service URL `https://<your-service>.onrender.com` for `APP_BASE_URL`, `SERVER_BASE_URL`, `CORS_ORIGINS`, and `GOOGLE_REDIRECT_URI=https://<your-service>.onrender.com/api/gmail/oauth/callback`.

### Option C: Split Deployment (Vercel Frontend + Render/Railway Backend)

Because Sendora uses a persistent background email queue, SSE progress streams, and SQLite/PostgreSQL storage, deploy the **frontend (`client/`) on Vercel** and the **backend (`server/`) on Render, Railway, or Fly.io**:

1. **Deploy Backend (`server/`) via `render.yaml` / `Dockerfile`:**
   - Connect your GitHub repository in Render (Blueprint uses `render.yaml`) or Railway (`Dockerfile`).
   - Mount persistent storage at `/app/server/data` (1 GB+).
   - Set environment variables:
     - `NODE_ENV=production`
     - `APP_BASE_URL=https://<your-vercel-app>.vercel.app`
     - `SERVER_BASE_URL=https://<your-backend-domain>`
     - `CORS_ORIGINS=https://<your-vercel-app>.vercel.app`
     - `COOKIE_SAME_SITE=none` (required if frontend and backend are on different domains)
     - `GOOGLE_REDIRECT_URI=https://<your-backend-domain>/api/gmail/oauth/callback`
     - Strong `JWT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
2. **Deploy Frontend on Vercel:**
   - Import `https://github.com/sriyamini985/Sendora.git` in Vercel (root `vercel.json` automatically installs and builds `client/` into `client/dist`).
   - Add Vercel Environment Variable:
     - `VITE_API_BASE_URL=https://<your-backend-domain>`
   - *(Tip: For same-origin cookies without `COOKIE_SAME_SITE=none`, add `{ "source": "/api/:path*", "destination": "https://<your-backend-domain>/api/:path*" }` before the catch-all rewrite in `vercel.json` and leave `VITE_API_BASE_URL` unset.)*
3. **Google Cloud Console Update:**
   - Add `https://<your-backend-domain>/api/gmail/oauth/callback` (and/or Vercel URL if proxied) under **Authorized redirect URIs**, and `https://<your-vercel-app>.vercel.app` under **Authorized JavaScript origins**.

### Docker Compose (Single-Host Self-Hosted)
```bash
docker compose up -d --build
```

### Direct Node.js Deployment
```bash
npm run install:all
npm run build
NODE_ENV=production npm start
```

---

## 5. Database Backups & Recovery

### Automated SQLite Backup
Run the built-in WAL-safe backup script on a cron/scheduled task:
```bash
npm run backup:db --prefix server
```
Backups are saved under `server/data/backups/sendora-backup-<timestamp>.sqlite`.

### Recovery
1. Stop the Sendora server process.
2. Copy the target backup file over `SQLITE_DB_PATH` (removing stale `-wal` / `-shm` files if replacing).
3. Start the Sendora server; `runMigrations()` verifies schema integrity and `emailQueueEngine` resumes any interrupted campaigns cleanly.

---

## 6. Post-Deployment Verification Checklist

1. `GET https://app.yourdomain.com/api/health` returns `{"ok":true,"service":"sendora-bulk-email-platform"}`.
2. Verify HTTPS certificate and `Content-Security-Policy` / `Strict-Transport-Security` headers.
3. Log in or register an account and verify `HttpOnly` cookie is set with `Secure`.
4. Connect sender Gmail in **Sender & Security** and verify `Run DNS Authentication Check`.
5. Upload a test CSV/XLSX contact list and confirm invalid & duplicate detection.
6. Send a test email to an authorized mailbox; verify personalized placeholders, sender identity, and footer **Unsubscribe** link.
7. Click the **Unsubscribe** link in the test email and verify the address appears under **Suppression & Opt-Outs** and is automatically skipped in subsequent campaigns.
8. Launch a small test campaign and export `.xlsx` and `.csv` delivery reports.
