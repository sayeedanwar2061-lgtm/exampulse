<<<<<<< HEAD
# ExamPulse — Authentication Portal (v1)

Modern, responsive authentication portal built with **Node.js, Express.js, EJS, JWT, MongoDB/Mongoose, Tailwind CSS v4, Preline UI, Lucide icons, SweetAlert2, and Vanilla JavaScript**.

> Current scope: **Phase 1 — Authentication & Session Management** (ready to attach exam modules using `requireAuth` and `requireAccountType`).

---

## Features

- **Dual Account Types**: Individual User (`user`) and Organization (`organization`) with a globally unique email constraint (no duplicate accounts across types).
- **Login (`/login`)**:
  - Defaults to Individual User with smooth switcher to Organization login.
  - Email + Password login with "Keep me signed in for 30 days".
  - Continue with Google OAuth 2.0 (Individual User).
  - Forgot Password link synced with active account tab.
  - Registration links for Individual Users and Organizations.
  - Optional development-only Demo Login box (hard-disabled in production).
- **Individual User Registration (`/register/user`)**:
  - **Google Signup**: Authenticates with Google, collects user details, then requires setting & confirming a password.
  - **Email Signup**: Enter email → 6-digit OTP verification → Profile & password creation.
  - Both methods create the **exact same unified account** (`authProviders: ['google', 'local']`). Existing email accounts link seamlessly when signing in with a verified matching Google email.
- **Organization Registration (`/register/organization`)**:
  - Organization name, official email, organization type, contact person.
  - Official email 6-digit OTP verification.
  - Password creation & confirmation.
- **Forgot Password (`/forgot-password`)**:
  - Supports both Individual User and Organization accounts.
  - Email → 6-digit OTP verification → New password creation.
  - Invalidates all existing sessions and increments `tokenVersion` after reset.
- **Protected Portal (`/dashboard`, `/account/security`)**:
  - View verified account details and linked sign-in methods.
  - View active device sessions, revoke individual sessions, or sign out all other devices.
  - Change password (automatically signs out all other devices).
- **Security**:
  - `bcryptjs` password hashing (configurable rounds).
  - Rotating **HTTP-only JWT** cookies (`ep_access` + `ep_refresh`) backed by a MongoDB `Session` collection with token reuse detection.
  - HMAC-SHA256 hashed single-use OTPs with expiry, attempt limits, and resend cooldown.
  - Double-submit CSRF protection (`ep_csrf` + `X-CSRF-Token`).
  - `helmet` security headers & Content Security Policy (zero inline scripts).
  - Rate limiting for global, auth, and OTP routes.
  - Strict Zod validation on every API route.

---

## Folder Structure

```text
v1/
├── server.js                      # Bootstraps env, DB, optional dev seed & HTTP server
├── .env.example                   # Full environment reference (development & production)
├── scripts/
│   ├── copy-vendor.js             # Copies Preline, Lucide & SweetAlert2 to public/vendor
│   └── seed-demo.js               # Dev-only demo account seeder
├── src/
│   ├── app.js                     # Express assembly (Helmet, CSP, CORS, routes, errors)
│   ├── input.css                  # Tailwind v4 + Preline UI + minimal tokens
│   ├── config/                    # env.js (strict prod guards), db.js, constants.js
│   ├── models/                    # Account, OtpChallenge, ActionToken, Session
│   ├── services/                  # auth, otp, mail, google, session, token, seed
│   ├── middleware/                # auth, csrf, rateLimit, validate, error
│   ├── validators/                # Zod schemas
│   ├── controllers/               # page, auth, google
│   ├── routes/                    # index, page.routes, auth.routes
│   └── utils/                     # ApiError, asyncHandler, crypto, device, password
├── views/
│   ├── partials/                  # head, scripts, brand, auth-aside, stepper, otp-panel, etc.
│   ├── auth/                      # login, register-user, complete-google, register-organization, forgot-password
│   ├── portal/                    # dashboard, security
│   └── errors/                    # error
└── public/
    ├── css/app.css                # Compiled Tailwind + Preline CSS (npm run build:css)
    ├── vendor/                    # Copied frontend libraries
    ├── images/                    # favicon.svg
    └── js/                        # Vanilla JS modules (no inline JS)
```

---

## Quick Start (Development)

### Start Local MongoDB (Windows)

Make sure the data directory exists (`e:\coding2\xampp\mongodb\data`), then start `mongod.exe` in a separate PowerShell terminal:

```powershell
& "E:\coding2\xampp\mongodb\mongodb-win32-x86_64-windows-7.0.14\bin\mongod.exe" --dbpath "e:\coding2\xampp\mongodb\data" --bind_ip 127.0.0.1 --port 27017
```

And ensure `v1/.env` points to it:

```env
MONGODB_URI=mongodb://127.0.0.1:27017/exampulse_auth
```

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env` (already generated for local dev):
   - Set `MONGODB_URI` to your local MongoDB or MongoDB Atlas URI.
   - Leave `SMTP_*` empty to print OTP emails to the console (`MAIL_MODE=auto` + `SHOW_DEV_OTP=true`).
   - Leave `GOOGLE_CLIENT_ID`/`SECRET` empty to test Google Signup with the dev simulator (`ENABLE_DEV_GOOGLE_MOCK=true`), or add real OAuth credentials for live Google Sign-In.
3. Build assets & start dev server:
   ```bash
   npm run build
   npm run dev
   ```
4. Open `http://localhost:3000`.

### Default Development Demo Credentials (when `SEED_DEMO_USERS=true`)

- **Individual User**: `alex.morgan@demo.exampulse.dev` / `DemoUser@1234`
- **Organization**: `admin@apexacademy.demo.dev` / `DemoOrg@1234`

---

## Production Checklist

Set `NODE_ENV=production` in `.env`. When `NODE_ENV=production`:
- Demo login UI and `/api/auth/demo-login` are **hard-disabled and unmounted**.
- Dev OTP preview (`devOtp`) and dev Google mock (`/api/auth/google/dev-mock`) are **hard-disabled and unmounted**.
- Demo seeding and detailed error stack traces are **hard-disabled**.
- Server refuses to boot unless strong, unique `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET` (32+ chars) and `MONGODB_URI` are provided.
- `COOKIE_SECURE=auto` enables `Secure` cookies and HSTS automatically.
- Configure real `SMTP_*` credentials, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, HTTPS `APP_URL`, and `TRUST_PROXY=1` (if behind a reverse proxy).

Build and start in production:
```bash
npm run build
NODE_ENV=production npm start
```
=======
# exampulse
>>>>>>> 376455aa07660fbd570cfa6104834a819266d294
