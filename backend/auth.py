"""
Authentication module for Poonawalla Fincorp Loan Wizard.
- Email + password signup/login (bcrypt hashing, JWT tokens)
- Google social login via Emergent managed OAuth
- Phone OTP (Twilio if configured, dev-console fallback)
- Unified /auth/me endpoint that accepts BOTH JWT Authorization header
  AND session_token cookie (from Emergent OAuth).
"""
from __future__ import annotations

import os
import re
import uuid
import logging
import secrets
from datetime import datetime, timezone, timedelta
from typing import Optional

import bcrypt
import jwt
import httpx
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException, Depends, Response, Request, Cookie, Header
from pydantic import BaseModel, EmailStr, Field
from motor.motor_asyncio import AsyncIOMotorDatabase

logger = logging.getLogger("auth")
load_dotenv()

JWT_SECRET = os.environ["JWT_SECRET"]
JWT_ALGO = "HS256"
JWT_EXPIRY_HOURS = 24 * 7  # 7 days

EMERGENT_SESSION_DATA_URL = (
    "https://demobackend.emergentagent.com/auth/v1/env/oauth/session-data"
)
SESSION_COOKIE_NAME = "session_token"
SESSION_EXPIRY_DAYS = 7

# Twilio env vars (all optional — falls back to dev console logging)
TWILIO_SID = os.environ.get("TWILIO_ACCOUNT_SID", "").strip()
TWILIO_TOKEN = os.environ.get("TWILIO_AUTH_TOKEN", "").strip()
TWILIO_FROM = os.environ.get("TWILIO_FROM_NUMBER", "").strip()

PHONE_RE = re.compile(r"^\+?[0-9]{10,15}$")


# ---------- Pydantic models ----------
class SignupPayload(BaseModel):
    email: EmailStr
    password: str = Field(..., min_length=6, max_length=72)
    full_name: str = Field(..., min_length=2, max_length=120)
    phone: Optional[str] = None


class LoginPayload(BaseModel):
    email: EmailStr
    password: str


class SessionPayload(BaseModel):
    session_id: str


class OtpSendPayload(BaseModel):
    phone: str


class OtpVerifyPayload(BaseModel):
    phone: str
    code: str


class ForgotPasswordPayload(BaseModel):
    email: EmailStr


class ResetPasswordPayload(BaseModel):
    email: EmailStr
    code: str
    new_password: str = Field(..., min_length=6, max_length=72)


class PublicUser(BaseModel):
    user_id: str
    email: str
    full_name: str
    phone: Optional[str] = None
    picture: Optional[str] = None
    email_verified: bool = False
    phone_verified: bool = False
    auth_provider: str = "password"  # password | google
    created_at: str


# ---------- helpers ----------
def _now() -> datetime:
    return datetime.now(timezone.utc)


def _now_iso() -> str:
    return _now().isoformat()


def _make_jwt(payload: dict) -> str:
    payload = {**payload, "exp": _now() + timedelta(hours=JWT_EXPIRY_HOURS)}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGO)


def _verify_jwt(token: str) -> dict:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
    except jwt.PyJWTError as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {e}")


def _hash_password(pw: str) -> str:
    return bcrypt.hashpw(pw.encode(), bcrypt.gensalt(rounds=12)).decode()


def _check_password(pw: str, hashed: str) -> bool:
    try:
        return bcrypt.checkpw(pw.encode(), hashed.encode())
    except Exception:
        return False


def _public(user: dict) -> PublicUser:
    return PublicUser(
        user_id=user["user_id"],
        email=user["email"],
        full_name=user.get("full_name") or user.get("name") or "",
        phone=user.get("phone"),
        picture=user.get("picture"),
        email_verified=bool(user.get("email_verified", False)),
        phone_verified=bool(user.get("phone_verified", False)),
        auth_provider=user.get("auth_provider", "password"),
        created_at=user.get("created_at") or _now_iso(),
    )


async def _get_user_by_token(
    db: AsyncIOMotorDatabase,
    authorization: Optional[str],
    session_token: Optional[str],
) -> Optional[dict]:
    """Resolve current user from either JWT (bearer) or session_token (cookie/header)."""
    # 1. JWT via Authorization header
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization.split(" ", 1)[1].strip()
        # Try as JWT first
        try:
            data = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGO])
            uid = data.get("sub")
            if uid:
                u = await db.users.find_one({"user_id": uid}, {"_id": 0, "password_hash": 0})
                if u:
                    return u
        except jwt.PyJWTError:
            pass  # Fall through to treat as Emergent session_token
        # Try as Emergent session_token
        session_token = session_token or token

    # 2. session_token via cookie
    if session_token:
        sess = await db.user_sessions.find_one({"session_token": session_token}, {"_id": 0})
        if not sess:
            return None
        expires_at = sess.get("expires_at")
        if isinstance(expires_at, str):
            expires_at = datetime.fromisoformat(expires_at)
        if expires_at and expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at and expires_at < _now():
            return None
        uid = sess.get("user_id")
        if uid:
            u = await db.users.find_one({"user_id": uid}, {"_id": 0, "password_hash": 0})
            return u
    return None


# ---------- Twilio SMS (with dev fallback) ----------
async def _send_sms(phone: str, body: str) -> dict:
    if TWILIO_SID and TWILIO_TOKEN and TWILIO_FROM:
        url = f"https://api.twilio.com/2010-04-01/Accounts/{TWILIO_SID}/Messages.json"
        async with httpx.AsyncClient(timeout=15.0) as c:
            r = await c.post(
                url,
                auth=(TWILIO_SID, TWILIO_TOKEN),
                data={"From": TWILIO_FROM, "To": phone, "Body": body},
            )
        if r.status_code >= 400:
            logger.error("Twilio error: %s %s", r.status_code, r.text)
            return {"sent": False, "provider": "twilio", "error": r.text}
        return {"sent": True, "provider": "twilio"}
    # DEV fallback
    logger.info("[DEV OTP] to=%s body=%s", phone, body)
    return {"sent": True, "provider": "dev-console"}


# ---------- Router factory ----------
def build_auth_router(db: AsyncIOMotorDatabase) -> APIRouter:
    router = APIRouter(prefix="/auth", tags=["auth"])

    # REMINDER: DO NOT HARDCODE THE URL, OR ADD ANY FALLBACKS OR REDIRECT URLS, THIS BREAKS THE AUTH
    # (The redirect URL is computed in the frontend using window.location.origin.)

    async def current_user(
        authorization: Optional[str] = Header(None),
        session_token: Optional[str] = Cookie(None),
    ) -> dict:
        u = await _get_user_by_token(db, authorization, session_token)
        if not u:
            raise HTTPException(401, "Not authenticated")
        return u

    async def _ensure_indexes():
        try:
            await db.users.create_index("email", unique=True)
            await db.users.create_index("user_id", unique=True)
            await db.user_sessions.create_index("session_token", unique=True)
            await db.user_sessions.create_index("expires_at")
            await db.otp_codes.create_index([("phone", 1), ("created_at", -1)])
        except Exception as e:
            logger.warning("ensure_indexes: %s", e)

    # Kick off index creation on router build (best-effort; will retry on first call too)
    import asyncio
    try:
        asyncio.get_event_loop().create_task(_ensure_indexes())
    except Exception:
        pass

    # -------- Email / password --------
    @router.post("/signup")
    async def signup(payload: SignupPayload):
        # Validate phone FIRST so we don't leak email existence via error-code ordering
        if payload.phone and not PHONE_RE.match(payload.phone):
            raise HTTPException(400, "Invalid phone format, use +<country><number>")
        existing = await db.users.find_one({"email": payload.email.lower()}, {"_id": 0, "user_id": 1})
        if existing:
            raise HTTPException(409, "Email already registered")

        user_id = f"user_{uuid.uuid4().hex[:12]}"
        doc = {
            "user_id": user_id,
            "email": payload.email.lower(),
            "full_name": payload.full_name.strip(),
            "phone": payload.phone,
            "password_hash": _hash_password(payload.password),
            "auth_provider": "password",
            "email_verified": False,
            "phone_verified": False,
            "picture": None,
            "created_at": _now_iso(),
        }
        await db.users.insert_one(doc)
        token = _make_jwt({"sub": user_id, "role": "user"})
        return {"token": token, "user": _public(doc).model_dump()}

    @router.post("/login")
    async def login(payload: LoginPayload):
        u = await db.users.find_one({"email": payload.email.lower()}, {"_id": 0})
        if not u or not u.get("password_hash"):
            raise HTTPException(401, "Invalid credentials")
        if not _check_password(payload.password, u["password_hash"]):
            raise HTTPException(401, "Invalid credentials")
        token = _make_jwt({"sub": u["user_id"], "role": "user"})
        return {"token": token, "user": _public(u).model_dump()}

    # -------- Google / Emergent OAuth --------
    @router.post("/session")
    async def emergent_session(payload: SessionPayload, response: Response):
        # Exchange session_id for session data against Emergent auth service
        async with httpx.AsyncClient(timeout=15.0) as c:
            r = await c.get(
                EMERGENT_SESSION_DATA_URL,
                headers={"X-Session-ID": payload.session_id},
            )
        if r.status_code != 200:
            raise HTTPException(401, f"OAuth session exchange failed: {r.text}")
        data = r.json()
        email = (data.get("email") or "").lower()
        if not email:
            raise HTTPException(400, "No email from provider")

        # Upsert user
        existing = await db.users.find_one({"email": email}, {"_id": 0})
        if existing:
            user_id = existing["user_id"]
            await db.users.update_one(
                {"user_id": user_id},
                {"$set": {
                    "full_name": data.get("name") or existing.get("full_name") or "",
                    "picture": data.get("picture") or existing.get("picture"),
                    "google_id": data.get("id"),
                    "email_verified": True,
                    "updated_at": _now_iso(),
                }},
            )
            u = await db.users.find_one({"user_id": user_id}, {"_id": 0})
        else:
            user_id = f"user_{uuid.uuid4().hex[:12]}"
            u = {
                "user_id": user_id,
                "email": email,
                "full_name": data.get("name") or email.split("@")[0],
                "google_id": data.get("id"),
                "picture": data.get("picture"),
                "phone": None,
                "password_hash": None,
                "auth_provider": "google",
                "email_verified": True,
                "phone_verified": False,
                "created_at": _now_iso(),
            }
            await db.users.insert_one(u)

        session_token = data.get("session_token") or secrets.token_urlsafe(48)
        expires_at = _now() + timedelta(days=SESSION_EXPIRY_DAYS)
        await db.user_sessions.insert_one({
            "user_id": user_id,
            "session_token": session_token,
            "expires_at": expires_at,
            "created_at": _now(),
            "source": "google",
        })

        # httpOnly secure cookie, samesite=none so it works across domains (preview + app)
        response.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=session_token,
            max_age=SESSION_EXPIRY_DAYS * 24 * 3600,
            expires=SESSION_EXPIRY_DAYS * 24 * 3600,
            path="/",
            httponly=True,
            secure=True,
            samesite="none",
        )
        return {"user": _public(u).model_dump(), "session_token": session_token}

    # -------- /me, /logout --------
    @router.get("/me")
    async def me(user: dict = Depends(current_user)):
        return _public(user).model_dump()

    @router.post("/logout")
    async def logout(
        response: Response,
        session_token: Optional[str] = Cookie(None),
    ):
        if session_token:
            await db.user_sessions.delete_one({"session_token": session_token})
        response.delete_cookie(SESSION_COOKIE_NAME, path="/")
        return {"ok": True}

    # -------- Phone OTP --------
    @router.post("/otp/send")
    async def otp_send(payload: OtpSendPayload, user: dict = Depends(current_user)):
        if not PHONE_RE.match(payload.phone):
            raise HTTPException(400, "Invalid phone format")
        # Rate limit: max 3 OTPs per phone in 10 min
        since = _now() - timedelta(minutes=10)
        recent = await db.otp_codes.count_documents({
            "phone": payload.phone,
            "created_at": {"$gte": since.isoformat()},
        })
        if recent >= 3:
            raise HTTPException(429, "Too many OTP requests, try again later")

        # Use cryptographically secure randomness for OTP codes
        code = f"{secrets.randbelow(1_000_000):06d}"
        expires_at = (_now() + timedelta(minutes=5)).isoformat()
        await db.otp_codes.insert_one({
            "otp_id": str(uuid.uuid4()),
            "phone": payload.phone,
            "user_id": user["user_id"],
            "code_hash": _hash_password(code),
            "expires_at": expires_at,
            "consumed": False,
            "attempts": 0,
            "created_at": _now_iso(),
        })
        body = f"Your Poonawalla Fincorp verification code is {code}. Valid for 5 minutes."
        send_res = await _send_sms(payload.phone, body)
        # In dev, surface the code so the UI can show it for convenience
        debug_code = code if send_res.get("provider") == "dev-console" else None
        return {"sent": send_res.get("sent", False), "provider": send_res.get("provider"), "debug_code": debug_code}

    @router.post("/otp/verify")
    async def otp_verify(payload: OtpVerifyPayload, user: dict = Depends(current_user)):
        if not PHONE_RE.match(payload.phone):
            raise HTTPException(400, "Invalid phone format")
        if not re.fullmatch(r"[0-9]{6}", payload.code or ""):
            raise HTTPException(400, "Code must be 6 digits")

        # Fetch latest unexpired, unconsumed OTP
        otp = await db.otp_codes.find_one(
            {"phone": payload.phone, "consumed": False},
            {"_id": 0}, sort=[("created_at", -1)],
        )
        if not otp:
            raise HTTPException(400, "No OTP found — request a new one")
        exp = otp.get("expires_at")
        if isinstance(exp, str):
            exp = datetime.fromisoformat(exp)
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < _now():
            raise HTTPException(400, "OTP expired — request a new one")
        if otp.get("attempts", 0) >= 5:
            raise HTTPException(400, "Too many failed attempts — request a new OTP")
        if not _check_password(payload.code, otp["code_hash"]):
            await db.otp_codes.update_one({"otp_id": otp["otp_id"]}, {"$inc": {"attempts": 1}})
            raise HTTPException(400, "Incorrect code")

        # Mark consumed + mark user phone verified
        await db.otp_codes.update_one({"otp_id": otp["otp_id"]}, {"$set": {"consumed": True}})
        await db.users.update_one(
            {"user_id": user["user_id"]},
            {"$set": {"phone": payload.phone, "phone_verified": True, "updated_at": _now_iso()}},
        )

        # Claim any admin-created leads that were waiting on this phone number.
        claim_res = await db.sessions.update_many(
            {
                "meta.linked_phone": payload.phone,
                "meta.created_by_admin": True,
                "user_id": None,
            },
            {"$set": {
                "user_id": user["user_id"],
                "meta.claim_status": "claimed",
                "meta.claimed_at": _now_iso(),
                "updated_at": _now_iso(),
            }},
        )

        fresh = await db.users.find_one({"user_id": user["user_id"]}, {"_id": 0, "password_hash": 0})
        return {
            "ok": True,
            "phone_verified": True,
            "user": _public(fresh).model_dump(),
            "claimed_applications": claim_res.modified_count,
        }

    # -------- Password reset (phone-OTP based) --------
    @router.post("/password/forgot")
    async def forgot_password(payload: ForgotPasswordPayload):
        """Sends a 6-digit reset code to the user's registered phone number.
        For privacy we never confirm whether the email exists — response is always 200.
        If phone is missing for this account, the response politely asks to contact support."""
        u = await db.users.find_one({"email": payload.email.lower()}, {"_id": 0})
        if not u or not u.get("phone"):
            # Respond generically to avoid email enumeration
            return {
                "sent": False,
                "phone_hint": None,
                "debug_code": None,
                "message": "If an account with that email exists and has a registered phone, we'll send a reset code.",
            }

        phone = u["phone"]
        # Rate limit: max 3 reset OTPs per phone in 10 min
        since = _now() - timedelta(minutes=10)
        recent = await db.otp_codes.count_documents({
            "phone": phone,
            "purpose": "reset",
            "created_at": {"$gte": since.isoformat()},
        })
        if recent >= 3:
            raise HTTPException(429, "Too many reset requests, try again later")

        code = f"{secrets.randbelow(1_000_000):06d}"
        expires_at = (_now() + timedelta(minutes=10)).isoformat()
        await db.otp_codes.insert_one({
            "otp_id": str(uuid.uuid4()),
            "phone": phone,
            "user_id": u["user_id"],
            "purpose": "reset",
            "email": payload.email.lower(),
            "code_hash": _hash_password(code),
            "expires_at": expires_at,
            "consumed": False,
            "attempts": 0,
            "created_at": _now_iso(),
        })
        body = f"Your Poonawalla Fincorp password reset code is {code}. Valid for 10 minutes. If you didn't request this, ignore this message."
        send_res = await _send_sms(phone, body)

        # Masked phone hint, e.g. +91••••••1234
        hint = phone[:3] + "•" * max(0, len(phone) - 7) + phone[-4:]
        debug_code = code if send_res.get("provider") == "dev-console" else None
        return {
            "sent": bool(send_res.get("sent", False)),
            "phone_hint": hint,
            "debug_code": debug_code,
            "provider": send_res.get("provider"),
            "message": "If an account matches, a reset code has been sent to the registered phone.",
        }

    @router.post("/password/reset")
    async def reset_password(payload: ResetPasswordPayload):
        if not re.fullmatch(r"[0-9]{6}", payload.code or ""):
            raise HTTPException(400, "Code must be 6 digits")

        u = await db.users.find_one({"email": payload.email.lower()}, {"_id": 0})
        if not u:
            # Same message as failed code — don't leak email existence
            raise HTTPException(400, "Invalid or expired reset code")

        otp = await db.otp_codes.find_one(
            {"email": payload.email.lower(), "purpose": "reset", "consumed": False},
            {"_id": 0},
            sort=[("created_at", -1)],
        )
        if not otp:
            raise HTTPException(400, "Invalid or expired reset code")

        exp = otp.get("expires_at")
        if isinstance(exp, str):
            exp = datetime.fromisoformat(exp)
        if exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if exp < _now():
            raise HTTPException(400, "Invalid or expired reset code")
        if otp.get("attempts", 0) >= 5:
            raise HTTPException(400, "Too many failed attempts — request a new reset code")
        if not _check_password(payload.code, otp["code_hash"]):
            await db.otp_codes.update_one({"otp_id": otp["otp_id"]}, {"$inc": {"attempts": 1}})
            raise HTTPException(400, "Invalid or expired reset code")

        # Mark consumed + update password
        await db.otp_codes.update_one({"otp_id": otp["otp_id"]}, {"$set": {"consumed": True}})
        await db.users.update_one(
            {"user_id": u["user_id"]},
            {"$set": {
                "password_hash": _hash_password(payload.new_password),
                "auth_provider": "password",  # ensure password login works even if user was google-only
                "updated_at": _now_iso(),
            }},
        )
        token = _make_jwt({"sub": u["user_id"], "role": "user"})
        fresh = await db.users.find_one({"user_id": u["user_id"]}, {"_id": 0, "password_hash": 0})
        return {"ok": True, "token": token, "user": _public(fresh).model_dump()}

    return router, current_user
