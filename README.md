# Sendora — Bulk Email Automation Platform

> **Send Smarter. Reach Further.**

Production-ready bulk email automation SaaS platform to send personalized HTML email campaigns via Google OAuth 2.0 and the Gmail API, featuring multi-user tenant isolation, spreadsheet & draft-document import, one-click unsubscribe suppression, and exportable delivery reports.

See [DEPLOYMENT.md](./DEPLOYMENT.md) for production deployment, HTTPS reverse proxy, SPF/DKIM/DMARC DNS authentication, and database backup instructions.

---

## Architecture & Technology Stack

- **Frontend:** React 19 + TypeScript + Tailwind CSS v4 (Vite)
- **Backend:** Node.js + Express + TypeScript (`tsx` / `tsc`)
- **Email Delivery:** Official Google `googleapis` (Gmail API v1) with Google OAuth 2.0
- **Spreadsheet Engine:** SheetJS (`xlsx`) supporting `.xlsx`, `.xls`, and `.csv`
- **Database:** SQLite (`node:sqlite` WAL mode) with a clean `DatabaseAdapter` abstraction and `schema.sql` portable to PostgreSQL
- **Validation & Security:** Zod schemas, AES-256-GCM encrypted OAuth tokens at rest, `scrypt` password hashing, `HttpOnly` JWT sessions, CSRF double-submit protection, Helmet headers, rate limiting, and `sanitize-html`

---

## Project Structure

```text
brain-spine-email-automation/
├── .env.example                 # Environment variable template
├── package.json                 # Root workspace orchestration scripts
├── README.md                    # Setup, OAuth, schema & deployment guide
├── server/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/
│       ├── index.ts             # Bootstraps DB, seeds admin & templates, starts queue
│       ├── app.ts               # Express security & API router setup
│       ├── config/env.ts        # Zod-validated environment config
│       ├── db/
│       │   ├── schema.sql       # Portable relational schema (SQLite / PostgreSQL)
│       │   ├── adapter.ts       # DatabaseAdapter interface
│       │   ├── sqliteAdapter.ts # SQLite implementation (node:sqlite)
│       │   ├── postgresAdapter.ts # PostgreSQL migration helper
│       │   └── migrate.ts       # Migration runner
│       ├── middleware/          # Auth, CSRF, rate limiting, error handling
│       ├── routes/              # auth, gmail, recipients, templates, campaigns, reports
│       ├── services/            # crypto, gmail, spreadsheet, template, queue, reports
│       └── tests/               # Node test suite (crypto, spreadsheet, template, queue)
└── client/
    ├── package.json
    ├── vite.config.ts
    └── src/
        ├── api/client.ts        # CSRF-aware API client
        ├── context/AuthContext.tsx
        └── components/          # Dashboard, Recipients, EmailEditor, Campaigns, Reports, Settings
```

---

## Installation Instructions

### 1. Prerequisites
- **Node.js 22+** (tested on Node v24.16.0)
- **npm 10+**
- A Google Cloud project with Gmail API enabled (for live sending)

### 2. Install Dependencies
```bash
npm install
npm run install:all
```

### 3. Configure Environment Variables
Copy `.env.example` to `.env` in the repository root and update secrets:
```bash
cp .env.example .env
```

Generate secure random secrets:
- `JWT_SECRET`: minimum 32 random characters
- `TOKEN_ENCRYPTION_KEY`: 64 hex characters (32 bytes) for AES-256-GCM OAuth token encryption
- `ADMIN_EMAIL` & `ADMIN_PASSWORD`: initial administrator login credentials

---

## Google Cloud OAuth 2.0 Configuration

This system **never simulates email sending**. To connect `brainandspinesociety.bass@gmail.com`:

1. Open [Google Cloud Console](https://console.cloud.google.com/).
2. Create or select a project (e.g., `Brain-Spine-Society-Mailer`).
3. Navigate to **APIs & Services → Library**, search for **Gmail API**, and click **Enable**.
4. Navigate to **APIs & Services → OAuth consent screen**:
   - Choose **External** (or **Internal** if using Google Workspace).
   - App Name: `Brain & Spine Society Email Console`
   - User Support Email & Developer Contact: `brainandspinesociety.bass@gmail.com`
   - Under **Scopes**, add:
     - `https://www.googleapis.com/auth/gmail.send`
     - `https://www.googleapis.com/auth/userinfo.email`
     - `openid`
   - While in Testing mode, add `brainandspinesociety.bass@gmail.com` under **Test users**.
5. Navigate to **APIs & Services → Credentials → Create Credentials → OAuth client ID**:
   - Application type: **Web application**
   - Authorized JavaScript origins: `http://localhost:5173` (and your production domain)
   - Authorized redirect URIs: `http://localhost:4000/api/gmail/oauth/callback` (and `https://your-domain.com/api/gmail/oauth/callback`)
6. Copy the **Client ID** and **Client Secret** into `.env`:
   ```env
   GOOGLE_CLIENT_ID=your-client-id.apps.googleusercontent.com
   GOOGLE_CLIENT_SECRET=your-client-secret
   GOOGLE_REDIRECT_URI=http://localhost:4000/api/gmail/oauth/callback
   GMAIL_SENDER_ADDRESS=brainandspinesociety.bass@gmail.com
   ```
7. Start the application and open **Gmail Settings** to authorize `brainandspinesociety.bass@gmail.com`.

---

## Running in Development

```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:4000`

### Running Automated Tests
```bash
npm test
```

---

## Database Schema & PostgreSQL Migration

Initial development uses SQLite stored at `SQLITE_DB_PATH` (`./data/bss_email_automation.sqlite`).
All queries use standard SQL defined in `server/src/db/schema.sql` across these core tables:
- `admins` — Secretariat user accounts (`scrypt` salted hashes)
- `oauth_connections` — AES-256-GCM encrypted Gmail OAuth access & refresh tokens
- `recipient_lists` & `recipients` — Uploaded spreadsheets, column mappings, validation status, and preserved `raw_data_json`
- `email_templates` — Reusable HTML templates and extracted placeholders
- `campaigns` & `campaign_deliveries` — Persistent queue state with `UNIQUE(campaign_id, recipient_id)` duplicate-send protection

To migrate to PostgreSQL in production:
1. Provision PostgreSQL and apply `server/src/db/schema.sql`.
2. Install `pg` and `@types/pg` inside `server/`.
3. Implement `DatabaseAdapter` using `pg.Pool` and `toPostgresPlaceholders` in `server/src/db/postgresAdapter.ts`.
4. Set `DB_CLIENT=postgres` and `DATABASE_URL` in `.env`.

---

## Production Deployment Instructions

1. Build both backend and frontend bundles:
   ```bash
   npm run build
   ```
2. Set `NODE_ENV=production`, `APP_BASE_URL=https://mailer.brainandspinesociety.org`, `SERVER_BASE_URL=https://mailer.brainandspinesociety.org`, and update `GOOGLE_REDIRECT_URI=https://mailer.brainandspinesociety.org/api/gmail/oauth/callback`.
3. Run the Express server behind a TLS reverse proxy (Nginx / Caddy / Cloud Run):
   ```bash
   npm start
   ```
   In production mode, Express serves `client/dist` alongside `/api/*` endpoints on a single origin with `Secure` cookies.

---

## Delivery Reporting Standard

- **Accepted by Gmail for sending:** Gmail API accepted the individual RFC 2822 message and returned a `messageId`. Gmail's `messages.send` API does not guarantee final inbox placement.
- **Delivery confirmed:** Recorded only when verified delivery confirmation is available.
- **Bounced or rejected:** Recorded when bounce/DSN rejection information is reported.
