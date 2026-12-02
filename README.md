# WCC Member ID Card & QR Code Verification System

Official Member ID Card Management and QR Code Verification Website for **We Can Change (WCC), Bangladesh**.

> **মানুষের জন্য, সমাজের জন্য, পরিবর্তনের জন্য।**

---

## 1. Project Overview

This application allows authorized WCC administrators to manage member records, generate unpredictable QR verification codes, and let anyone verify an official WCC Member ID Card by scanning its QR code.

### Key Features

- **Public QR Verification Page (`/verify/:token`)**
  - Displays organization branding, member photo, full name, member ID, designation, blood group, issue date, expiry date, and real-time verification status (`VERIFIED / ACTIVE`, `INACTIVE`, `EXPIRED`, `INVALID ID`).
  - Strictly protects member privacy: mobile numbers, emails, and internal database IDs are never exposed publicly.
- **Secure Admin Dashboard**
  - Session-based authentication (`express-session` + MongoDB store) with `bcrypt` password hashing and login rate limiting.
  - Real-time member statistics: Total, Active, Inactive, and Expired members.
  - Full member registration with frontend + backend validation, duplicate Member ID / email checks, custom "Other" designation support, and profile photo upload with magic-byte validation.
  - Member directory with search (name, Member ID, mobile), designation & status filters, pagination, activate/deactivate toggle, edit, and delete confirmation.
  - QR code generation, high-resolution PNG download, and token regeneration (which immediately invalidates previous QR codes).

---

## 2. Required Software

- **Node.js** v18 or higher (tested on Node.js v24)
- **npm** v9 or higher
- **MongoDB Atlas** account (or a local MongoDB instance for development)

---

## 3. Installation Instructions

1. Open a terminal in the project root directory.
2. Install dependencies:
   ```bash
   npm install
   ```

---

## 4. MongoDB Atlas Connection Setup

1. Log in to [MongoDB Atlas](https://www.mongodb.com/atlas) and create a free M0 cluster (or select an existing cluster).
2. Under **Database Access**, create a database user with **Read and write to any database** permissions and note the username and password.
3. Under **Network Access**, add your server IP address (or `0.0.0.0/0` for cloud PaaS hosts with dynamic IPs).
4. Under **Database → Connect → Drivers**, copy your MongoDB connection string:
   ```text
   mongodb+srv://<username>:<password>@<cluster-url>/wcc_id_verification?retryWrites=true&w=majority
   ```
5. Replace `<username>`, `<password>`, and `<cluster-url>` with your actual credentials (URL-encode special characters in the password if needed).

---

## 5. Environment Variable Configuration

Copy `.env.example` to `.env` (or edit the existing `.env` file) and set your values:

```env
PORT=3000
NODE_ENV=development
BASE_URL=http://localhost:3000
MONGODB_URI=mongodb+srv://<username>:<password>@<cluster-url>/wcc_id_verification?retryWrites=true&w=majority
SESSION_SECRET=replace-with-a-long-random-secret-string
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=ReplaceWithAStrongPassword123!
```

| Variable | Description |
|---|---|
| `PORT` | Port the Express server listens on (default `3000`). |
| `NODE_ENV` | Set to `development` locally and `production` when deployed over HTTPS. |
| `BASE_URL` | Public origin embedded in generated QR verification URLs (no trailing slash). |
| `MONGODB_URI` | MongoDB Atlas connection string. |
| `SESSION_SECRET` | Long random secret string for signing HTTP-only session cookies. |
| `ADMIN_EMAIL` | Email used when creating the initial admin via `npm run seed:admin`. |
| `ADMIN_PASSWORD` | Password (min 8 chars) hashed via bcrypt by `npm run seed:admin`. |

---

## 6. Create the Initial Admin Account

Public admin registration is intentionally disabled. Create your admin account from the environment configuration by running:

```bash
npm run seed:admin
```

This connects to MongoDB, hashes `ADMIN_PASSWORD` using `bcrypt`, and creates (or updates) the admin record for `ADMIN_EMAIL`.

---

## 7. Run Locally

Start the application:

```bash
npm start
```

Open in your browser:
- Public Verification Portal: `http://localhost:3000`
- Admin Login: `http://localhost:3000/admin-login.html`

---

## 8. Adding the Official WCC Logo

The UI includes dedicated placeholder slots (`WCC LOGO`) where the official WCC logo can be placed without altering layout:

1. Save your official logo image inside `public/assets/` (for example, `public/assets/wcc-logo.png`).
2. Replace the `<div class="wcc-logo-slot ...">WCC<br />LOGO</div>` elements in the HTML files inside `public/` with:
   ```html
   <img src="/assets/wcc-logo.png" alt="We Can Change (WCC) Logo" class="wcc-logo-slot" />
   ```

---

## 9. Deploying to Production & Configuring Your Domain

### Option A: Vercel (Serverless)

This project includes [vercel.json](vercel.json) and [api/index.js](api/index.js) configured for Vercel serverless deployment (including automatic Data URI storage for uploaded photos so Vercel's read-only filesystem is never written to):

1. Import the GitHub repository in Vercel.
2. Under **Project Settings → Environment Variables**, add:
   - `MONGODB_URI` — your MongoDB Atlas connection string
   - `SESSION_SECRET` — a 64-character random string
   - `BASE_URL` — your live Vercel or custom HTTPS URL (e.g., `https://your-app.vercel.app`, no trailing slash)
   - `NODE_ENV` — `production`
3. In **MongoDB Atlas → Network Access**, allow `0.0.0.0/0` so Vercel serverless functions can reach your cluster.
4. Run `npm run seed:admin` once locally against the same `MONGODB_URI` (or with `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env`) to create your initial admin account.
5. Redeploy on Vercel and verify `/api/health` returns `{"ok":true,"dbState":1}`.

### Option B: Node.js Hosting Platform (Render, Railway, VPS)

1. **Set Production Environment Variables** on your host:
   - `NODE_ENV=production`
   - `BASE_URL=https://verify.yourdomain.com` (your real HTTPS domain, no trailing slash)
   - `MONGODB_URI=<your MongoDB Atlas production URI>`
   - `SESSION_SECRET=<64+ character cryptographically random secret>`
2. **Run the Admin Seed Script Once** against your production database (`npm run seed:admin`) using your production credentials.
3. **HTTPS & Cookies**:
   - In `production` mode, `server.js` sets `trust proxy` to `1` and enables `cookie.secure = true` so session cookies are only sent over HTTPS.
4. **Persistent Uploads Note**:
   - On non-Vercel Node servers, uploaded member profile photos are stored in the `uploads/` folder. On ephemeral PaaS hosts (like free-tier Render), attach a persistent disk mounted at `/app/uploads` (or run on a VPS) so uploaded photos survive redeployments.
5. **QR Verification Domain**:
   - Ensure `BASE_URL` matches your live HTTPS domain **before** printing QR codes onto physical WCC ID cards, because every generated QR code encodes `${BASE_URL}/verify/${verificationToken}`.
