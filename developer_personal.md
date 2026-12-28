# Developer Personal Reference — What Carries Forward After Auth

This document explains **every piece of data** that is created, stored, sent to the browser, attached to Express requests, and available to your future exam-portal modules after an **Individual User** or **Organization** logs in or registers.

> All values below are **example values** matching the real schema, cookies, JWT payloads, and API responses in `v1/`.

---

## Quick Flow Summary

```text
Login / Complete Registration (Email OTP or Google)
        │
        ├── 1. Creates/updates `Account` document in MongoDB
        ├── 2. Creates `Session` document in MongoDB (hashed refresh JWT + device + IP)
        ├── 3. Issues HTTP-only JWT cookies: `ep_access` + `ep_refresh` (+ existing `ep_csrf`)
        ├── 4. Clears any temporary flow cookies (`ep_reg_user`, `ep_reg_org`, `ep_google_onboard`, `ep_reset`, `ep_oauth_state`)
        ├── 5. Redirects to `/dashboard` (with `?welcome=1` or `?welcome=google` on signup / Google login)
        └── 6. On EVERY next request, `attachCurrentUser` attaches:
                 ├── `req.user`               (Mongoose Account document)
                 ├── `req.session`            (Mongoose Session document)
                 └── `res.locals.currentUser` (Safe JSON object for all EJS templates)
```

---

## 1. Browser Cookies Carried Forward

### Persistent Auth & Security Cookies (stay after login/register)

| Cookie Name | `HttpOnly` | `Secure` | `SameSite` | Lifetime | Example Value | Purpose |
|---|---|---|---|---|---|---|
| `ep_access` | `true` | `auto` (`true` in prod) | `lax` | `15m` (`JWT_ACCESS_EXPIRES_IN`) | `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...` | Short-lived access JWT for authenticating every request |
| `ep_refresh` | `true` | `auto` (`true` in prod) | `lax` | `7d` (normal) / `30d` (`rememberMe` or Google login) | `eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...` | Rotating refresh JWT validated against MongoDB `Session` |
| `ep_csrf` | `false` | `auto` (`true` in prod) | `lax` | Session cookie | `K8xP2vN9qR4mT7wB1zC6yH3jL5dF0aS8...` | Double-submit CSRF token sent back via `X-CSRF-Token` header or `_csrf` hidden field |

> **Important:** `ep_access` and `ep_refresh` are **HttpOnly**, so frontend JavaScript cannot read them via `document.cookie`. The browser attaches them automatically on every same-origin request.

### Temporary Flow Cookies (cleared automatically once the step completes)

| Cookie Name | TTL | Cleared On | Purpose |
|---|---|---|---|
| `ep_oauth_state` | `10 min` | `GET /auth/google/callback` | Anti-CSRF nonce for Google OAuth callback |
| `ep_reg_user` | `15 min` | `POST /api/auth/register/user/complete` | Single-use verified email token after User OTP |
| `ep_reg_org` | `15 min` | `POST /api/auth/register/organization/complete` | Single-use verified email token after Org OTP |
| `ep_google_onboard` | `15 min` | `POST /api/auth/google/complete` or `complete-organization` | Single-use verified Google profile token awaiting setup + password |
| `ep_reset` | `15 min` | `POST /api/auth/forgot-password/reset` | Single-use verified reset token after Forgot Password OTP |

---

## 2. Decoded JWT Payloads (Inside the Cookies)

### `ep_access` (Access Token)

Signed with `JWT_ACCESS_SECRET`.

**Individual User example:**
```json
{
  "sub": "676a9f2c8b1e4d0012a3b456",
  "sid": "676a9f2c8b1e4d0012a3b789",
  "type": "user",
  "ver": 0,
  "iat": 1798107200,
  "exp": 1798108100
}
```

**Organization example:**
```json
{
  "sub": "676aa10f8b1e4d0012a3c111",
  "sid": "676aa10f8b1e4d0012a3c222",
  "type": "organization",
  "ver": 0,
  "iat": 1798107200,
  "exp": 1798108100
}
```

| Claim | Meaning |
|---|---|
| `sub` | `Account._id` (MongoDB ObjectId string) |
| `sid` | `Session._id` (active browser session ID) |
| `type` | `"user"` or `"organization"` |
| `ver` | `Account.tokenVersion` (incremented on password reset/change to immediately invalidate old access tokens) |
| `iat` / `exp` | Issued-at and expiry Unix timestamps |

### `ep_refresh` (Refresh Token)

Signed with `JWT_REFRESH_SECRET` (rotated on every refresh; old hash rejected to detect theft).

```json
{
  "sub": "676a9f2c8b1e4d0012a3b456",
  "sid": "676a9f2c8b1e4d0012a3b789",
  "jti": "9f3c7e1a2b4d6f80c5e9a1b3d7f2e4c6",
  "rm": true,
  "iat": 1798107200,
  "exp": 1800699200
}
```

| Claim | Meaning |
|---|---|
| `sub` | `Account._id` |
| `sid` | `Session._id` |
| `jti` | Unique random ID so each rotated refresh JWT produces a new SHA-256 hash |
| `rm` | `rememberMe` (`true` = 30 days, `false` = 7 days) |

---

## 3. What Carries Forward on Every Request (Backend)

Inside `src/middleware/auth.middleware.js` (`attachCurrentUser`), every incoming request resolves the cookies (silently rotating `ep_refresh` if `ep_access` expired) and sets:

- **`req.user`** → Full Mongoose `Account` document (note: `passwordHash` has `select: false`, so it is NOT loaded).
- **`req.session`** → Active Mongoose `Session` document.
- **`res.locals.currentUser`** → Result of `account.toSafeJSON()`, automatically available in every `.ejs` view!
- **`res.locals.csrfToken`** → Current CSRF token (also rendered in `<meta name="csrf-token">`).

### Example `res.locals.currentUser` — Individual User

```json
{
  "id": "676a9f2c8b1e4d0012a3b456",
  "accountType": "user",
  "email": "alex.morgan@example.com",
  "displayName": "Alex Morgan",
  "initials": "AM",
  "fullName": "Alex Morgan",
  "phone": "+1 555 204 8821",
  "avatarUrl": "https://lh3.googleusercontent.com/a/example-photo",
  "organization": null,
  "authProviders": ["google", "local"],
  "emailVerified": true,
  "isDemo": false,
  "lastLoginAt": "2026-12-24T10:15:00.000Z",
  "lastLoginProvider": "google",
  "passwordChangedAt": "2026-12-24T10:10:00.000Z",
  "createdAt": "2026-12-24T10:10:00.000Z"
}
```

### Example `res.locals.currentUser` — Organization

```json
{
  "id": "676aa10f8b1e4d0012a3c111",
  "accountType": "organization",
  "email": "admin@apexacademy.edu",
  "displayName": "Apex Academy University",
  "initials": "AA",
  "fullName": "Dr. Priya Nair",
  "phone": "",
  "avatarUrl": "https://lh3.googleusercontent.com/a/example-org-logo",
  "organization": {
    "name": "Apex Academy University",
    "type": "University",
    "contactPerson": "Dr. Priya Nair",
    "slug": "apex-academy-university"
  },
  "authProviders": ["google", "local"],
  "emailVerified": true,
  "isDemo": false,
  "lastLoginAt": "2026-12-24T10:15:00.000Z",
  "lastLoginProvider": "local",
  "passwordChangedAt": "2026-12-24T10:10:00.000Z",
  "createdAt": "2026-12-24T10:10:00.000Z"
}
```

> **Note:** On **Email OTP registration**, `authProviders` starts as `["local"]` and `avatarUrl` is `""`. If that user/org later signs in with Google using the same verified email, `"google"` is appended (`["local", "google"]`) and `googleId` / `avatarUrl` are linked automatically.
> On **Google registration**, `authProviders` starts as `["google", "local"]` because setting a password is required during onboarding.

---

## 4. What Is Stored in MongoDB

### `accounts` Collection (`Account` model)

**Individual User document example:**
```json
{
  "_id": "ObjectId('676a9f2c8b1e4d0012a3b456')",
  "accountType": "user",
  "email": "alex.morgan@example.com",
  "passwordHash": "$2a$12$e8xK...bcrypt-hash-never-exposed",
  "authProviders": ["google", "local"],
  "googleId": "109876543210987654321",
  "emailVerified": true,
  "emailVerifiedAt": "2026-12-24T10:10:00.000Z",
  "fullName": "Alex Morgan",
  "phone": "+1 555 204 8821",
  "avatarUrl": "https://lh3.googleusercontent.com/a/example-photo",
  "tokenVersion": 0,
  "isActive": true,
  "isDemo": false,
  "passwordChangedAt": "2026-12-24T10:10:00.000Z",
  "lastLoginAt": "2026-12-24T10:15:00.000Z",
  "lastLoginProvider": "google",
  "createdAt": "2026-12-24T10:10:00.000Z",
  "updatedAt": "2026-12-24T10:15:00.000Z"
}
```

**Organization document example:**
```json
{
  "_id": "ObjectId('676aa10f8b1e4d0012a3c111')",
  "accountType": "organization",
  "email": "admin@apexacademy.edu",
  "passwordHash": "$2a$12$p9mQ...bcrypt-hash-never-exposed",
  "authProviders": ["local"],
  "emailVerified": true,
  "emailVerifiedAt": "2026-12-24T10:10:00.000Z",
  "fullName": "Dr. Priya Nair",
  "phone": "",
  "avatarUrl": "",
  "organization": {
    "name": "Apex Academy University",
    "type": "University",
    "contactPerson": "Dr. Priya Nair",
    "slug": "apex-academy-university"
  },
  "tokenVersion": 0,
  "isActive": true,
  "isDemo": false,
  "passwordChangedAt": "2026-12-24T10:10:00.000Z",
  "lastLoginAt": "2026-12-24T10:15:00.000Z",
  "lastLoginProvider": "local",
  "createdAt": "2026-12-24T10:10:00.000Z",
  "updatedAt": "2026-12-24T10:15:00.000Z"
}
```

**Valid `organization.type` values (educational only):**
`University` | `College` | `School` | `Coaching Institute` | `Education Board` | `Training Institute` | `Online Academy`

### `sessions` Collection (`Session` model)

```json
{
  "_id": "ObjectId('676a9f2c8b1e4d0012a3b789')",
  "account": "ObjectId('676a9f2c8b1e4d0012a3b456')",
  "refreshTokenHash": "sha256-hex-of-current-ep_refresh-jwt",
  "rememberMe": true,
  "device": {
    "browser": "Chrome",
    "os": "Windows",
    "deviceType": "desktop",
    "label": "Chrome on Windows",
    "userAgent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0..."
  },
  "ip": "127.0.0.1",
  "lastActiveAt": "2026-12-24T10:15:00.000Z",
  "revokedAt": null,
  "revokedReason": null,
  "expiresAt": "2027-01-23T10:15:00.000Z",
  "createdAt": "2026-12-24T10:15:00.000Z",
  "updatedAt": "2026-12-24T10:15:00.000Z"
}
```

> Expired `sessions`, `otpchallenges`, and `actiontokens` are automatically cleaned up by MongoDB TTL indexes.

---

## 5. JSON API Responses Returned to Frontend JS

### `POST /api/auth/login` (User or Organization)
```json
{
  "success": true,
  "message": "Welcome back, Alex Morgan!",
  "redirectTo": "/dashboard",
  "user": {
    "id": "676a9f2c8b1e4d0012a3b456",
    "accountType": "user",
    "email": "alex.morgan@example.com",
    "displayName": "Alex Morgan",
    "initials": "AM",
    "fullName": "Alex Morgan",
    "phone": "+1 555 204 8821",
    "avatarUrl": "",
    "organization": null,
    "authProviders": ["local"],
    "emailVerified": true,
    "isDemo": false,
    "lastLoginAt": "2026-12-24T10:15:00.000Z",
    "lastLoginProvider": "local",
    "passwordChangedAt": "2026-12-24T10:10:00.000Z",
    "createdAt": "2026-12-24T10:10:00.000Z"
  }
}
```

### Registration Completion Endpoints (`HTTP 201`)

| Flow | Endpoint | `redirectTo` | `user.accountType` | `user.authProviders` |
|---|---|---|---|---|
| User Email OTP | `POST /api/auth/register/user/complete` | `/dashboard?welcome=1` | `"user"` | `["local"]` |
| User Google | `POST /api/auth/google/complete` | `/dashboard?welcome=google` | `"user"` | `["google", "local"]` |
| Org Email OTP | `POST /api/auth/register/organization/complete` | `/dashboard?welcome=1` | `"organization"` | `["local"]` |
| Org Google | `POST /api/auth/google/complete-organization` | `/dashboard?welcome=google` | `"organization"` | `["google", "local"]` |

*(Real Google OAuth callback login/link redirects directly via `302` to `/dashboard?welcome=google`.)*

### `GET /api/account/me` (Protected)
Returns `{ "success": true, "user": { ...toSafeJSON() } }` or `401` if unauthenticated.

---

## 6. Difference by Entry Flow (Side-by-Side)

| Field / State | User (Email OTP) | User (Google) | Org (Email OTP) | Org (Google) |
|---|---|---|---|---|
| `accountType` | `"user"` | `"user"` | `"organization"` | `"organization"` |
| `authProviders` | `["local"]` | `["google", "local"]` | `["local"]` | `["google", "local"]` |
| `googleId` | unset | Google `sub` | unset | Google `sub` |
| `avatarUrl` | `""` | Google picture URL | `""` | Google picture URL |
| `fullName` | Entered name | Confirmed name | `contactPerson` | Confirmed `contactPerson` |
| `phone` | Optional | Optional | `""` | `""` |
| `organization` | `null` | `null` | `{ name, type, contactPerson, slug }` | `{ name, type, contactPerson, slug }` |
| `emailVerified` | `true` | `true` | `true` | `true` |
| `ep_refresh` duration (initial) | `7d` | `30d` (`rememberMe: true`) | `7d` | `30d` (`rememberMe: true`) |
| `lastLoginProvider` | `"local"` | `"google"` | `"local"` | `"google"` |

*(On password login, `ep_refresh` is `30d` if the "Keep me signed in for 30 days" checkbox is checked, otherwise `7d`. On existing Google login, `rememberMe` is `true` → `30d`.)*

---

## 7. How Future Exam Modules Should Use This

Use the built-in middleware from `src/middleware/auth.middleware.js`:

```javascript
const { requireAuth, requireAccountType } = require('../middleware/auth.middleware');

// Any logged-in account (individual user or organization)
router.get('/exams/:examId/review', requireAuth, (req, res) => {
  const accountId = req.user._id;          // Use as owner/student FK
  const isOrg = req.user.accountType === 'organization';
  // ...
});

// Organization-only route (e.g., Create / Manage Exams)
router.post('/api/exams', requireAuth, requireAccountType('organization'), (req, res) => {
  const orgId = req.user._id;
  const orgName = req.user.organization.name;
  const orgSlug = req.user.organization.slug;
  // Save exam with { createdBy: orgId, organizationName: orgName }
});

// Individual User-only route (e.g., Take Exam / Attempts)
router.post('/api/exams/:id/attempts', requireAuth, requireAccountType('user'), (req, res) => {
  const candidateId = req.user._id;
  const candidateEmail = req.user.email;
  // Save attempt with { candidate: candidateId }
});
```

In any **EJS template** behind `requireAuth` (or even public pages), you can read:

```ejs
<%= currentUser.id %>
<%= currentUser.accountType %>         <%# "user" or "organization" %>
<%= currentUser.displayName %>         <%# fullName for user, organization.name for org %>
<%= currentUser.email %>
<%= currentUser.initials %>
<%= currentUser.emailVerified %>
<%= currentUser.authProviders %>       <%# e.g. ["google", "local"] %>

<% if (currentUser.accountType === 'organization') { %>
  <%= currentUser.organization.name %>
  <%= currentUser.organization.type %>
  <%= currentUser.organization.contactPerson %>
  <%= currentUser.organization.slug %>
<% } %>
```

---

## 8. What Happens on Logout & Password Reset (Carried Forward Ends)

- **Sign out (`POST /logout` or `POST /api/auth/logout`)**: Sets `revokedAt` on the current `Session` in MongoDB and clears `ep_access` + `ep_refresh`.
- **Revoke other devices (`POST /api/account/sessions/revoke-others`)**: Marks all other `Session` docs as revoked while keeping `req.session._id` active.
- **Change password (`POST /api/account/change-password`)**: Updates `passwordHash`, increments `tokenVersion`, revokes all other sessions, and issues a fresh `ep_access` cookie for the current device.
- **Forgot Password reset (`POST /api/auth/forgot-password/reset`)**: Updates `passwordHash`, increments `tokenVersion`, revokes **all** sessions everywhere, clears auth cookies, and redirects to `/login?type=<accountType>&reset=success`.

---

## 9. Never Carried Forward / Never Exposed

- `passwordHash` (excluded via Mongoose `select: false` and omitted from `toSafeJSON()`).
- Plaintext passwords or plaintext OTPs (OTPs are HMAC-SHA256 hashed in `otpchallenges`).
- Raw refresh tokens in DB (only SHA-256 hash stored in `sessions.refreshTokenHash`).
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SMTP_PASS`, `GOOGLE_CLIENT_SECRET`.
- Dev-only flags/endpoints (`demo-login`, `google/dev-mock`, `devOtp`) are strictly omitted when `NODE_ENV=production`.
