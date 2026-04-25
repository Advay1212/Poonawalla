# Auth Testing Playbook — Poonawalla Fincorp Loan Wizard

This file documents the manual/automated test procedure for the authentication flows: **email+password**, **Google (Emergent OAuth)**, and **phone OTP (SMS)**.

---

## 1. Email + Password Signup / Login

### Signup
```bash
API="https://706fe7f0-d431-4a97-8817-fe7d81d059dc.preview.emergentagent.com/api"
curl -X POST $API/auth/signup \
  -H "Content-Type: application/json" \
  -d '{"email":"priya@example.com","password":"Test@1234","full_name":"Priya Iyer","phone":"+919876500001"}'
# → { token, user: { user_id, email, full_name, phone, email_verified:false, phone_verified:false } }
```

### Login
```bash
curl -X POST $API/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"priya@example.com","password":"Test@1234"}'
# → { token, user }
```

### Authenticated /me
```bash
TOK=...  # from signup/login
curl -X GET $API/auth/me -H "Authorization: Bearer $TOK"
```

---

## 2. Google (Emergent OAuth)

### Flow
1. User clicks **Continue with Google** → redirected to `https://auth.emergentagent.com/?redirect=<origin>/auth/callback`
2. After Google auth → redirected back with `#session_id=<token>` in URL fragment
3. Frontend detects fragment in `/auth/callback` → POSTs `{ session_id }` to `/api/auth/session`
4. Backend calls Emergent `/auth/v1/env/oauth/session-data` with the session_id, receives `{ id, email, name, picture, session_token }`, stores in `users` + `user_sessions` collections, and sets `session_token` cookie (httpOnly, secure, samesite=none, 7d expiry)
5. Frontend redirects to `/dashboard`

### Manual test (bypass Google)
Create fake user + session directly:
```bash
mongosh mongodb://localhost:27017/loan_onboarding --eval '
var uid = "user_" + Date.now();
var tok = "test_session_" + Date.now();
db.users.insertOne({user_id:uid, email:"test@example.com", full_name:"Test User", picture:"", email_verified:true, phone_verified:false, created_at: new Date()});
db.user_sessions.insertOne({user_id:uid, session_token:tok, expires_at: new Date(Date.now()+7*86400000), created_at:new Date()});
print("USER=" + uid + " TOKEN=" + tok);
'
# Use TOKEN as Bearer in Authorization header OR as session_token cookie
```

---

## 3. Phone OTP

### Send OTP
```bash
TOK=...   # logged-in JWT or session_token
curl -X POST $API/auth/otp/send \
  -H "Authorization: Bearer $TOK" \
  -H "Content-Type: application/json" \
  -d '{"phone":"+919876500001"}'
# Dev mode (no Twilio creds): logs OTP to /var/log/supervisor/backend.out.log
# Prod (TWILIO_* set in backend/.env): SMS delivered via Twilio
```

### Verify OTP
```bash
curl -X POST $API/auth/otp/verify \
  -H "Authorization: Bearer $TOK" \
  -H "Content-Type: application/json" \
  -d '{"phone":"+919876500001","code":"123456"}'
# → { ok: true, phone_verified: true }
```

### Inspect dev OTPs
```bash
tail -n 50 /var/log/supervisor/backend.out.log | grep "DEV OTP"
```

---

## 4. End-to-End (Automated)

Minimum regression set to run before each release:
- signup (new email) → success, returns token
- signup (duplicate email) → 409
- login (correct creds) → success
- login (wrong password) → 401
- /auth/me with valid bearer → user
- /auth/me without auth → 401
- OTP send → OTP exists in `otp_codes`, expires in 5m
- OTP verify (correct) → user.phone_verified = true
- OTP verify (wrong code) → 400
- OTP verify (expired) → 400

## 5. Test Credentials
See `/app/memory/test_credentials.md`.
