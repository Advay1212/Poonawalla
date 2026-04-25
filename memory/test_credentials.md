# Test Credentials

## Customer Auth (NEW in iteration 2)
- **Login URL:** `/login`
- **Auth methods:**
  - Email + password (stored bcrypt-hashed in `db.users.password_hash`)
  - Google / Emergent OAuth (button: **Continue with Google**)
- **Session:** JWT bearer token (7d) for email/password, OR `session_token` httpOnly cookie (7d) for Google
- **Test users:** created dynamically per run; see automated tests. Example:
  ```
  email:    priya.test@example.com
  password: Test@1234
  phone:    +919876500001
  ```
- **Phone OTP:** dev-console mode when Twilio not configured — the 6-digit code is returned in the API response as `debug_code` AND shown on the Verify Phone UI for easy testing. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` in `/app/backend/.env` for real SMS.

## Admin Console
- **URL:** `/admin`
- **Username:** `admin`
- **Password:** `admin123`
- **Auth:** JWT (12h) via `POST /api/admin/login`

## Emergent LLM Key
Stored in `/app/backend/.env` as `EMERGENT_LLM_KEY`. Used for Whisper STT, OpenAI TTS, and GPT-4o (text + vision).

## How to test Google OAuth manually (cookie path)
```bash
mongosh mongodb://localhost:27017/loan_onboarding --eval '
var uid = "user_" + Date.now();
var tok = "test_sess_" + Date.now();
db.users.insertOne({user_id:uid, email:"g@example.com", full_name:"G Test", picture:"", auth_provider:"google", email_verified:true, phone_verified:false, created_at: new Date().toISOString()});
db.user_sessions.insertOne({user_id:uid, session_token:tok, expires_at: new Date(Date.now()+7*86400000), created_at:new Date()});
print("SESSION_TOKEN=" + tok);
'
# Then call /api/auth/me with the Cookie: session_token=<token> header.
```
