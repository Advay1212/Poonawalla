"""
Backend tests for Poonawalla Fincorp Loan Wizard API.
Runs against the public REACT_APP_BACKEND_URL from /app/frontend/.env.

Covers:
  - Health, prompts, sessions CRUD + consent
  - TTS (OpenAI via Emergent key)
  - Answer upload (Whisper-1 STT) -- uses short silent WAV
  - Frame upload (GPT-4o vision age estimation) -- small synthesized JPEG
  - Full agentic /process pipeline with injected rich transcript
  - Admin login + JWT protected admin endpoints
  - Product & admin seeding sanity checks
"""
import os
import io
import re
import uuid
import math
import json
import base64
import struct
import asyncio
from pathlib import Path

import pytest
import requests
from motor.motor_asyncio import AsyncIOMotorClient

# ----- Load public base url directly from frontend/.env -----
def _load_frontend_env() -> str:
    env_path = Path("/app/frontend/.env")
    for line in env_path.read_text().splitlines():
        line = line.strip()
        if line.startswith("REACT_APP_BACKEND_URL="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")
    raise RuntimeError("REACT_APP_BACKEND_URL not found")


BASE_URL = _load_frontend_env().rstrip("/")
API = f"{BASE_URL}/api"

MONGO_URL = "mongodb://localhost:27017"
DB_NAME = "loan_onboarding"


# -------------- Fixtures --------------
@pytest.fixture(scope="session")
def http():
    s = requests.Session()
    s.headers.update({"Accept": "application/json"})
    return s


@pytest.fixture(scope="session")
def admin_token(http):
    r = http.post(f"{API}/admin/login", json={"username": "admin", "password": "admin123"}, timeout=30)
    assert r.status_code == 200, f"admin login failed: {r.status_code} {r.text}"
    token = r.json()["token"]
    assert isinstance(token, str) and len(token) > 10
    return token


@pytest.fixture(scope="session")
def user_creds():
    """Unique test user per pytest invocation to avoid 409 on duplicate email."""
    suffix = uuid.uuid4().hex[:8]
    digits = f"{uuid.uuid4().int % 10**8:08d}"
    return {
        "email": f"test_user_{suffix}@example.com",
        "password": "TestPass@123",
        "full_name": "TEST User Primary",
        "phone": f"+91{digits}",
    }


@pytest.fixture(scope="session")
def user_token(http, user_creds):
    """Signup -> return JWT. Falls back to login if already exists."""
    r = http.post(f"{API}/auth/signup", json=user_creds, timeout=30)
    if r.status_code == 409:
        r = http.post(
            f"{API}/auth/login",
            json={"email": user_creds["email"], "password": user_creds["password"]},
            timeout=30,
        )
    assert r.status_code == 200, f"auth fixture failed: {r.status_code} {r.text}"
    data = r.json()
    assert "token" in data and "user" in data
    return data["token"]


@pytest.fixture(scope="session")
def user_headers(user_token):
    return {"Authorization": f"Bearer {user_token}"}


# -------------- Helpers --------------
def _silent_wav_bytes(seconds: float = 0.6, sr: int = 16000) -> bytes:
    n = int(seconds * sr)
    header = b"RIFF" + struct.pack("<I", 36 + n * 2) + b"WAVEfmt " + struct.pack(
        "<IHHIIHH", 16, 1, 1, sr, sr * 2, 2, 16
    ) + b"data" + struct.pack("<I", n * 2)
    return header + (b"\x00\x00" * n)


def _tiny_jpeg_bytes() -> bytes:
    # Build a small valid JPEG via PIL (falls back to known-good base64 if PIL missing).
    try:
        from PIL import Image
        buf = io.BytesIO()
        Image.new("RGB", (8, 8), color=(200, 180, 160)).save(buf, format="JPEG", quality=70)
        return buf.getvalue()
    except Exception:
        # Known-good 1x1 white JPEG (verified)
        return base64.b64decode(
            "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0a"
            "HBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIy"
            "MjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAEDASIA"
            "AhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQA"
            "AAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3"
            "ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWm"
            "p6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/9oADAMB"
            "AAIRAxEAPwD3+iiigD//2Q=="
        )


# =====================================================
# 1. Health
# =====================================================
class TestHealth:
    def test_api_root_ok(self, http):
        r = http.get(f"{API}/", timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d.get("status") == "ok"
        assert d.get("service") == "loan-wizard"
        assert "time" in d


# =====================================================
# 2. Prompts
# =====================================================
class TestPrompts:
    def test_get_prompts_returns_five(self, http):
        r = http.get(f"{API}/prompts", timeout=15)
        assert r.status_code == 200
        data = r.json()
        assert "prompts" in data
        assert isinstance(data["prompts"], list)
        assert len(data["prompts"]) == 5
        keys = [p["key"] for p in data["prompts"]]
        assert keys == ["consent", "employment", "income", "loan_purpose", "financials"]
        for p in data["prompts"]:
            assert "question" in p and isinstance(p["question"], str) and len(p["question"]) > 10


# =====================================================
# 3. Sessions CRUD + consent
# =====================================================
class TestSessions:
    def test_create_session_returns_uuid_and_prompts(self, http, user_headers):
        r = http.post(f"{API}/sessions", json={"applicant_name": "TEST_User Alpha"}, headers=user_headers, timeout=20)
        assert r.status_code == 200, r.text
        data = r.json()
        sid = data.get("session_id")
        assert sid and isinstance(sid, str)
        uuid.UUID(sid)  # raises if not uuid
        assert len(data.get("prompts", [])) == 5
        pytest.shared_session_id = sid

    def test_get_session_returns_doc_no_mongo_id(self, http):
        sid = pytest.shared_session_id
        r = http.get(f"{API}/sessions/{sid}", timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert d["session_id"] == sid
        assert "_id" not in d
        assert d["status"] == "started"
        assert d["answers"] == []

    def test_get_unknown_session_returns_404(self, http):
        r = http.get(f"{API}/sessions/{uuid.uuid4()}", timeout=15)
        assert r.status_code == 404

    def test_consent_transitions_status_to_recording(self, http):
        sid = pytest.shared_session_id
        r = http.post(
            f"{API}/sessions/{sid}/consent",
            json={"consent_given": True, "consent_text": "I consent"},
            timeout=15,
        )
        assert r.status_code == 200
        assert r.json().get("ok") is True
        # verify persistence
        g = http.get(f"{API}/sessions/{sid}", timeout=15).json()
        assert g["status"] == "recording"
        assert g["consent"]["given"] is True
        assert g["consent"]["text"] == "I consent"

    def test_consent_unknown_session_returns_404(self, http):
        r = http.post(
            f"{API}/sessions/{uuid.uuid4()}/consent",
            json={"consent_given": True, "consent_text": "I consent"},
            timeout=15,
        )
        assert r.status_code == 404


# =====================================================
# 4. TTS
# =====================================================
class TestTTS:
    def test_tts_returns_audio_base64(self, http):
        r = http.post(f"{API}/tts", json={"text": "Welcome to Poonawalla Fincorp."}, timeout=60)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("mime") == "audio/mpeg"
        b64 = d.get("audio_base64", "")
        assert isinstance(b64, str) and len(b64) > 500
        raw = base64.b64decode(b64)
        assert len(raw) > 500  # real mp3 payload

    def test_tts_empty_text_rejected(self, http):
        r = http.post(f"{API}/tts", json={"text": "   "}, timeout=15)
        assert r.status_code == 400


# =====================================================
# 5. Answer upload (Whisper)
# =====================================================
class TestAnswerUpload:
    def test_answer_unknown_session_404(self, http):
        files = {"audio": ("a.wav", _silent_wav_bytes(), "audio/wav")}
        r = http.post(
            f"{API}/sessions/{uuid.uuid4()}/answer",
            data={"prompt_index": 0},
            files=files,
            timeout=30,
        )
        assert r.status_code == 404

    def test_answer_invalid_prompt_index(self, http):
        sid = pytest.shared_session_id
        files = {"audio": ("a.wav", _silent_wav_bytes(), "audio/wav")}
        r = http.post(
            f"{API}/sessions/{sid}/answer",
            data={"prompt_index": 99},
            files=files,
            timeout=30,
        )
        assert r.status_code == 400

    def test_answer_empty_audio(self, http):
        sid = pytest.shared_session_id
        files = {"audio": ("a.wav", b"", "audio/wav")}
        r = http.post(
            f"{API}/sessions/{sid}/answer",
            data={"prompt_index": 0},
            files=files,
            timeout=30,
        )
        assert r.status_code == 400

    def test_answer_valid_whisper_transcription(self, http):
        sid = pytest.shared_session_id
        files = {"audio": ("a.wav", _silent_wav_bytes(0.8), "audio/wav")}
        r = http.post(
            f"{API}/sessions/{sid}/answer",
            data={"prompt_index": 0},
            files=files,
            timeout=90,
        )
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("ok") is True
        # Critical: transcript must be a plain string, not a TranscriptionResponse object
        assert isinstance(d.get("transcript"), str)
        assert "answer" in d
        assert d["answer"]["index"] == 0
        assert d["answer"]["key"] == "consent"
        assert isinstance(d["answer"]["transcript"], str)
        # Verify persisted
        g = http.get(f"{API}/sessions/{sid}", timeout=15).json()
        assert len(g["answers"]) >= 1
        assert any(a["index"] == 0 for a in g["answers"])

    def test_answer_replace_by_index(self, http):
        sid = pytest.shared_session_id
        files = {"audio": ("a.wav", _silent_wav_bytes(0.5), "audio/wav")}
        # submit same index again
        r = http.post(
            f"{API}/sessions/{sid}/answer",
            data={"prompt_index": 0},
            files=files,
            timeout=90,
        )
        assert r.status_code == 200
        g = http.get(f"{API}/sessions/{sid}", timeout=15).json()
        # Only one answer at index 0
        idx0_count = sum(1 for a in g["answers"] if a["index"] == 0)
        assert idx0_count == 1


# =====================================================
# 6. Frame upload (vision age estimation)
# =====================================================
class TestFrameUpload:
    def test_frame_unknown_session_404(self, http):
        files = {"frame": ("f.jpg", _tiny_jpeg_bytes(), "image/jpeg")}
        r = http.post(f"{API}/sessions/{uuid.uuid4()}/frame", files=files, timeout=60)
        assert r.status_code == 404

    def test_frame_empty_rejected(self, http):
        sid = pytest.shared_session_id
        files = {"frame": ("f.jpg", b"", "image/jpeg")}
        r = http.post(f"{API}/sessions/{sid}/frame", files=files, timeout=30)
        assert r.status_code == 400

    def test_frame_vision_age_estimate_shape(self, http):
        sid = pytest.shared_session_id
        files = {"frame": ("f.jpg", _tiny_jpeg_bytes(), "image/jpeg")}
        r = http.post(f"{API}/sessions/{sid}/frame", files=files, timeout=120)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("ok") is True
        age = d.get("age_estimate") or {}
        # With tiny 1x1 image, model may or may not return perfect schema; accept either clean dict or _raw fallback
        if "_raw" not in age:
            for k in ["age_min", "age_max", "confidence", "face_detected"]:
                assert k in age, f"age_estimate missing {k}: {age}"


# =====================================================
# 7. Full /process pipeline with injected rich transcript
# =====================================================
class TestProcessPipeline:
    @pytest.fixture(scope="class")
    def rich_session_id(self, http, user_headers):
        # Create a fresh session (auth-gated)
        r = http.post(f"{API}/sessions", json={"applicant_name": "TEST_Rahul Sharma"}, headers=user_headers, timeout=20)
        assert r.status_code == 200
        sid = r.json()["session_id"]

        # Inject rich answers + consent + age directly via MongoDB
        rich_answers = [
            {"index": 0, "key": "consent", "question": "consent", "transcript": "My name is Rahul Sharma and I consent to this video based loan application.", "at": "2026-01-01T00:00:00Z", "audio_size_bytes": 1},
            {"index": 1, "key": "employment", "question": "employment", "transcript": "I am a salaried software engineer working at Infosys in Pune for the last 5 years.", "at": "2026-01-01T00:00:00Z", "audio_size_bytes": 1},
            {"index": 2, "key": "income", "question": "income", "transcript": "My monthly income is approximately 1.2 lakh rupees. I don't have any other income sources.", "at": "2026-01-01T00:00:00Z", "audio_size_bytes": 1},
            {"index": 3, "key": "loan_purpose", "question": "loan_purpose", "transcript": "I want a personal loan of 8 lakh rupees for home renovation.", "at": "2026-01-01T00:00:00Z", "audio_size_bytes": 1},
            {"index": 4, "key": "financials", "question": "financials", "transcript": "I currently have one existing EMI of 12 thousand rupees for a car loan.", "at": "2026-01-01T00:00:00Z", "audio_size_bytes": 1},
        ]

        async def _inject():
            client = AsyncIOMotorClient(MONGO_URL)
            db = client[DB_NAME]
            await db.sessions.update_one(
                {"session_id": sid},
                {"$set": {
                    "answers": rich_answers,
                    "consent": {"given": True, "text": "I consent", "at": "2026-01-01T00:00:00Z"},
                    "age_estimate": {"age_min": 28, "age_max": 34, "confidence": "medium", "face_detected": True, "notes": "synthetic"},
                    "status": "recording",
                }},
            )
            client.close()

        asyncio.get_event_loop().run_until_complete(_inject())
        return sid

    def test_process_no_answers_400(self, http, user_headers):
        r = http.post(f"{API}/sessions", json={"applicant_name": "TEST_Empty"}, headers=user_headers, timeout=20)
        sid = r.json()["session_id"]
        r2 = http.post(f"{API}/sessions/{sid}/process", timeout=30)
        assert r2.status_code == 400

    def test_process_full_pipeline(self, http, rich_session_id):
        sid = rich_session_id
        r = http.post(f"{API}/sessions/{sid}/process", timeout=240)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d.get("ok") is True
        assert d.get("status") == "completed"

        # ai_trace must have 3 steps
        trace = d.get("ai_trace", [])
        assert len(trace) == 3
        step_names = [t["step"] for t in trace]
        assert step_names == ["extract", "risk", "offer"]

        # offer shape
        offer = d.get("offer") or {}
        assert offer.get("decision") in ("APPROVED", "CONDITIONAL", "REJECTED")
        primary = offer.get("primary") or {}
        for k in ["product_code", "product_name", "approved_amount_inr", "tenure_months",
                  "interest_rate_pa", "monthly_emi_inr", "processing_fee_inr"]:
            assert k in primary, f"primary missing {k}: {primary}"
        alts = offer.get("alternatives")
        assert isinstance(alts, list)
        assert len(alts) <= 2
        assert isinstance(offer.get("rationale", ""), str) and len(offer["rationale"]) > 10
        assert isinstance(offer.get("personalised_tips", []), list)
        assert isinstance(offer.get("confidence"), (int, float))

        # For this rich profile, expect APPROVED with >0 amount
        assert offer["decision"] == "APPROVED", f"Expected APPROVED, got {offer['decision']}"
        assert primary["approved_amount_inr"] > 0
        # Rationale should contain applicant first name "Rahul"
        assert "Rahul" in offer["rationale"], f"Rationale missing first name: {offer['rationale']}"

    def test_process_persisted(self, http, rich_session_id):
        sid = rich_session_id
        g = http.get(f"{API}/sessions/{sid}", timeout=15).json()
        assert g["status"] == "completed"
        assert g["offer"]["decision"] == "APPROVED"
        assert len(g["ai_trace"]) == 3


# =====================================================
# 8. Admin auth + endpoints
# =====================================================
class TestAdmin:
    def test_admin_login_success(self, http):
        r = http.post(f"{API}/admin/login", json={"username": "admin", "password": "admin123"}, timeout=15)
        assert r.status_code == 200
        d = r.json()
        assert "token" in d
        assert d["username"] == "admin"

    def test_admin_login_wrong_password(self, http):
        r = http.post(f"{API}/admin/login", json={"username": "admin", "password": "wrong"}, timeout=15)
        assert r.status_code == 401

    def test_admin_sessions_requires_auth(self, http):
        r = http.get(f"{API}/admin/sessions", timeout=15)
        assert r.status_code == 401

    def test_admin_sessions_list(self, http, admin_token):
        r = http.get(f"{API}/admin/sessions", headers={"Authorization": f"Bearer {admin_token}"}, timeout=20)
        assert r.status_code == 200
        d = r.json()
        assert "items" in d and isinstance(d["items"], list)
        assert "kpis" in d
        for k in ["total", "completed", "in_progress", "approved"]:
            assert k in d["kpis"]
            assert isinstance(d["kpis"][k], int)
        # ensure no mongo _id leaks
        for item in d["items"][:5]:
            assert "_id" not in item

    def test_admin_sessions_status_filter(self, http, admin_token):
        r = http.get(
            f"{API}/admin/sessions?status=completed",
            headers={"Authorization": f"Bearer {admin_token}"},
            timeout=20,
        )
        assert r.status_code == 200
        for item in r.json()["items"]:
            assert item["status"] == "completed"

    def test_admin_session_detail_requires_auth(self, http):
        r = http.get(f"{API}/admin/sessions/{pytest.shared_session_id}", timeout=15)
        assert r.status_code == 401

    def test_admin_session_detail(self, http, admin_token):
        sid = pytest.shared_session_id
        r = http.get(
            f"{API}/admin/sessions/{sid}",
            headers={"Authorization": f"Bearer {admin_token}"},
            timeout=15,
        )
        assert r.status_code == 200
        d = r.json()
        assert d["session_id"] == sid
        assert "_id" not in d
        assert "answers" in d

    def test_admin_unknown_session_404(self, http, admin_token):
        r = http.get(
            f"{API}/admin/sessions/{uuid.uuid4()}",
            headers={"Authorization": f"Bearer {admin_token}"},
            timeout=15,
        )
        assert r.status_code == 404


# =====================================================
# 9. Seed sanity (via MongoDB)
# =====================================================
class TestSeedData:
    def test_products_seeded(self):
        async def _check():
            client = AsyncIOMotorClient(MONGO_URL)
            db = client[DB_NAME]
            codes = await db.products.distinct("code")
            client.close()
            return set(codes)

        codes = asyncio.get_event_loop().run_until_complete(_check())
        assert {"PL_PRIME", "PL_FLEX", "BL_GROW"}.issubset(codes)

    def test_admin_seeded(self):
        async def _check():
            client = AsyncIOMotorClient(MONGO_URL)
            db = client[DB_NAME]
            u = await db.admins.find_one({"username": "admin"})
            client.close()
            return u

        u = asyncio.get_event_loop().run_until_complete(_check())
        assert u is not None
        assert "password_hash" in u



# =====================================================
# 10. Auth: Email + Password Signup / Login
# =====================================================
class TestAuthSignupLogin:
    def test_signup_new_user_returns_token_and_public_user(self, http):
        suffix = uuid.uuid4().hex[:8]
        digits = f"{uuid.uuid4().int % 10**8:08d}"
        email = f"test_signup_{suffix}@example.com"
        payload = {
            "email": email,
            "password": "Pass@12345",
            "full_name": "TEST Signup User",
            "phone": f"+91{digits}",
        }
        r = http.post(f"{API}/auth/signup", json=payload, timeout=30)
        assert r.status_code == 200, r.text
        d = r.json()
        assert "token" in d and isinstance(d["token"], str) and len(d["token"]) > 20
        # JWT has 3 dot-separated segments
        assert d["token"].count(".") == 2
        user = d["user"]
        assert user["email"] == email
        assert user["full_name"] == "TEST Signup User"
        assert user["user_id"].startswith("user_")
        assert user["email_verified"] is False
        assert user["phone_verified"] is False
        assert user["auth_provider"] == "password"
        assert "created_at" in user
        # password_hash must NEVER be exposed
        assert "password_hash" not in user
        assert "_id" not in user

    def test_signup_duplicate_email_returns_409(self, http, user_creds):
        # user_creds fixture already signed up in user_token; re-using email must 409
        r = http.post(f"{API}/auth/signup", json=user_creds, timeout=20)
        assert r.status_code == 409

    def test_signup_invalid_phone_format_returns_400(self, http):
        r = http.post(f"{API}/auth/signup", json={
            "email": f"bad_phone_{uuid.uuid4().hex[:6]}@example.com",
            "password": "Pass@12345",
            "full_name": "TEST Bad Phone",
            "phone": "notaphone",
        }, timeout=20)
        assert r.status_code == 400

    def test_signup_invalid_email_returns_422(self, http):
        r = http.post(f"{API}/auth/signup", json={
            "email": "not-an-email",
            "password": "Pass@12345",
            "full_name": "TEST Bad Email",
        }, timeout=20)
        assert r.status_code == 422

    def test_signup_short_password_returns_422(self, http):
        r = http.post(f"{API}/auth/signup", json={
            "email": f"short_pw_{uuid.uuid4().hex[:6]}@example.com",
            "password": "abc",
            "full_name": "TEST Short PW",
        }, timeout=20)
        assert r.status_code == 422

    def test_login_success_returns_token(self, http, user_creds):
        r = http.post(f"{API}/auth/login", json={
            "email": user_creds["email"],
            "password": user_creds["password"],
        }, timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        assert "token" in d and d["token"].count(".") == 2
        assert d["user"]["email"] == user_creds["email"]
        assert "password_hash" not in d["user"]

    def test_login_wrong_password_returns_401(self, http, user_creds):
        r = http.post(f"{API}/auth/login", json={
            "email": user_creds["email"],
            "password": "WrongPassword!",
        }, timeout=20)
        assert r.status_code == 401

    def test_login_unknown_email_returns_401(self, http):
        r = http.post(f"{API}/auth/login", json={
            "email": f"nobody_{uuid.uuid4().hex}@example.com",
            "password": "whatever123",
        }, timeout=20)
        assert r.status_code == 401


# =====================================================
# 11. Auth: /auth/me and /auth/logout
# =====================================================
class TestAuthMeLogout:
    def test_me_with_bearer_returns_user(self, http, user_headers, user_creds):
        r = http.get(f"{API}/auth/me", headers=user_headers, timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["email"] == user_creds["email"]
        assert "password_hash" not in d
        assert "_id" not in d
        assert d["user_id"].startswith("user_")

    def test_me_without_auth_returns_401(self, http):
        r = http.get(f"{API}/auth/me", timeout=15)
        assert r.status_code == 401

    def test_me_with_bad_bearer_returns_401(self, http):
        r = http.get(f"{API}/auth/me", headers={"Authorization": "Bearer invalid.jwt.token"}, timeout=15)
        assert r.status_code == 401

    def test_me_with_cookie_session_token(self, http, user_creds):
        """Manual cookie-path test: insert user + user_sessions doc directly, call /auth/me with cookie."""
        from datetime import datetime, timezone, timedelta

        async def _inject():
            client = AsyncIOMotorClient(MONGO_URL)
            db = client[DB_NAME]
            uid = f"user_cookie_{uuid.uuid4().hex[:10]}"
            tok = f"TEST_SESS_{uuid.uuid4().hex}"
            await db.users.insert_one({
                "user_id": uid,
                "email": f"cookie_{uid}@example.com",
                "full_name": "TEST Cookie User",
                "picture": None,
                "phone": None,
                "password_hash": None,
                "auth_provider": "google",
                "email_verified": True,
                "phone_verified": False,
                "created_at": datetime.now(timezone.utc).isoformat(),
            })
            await db.user_sessions.insert_one({
                "user_id": uid,
                "session_token": tok,
                "expires_at": datetime.now(timezone.utc) + timedelta(days=7),
                "created_at": datetime.now(timezone.utc),
                "source": "test",
            })
            client.close()
            return uid, tok

        uid, tok = asyncio.get_event_loop().run_until_complete(_inject())
        r = requests.get(f"{API}/auth/me", cookies={"session_token": tok}, timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["user_id"] == uid
        assert d["auth_provider"] == "google"
        assert "password_hash" not in d
        pytest.shared_cookie_token = tok

    def test_logout_clears_cookie_session(self, http):
        tok = getattr(pytest, "shared_cookie_token", None)
        if not tok:
            pytest.skip("no cookie token from previous test")
        r = requests.post(f"{API}/auth/logout", cookies={"session_token": tok}, timeout=15)
        assert r.status_code in (200, 204)
        # Subsequent /me with same cookie must 401
        r2 = requests.get(f"{API}/auth/me", cookies={"session_token": tok}, timeout=15)
        assert r2.status_code == 401


# =====================================================
# 12. Auth: Emergent Google session exchange
# =====================================================
class TestAuthEmergentSession:
    def test_session_with_bogus_id_returns_401(self, http):
        r = http.post(f"{API}/auth/session", json={"session_id": "BOGUS_NOT_A_REAL_EMERGENT_SESSION"}, timeout=30)
        assert r.status_code == 401


# =====================================================
# 13. Auth: Phone OTP send/verify
# =====================================================
class TestAuthOTP:
    def test_otp_send_requires_auth(self, http):
        r = http.post(f"{API}/auth/otp/send", json={"phone": "+919876500011"}, timeout=15)
        assert r.status_code == 401

    def test_otp_send_invalid_phone_returns_400(self, http, user_headers):
        r = http.post(f"{API}/auth/otp/send", json={"phone": "abc"}, headers=user_headers, timeout=15)
        assert r.status_code == 400

    def test_otp_send_dev_mode_returns_debug_code(self, http, user_headers):
        # Fresh phone avoids rate limit clash with other tests
        phone = f"+9198765{uuid.uuid4().int % 100000:05d}"
        r = http.post(f"{API}/auth/otp/send", json={"phone": phone}, headers=user_headers, timeout=15)
        assert r.status_code == 200, r.text
        d = r.json()
        assert d["sent"] is True
        assert d["provider"] == "dev-console"
        assert isinstance(d["debug_code"], str) and re.fullmatch(r"[0-9]{6}", d["debug_code"])

    def test_otp_verify_success_flips_phone_verified(self, http, user_headers):
        phone = f"+9198761{uuid.uuid4().int % 100000:05d}"
        r = http.post(f"{API}/auth/otp/send", json={"phone": phone}, headers=user_headers, timeout=15)
        assert r.status_code == 200
        code = r.json()["debug_code"]
        assert code
        v = http.post(f"{API}/auth/otp/verify", json={"phone": phone, "code": code}, headers=user_headers, timeout=15)
        assert v.status_code == 200, v.text
        d = v.json()
        assert d["ok"] is True
        assert d["phone_verified"] is True
        assert d["user"]["phone_verified"] is True
        assert d["user"]["phone"] == phone
        # Verify via /me persistence
        me = http.get(f"{API}/auth/me", headers=user_headers, timeout=15).json()
        assert me["phone_verified"] is True

    def test_otp_verify_bad_code_length_400(self, http, user_headers):
        r = http.post(f"{API}/auth/otp/verify", json={"phone": "+919876500099", "code": "12"}, headers=user_headers, timeout=15)
        assert r.status_code == 400

    def test_otp_verify_no_otp_found_400(self, http, user_headers):
        phone = f"+9198762{uuid.uuid4().int % 100000:05d}"
        r = http.post(f"{API}/auth/otp/verify", json={"phone": phone, "code": "000000"}, headers=user_headers, timeout=15)
        assert r.status_code == 400

    def test_otp_verify_wrong_code_400(self, http, user_headers):
        phone = f"+9198763{uuid.uuid4().int % 100000:05d}"
        s = http.post(f"{API}/auth/otp/send", json={"phone": phone}, headers=user_headers, timeout=15)
        assert s.status_code == 200
        correct = s.json()["debug_code"]
        wrong = "000000" if correct != "000000" else "111111"
        v = http.post(f"{API}/auth/otp/verify", json={"phone": phone, "code": wrong}, headers=user_headers, timeout=15)
        assert v.status_code == 400

    def test_otp_rate_limit_after_3_requests(self, http, user_headers):
        phone = f"+9198764{uuid.uuid4().int % 100000:05d}"
        for _ in range(3):
            r = http.post(f"{API}/auth/otp/send", json={"phone": phone}, headers=user_headers, timeout=15)
            assert r.status_code == 200
        r4 = http.post(f"{API}/auth/otp/send", json={"phone": phone}, headers=user_headers, timeout=15)
        assert r4.status_code == 429


# =====================================================
# 14. Auth-gated /api/sessions and GET /api/my/sessions
# =====================================================
class TestAuthGatedSessions:
    def test_create_session_without_auth_returns_401(self, http):
        r = http.post(f"{API}/sessions", json={"applicant_name": "TEST Unauthorized"}, timeout=15)
        assert r.status_code == 401

    def test_create_session_with_auth_stamps_user_id(self, http, user_headers, user_token):
        r = http.post(f"{API}/sessions", json={"applicant_name": "TEST Auth Session"}, headers=user_headers, timeout=20)
        assert r.status_code == 200, r.text
        sid = r.json()["session_id"]
        # Fetch via public (non-gated) lookup
        g = http.get(f"{API}/sessions/{sid}", timeout=15).json()
        assert g["session_id"] == sid
        # Verify user_id stamped
        import jwt as _jwt
        # Decode WITHOUT verify to extract sub (just for cross-check with response)
        uid_from_token = _jwt.decode(user_token, options={"verify_signature": False}).get("sub")
        assert g.get("user_id") == uid_from_token

    def test_my_sessions_requires_auth(self, http):
        r = http.get(f"{API}/my/sessions", timeout=15)
        assert r.status_code == 401

    def test_my_sessions_filters_by_user(self, http, user_headers, user_token):
        # Ensure at least one session exists for this user
        http.post(f"{API}/sessions", json={"applicant_name": "TEST My Filter"}, headers=user_headers, timeout=20)
        r = http.get(f"{API}/my/sessions", headers=user_headers, timeout=20)
        assert r.status_code == 200, r.text
        d = r.json()
        assert "items" in d and isinstance(d["items"], list)
        assert len(d["items"]) >= 1
        import jwt as _jwt
        uid = _jwt.decode(user_token, options={"verify_signature": False}).get("sub")
        # All items should belong to this user
        for it in d["items"]:
            assert it.get("user_id") == uid
            assert "_id" not in it

    def test_my_sessions_isolation_between_users(self, http):
        """Two users should see disjoint session lists."""
        s1 = uuid.uuid4().hex[:8]
        s2 = uuid.uuid4().hex[:8]
        d1 = f"{uuid.uuid4().int % 10**8:08d}"
        d2 = f"{uuid.uuid4().int % 10**8:08d}"
        u1 = http.post(f"{API}/auth/signup", json={
            "email": f"iso1_{s1}@example.com", "password": "Pass@12345",
            "full_name": "TEST Iso1", "phone": f"+91{d1}"}, timeout=20).json()
        u2 = http.post(f"{API}/auth/signup", json={
            "email": f"iso2_{s2}@example.com", "password": "Pass@12345",
            "full_name": "TEST Iso2", "phone": f"+91{d2}"}, timeout=20).json()
        h1 = {"Authorization": f"Bearer {u1['token']}"}
        h2 = {"Authorization": f"Bearer {u2['token']}"}
        r1 = http.post(f"{API}/sessions", json={"applicant_name": "TEST Iso1 Session"}, headers=h1, timeout=20)
        assert r1.status_code == 200
        sid1 = r1.json()["session_id"]
        ml2 = http.get(f"{API}/my/sessions", headers=h2, timeout=20).json()
        assert all(it["session_id"] != sid1 for it in ml2["items"])


# =====================================================
# 15. Public (non-auth-gated) session lookup endpoints still work
# =====================================================
class TestPublicSessionLookup:
    def test_session_lookup_unauth(self, http, user_headers):
        # Create with auth
        r = http.post(f"{API}/sessions", json={"applicant_name": "TEST Public Lookup"}, headers=user_headers, timeout=20)
        sid = r.json()["session_id"]
        # Lookup without auth should succeed (per design)
        g = http.get(f"{API}/sessions/{sid}", timeout=15)
        assert g.status_code == 200
        assert g.json()["session_id"] == sid


# =====================================================
# 16. MongoDB indexes sanity
# =====================================================
class TestMongoIndexes:
    def test_users_email_unique_index(self):
        async def _idx():
            client = AsyncIOMotorClient(MONGO_URL)
            db = client[DB_NAME]
            info = await db.users.index_information()
            sess_info = await db.user_sessions.index_information()
            client.close()
            return info, sess_info

        info, sess_info = asyncio.get_event_loop().run_until_complete(_idx())
        # email unique
        email_idx = [v for v in info.values() if any(k[0] == "email" for k in v.get("key", []))]
        assert email_idx and email_idx[0].get("unique") is True
        # session_token unique
        tok_idx = [v for v in sess_info.values() if any(k[0] == "session_token" for k in v.get("key", []))]
        assert tok_idx and tok_idx[0].get("unique") is True
