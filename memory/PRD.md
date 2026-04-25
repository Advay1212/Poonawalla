# Product Requirements Document — Poonawalla Fincorp Loan Wizard

## Original Problem Statement
Build a full-stack app for **Poonawalla Fincorp Loan Wizard – Agentic AI Video Call Based Onboarding**. Replace traditional loan forms with a short video-call experience where an AI advisor (Aria) asks questions on camera, transcribes answers in real time, verifies identity signals (age estimate via vision), evaluates risk against policy, and instantly generates **personalised** loan offers. Include an admin audit dashboard for compliance review.

## Tech Stack
- **Frontend:** React 18 + CRA + Tailwind + react-router + sonner + lucide-react
- **Backend:** FastAPI + Motor (async MongoDB)
- **DB:** MongoDB (`loan_onboarding` db: `sessions`, `admins`, `products`)
- **AI:** `emergentintegrations` → OpenAI Whisper-1 (STT), OpenAI TTS-1 (nova voice), GPT-4o (text + vision), all via Emergent Universal LLM Key
- **Auth:** JWT (admin only)

## User Personas
1. **Loan Applicant** — individual who receives a secure link, completes a ~90s video call on webcam, and gets a personalised offer.
2. **Admin / Underwriter** — reviews all sessions, transcripts, extracted data, AI rationale, and decision trace from the audit dashboard.

## Core Requirements (static)
- Paperless, form-less onboarding via webcam + mic
- Recorded, time-stamped verbal consent
- Automatic speech-to-text of every answer
- Age estimate from a live video frame
- Multi-step agentic pipeline: **extract → risk → offer**
- Three-product catalogue with per-product rate/tenure/eligibility
- Primary + up to 2 alternative personalised offers with rationale addressing applicant by name
- Admin dashboard with KPIs, filters, and per-session audit view
- Full audit trail persisted (transcripts, AI outputs, IP, user agent, timestamps, consent)

## What's Been Implemented

### Iteration 3 — Branch-agent handoff ("Apply on behalf of") (2026-04-21)
- [x] Admin-created leads (`POST /api/admin/leads`) now track **claim status** (`pending` / `claimed`)
- [x] If a verified user already owns the lead phone number → session is **immediately linked** to that account (auto-claim)
- [x] Otherwise the session is held as "pending claim" — it **auto-attaches** to the customer's account the moment they sign up and verify that phone number (done inside `POST /api/auth/otp/verify`)
- [x] `POST /api/auth/otp/verify` response now includes `claimed_applications: <count>` so the UI can show a toast/banner
- [x] **Customer Dashboard** shows an emerald-green **"Branch agent handoff"** banner when the user has claimed applications, plus a "via agent" tag next to each branch-initiated row
- [x] **Admin Dashboard** table row shows `linked` (emerald) or `pending claim` (amber) badges for admin-created leads
- [x] **New Lead modal** in admin dashboard now shows a contextual pill: "Auto-linked to existing account" (green) when phone is already registered, or "Pending claim" (amber) with explanation otherwise
- [x] Wizard + Result routes unprotected again so branch-sent links work even before signup (session_id in URL is the bearer; the data lands on the customer's dashboard retroactively after phone verification)
- [x] **Manually verified end-to-end via curl**: admin creates lead → pending → user signs up with same phone → OTP verify → `claimed_applications: 1` → session appears under `/my/sessions` with `claim_status: claimed`

### Iteration 2 — Authentication & User Accounts (2026-04-21)
- [x] `/login` page with **two tabs** (Sign In / Create Account) + email+password **AND** "Continue with Google" on one screen (per user choice)
- [x] Google social login via **Emergent-managed OAuth** (`/auth/callback` handles session_id exchange, backend stores session_token in DB, sets httpOnly secure cookie)
- [x] Email + password signup + login with **bcrypt** hashing, **JWT** bearer tokens (7d)
- [x] **Phone OTP** verification page (`/verify-phone`) — Twilio SMS when credentials set, otherwise dev-console mode (OTP returned as `debug_code`, surfaced on UI)
- [x] OTP guardrails: 5-min expiry, max 5 wrong attempts per code, rate limit 3 OTPs / 10 min per phone
- [x] Customer **Dashboard** (`/dashboard`) — profile panel, phone-verify CTA, start-new-application, list of past applications filtered by `user_id`
- [x] **Login required** before wizard / result screens (`ProtectedRoute`)
- [x] `AuthProvider` context with skip-/me on OAuth callback to avoid race conditions
- [x] TopBar shows logged-in user (name, avatar, logout) or Sign In link
- [x] Unified `/api/auth/me` accepts **both** JWT bearer AND `session_token` cookie
- [x] MongoDB: `db.users`, `db.user_sessions`, `db.otp_codes` with unique indexes on `email` and `session_token`
- [x] `POST /api/sessions` now auth-gated (records `user_id`); new `GET /api/my/sessions`
- [x] Hardening: phone-format validated BEFORE email-uniqueness (prevents email enumeration); reflect-origin CORS layer for `/api/auth/*` to support credentialed cookies
- [x] **Backend testing: 59/59 pytest cases PASSED** (30 previous + 29 new auth) — see `/app/test_reports/iteration_2.json`

### Iteration 1 — MVP (2026-04-21)
- [x] Landing page (Swiss/fintech) + branch-agent QR code on home section
- [x] Session creation + camera/mic permission gate + recorded consent
- [x] **AI Avatar "Aria"** — animated SVG with audio-reactive mouth/rings (idle/speaking/listening/thinking)
- [x] **Auto-TTS** of each prompt via OpenAI TTS (nova voice) with Replay button
- [x] 5-question webcam wizard → Whisper STT transcription (replace-by-index)
- [x] Age estimation via GPT-4o vision from a captured frame
- [x] 3-step agentic pipeline: extract → risk → **personalised offer** (primary + up to 2 alternatives, name-addressed rationale, personalised tips)
- [x] Result page with offer selector tabs (Recommended / Lower EMI / Faster Payoff)
- [x] Admin JWT auth, dashboard with KPIs + filters + search
- [x] Admin **New Lead** modal — creates pre-auth session, QR code, SMS + WhatsApp deep links
- [x] Admin session detail (transcript, extracted JSON, risk, offer, audit metadata, agent trace)
- [x] 3-product catalogue seeded (PL_PRIME, PL_FLEX, BL_GROW) + default admin (admin/admin123)
- [x] Backend hardening: failed sessions → status="failed" with error; narrow CORS

## Backlog / Nice-to-have
- [ ] P1 — E-signature / offer acceptance flow → loan disbursement handoff
- [ ] P1 — Geo-location + IP-country cross-check (currently only IP+UA captured)
- [ ] P1 — Video recording storage (currently only frames + audio are sent to AI; full video not persisted)
- [ ] P2 — Streaming STT (realtime transcript bubbles while user speaks)
- [ ] P2 — Lip-sync/viseme generation for avatar using audio analysis + visemes
- [ ] P2 — Rate limiting on /tts, /answer, /frame, /process
- [ ] P2 — Multi-language support (Hindi, Marathi TTS + STT language detection)
- [ ] P3 — Re-evaluation for rejected cases after 30 days
- [ ] P3 — Explainable-AI panel showing feature importance for risk score
- [ ] P3 — Split `server.py` (currently ~680 lines) into `routers/`, `agents/`, `seed/` modules

## API Surface
Public: `GET /api/`, `GET /api/prompts`, `POST /api/sessions`, `GET /api/sessions/{id}`, `POST /api/sessions/{id}/consent`, `POST /api/tts`, `POST /api/sessions/{id}/answer`, `POST /api/sessions/{id}/frame`, `POST /api/sessions/{id}/process`
Admin: `POST /api/admin/login`, `GET /api/admin/sessions`, `GET /api/admin/sessions/{id}`, `POST /api/admin/leads`

## Next Tasks (suggested order)
1. Add offer-acceptance flow with signature capture + disbursement webhook (P1)
2. Persist full video (not just frames) to object storage for real audit playback (P1)
3. Streaming STT for live transcript bubbles during recording (P2)

## Test Credentials
See `/app/memory/test_credentials.md`.
