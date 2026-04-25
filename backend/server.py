"""
Poonawalla Fincorp Loan Wizard - Agentic AI Video Call Based Onboarding
FastAPI backend with MongoDB and Emergent LLM integrations.
"""
import os
import io
import json
import uuid
import base64
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional, List, Dict, Any

import bcrypt
import jwt
from dotenv import load_dotenv
from fastapi import FastAPI, APIRouter, HTTPException, Depends, UploadFile, File, Form, Header, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from motor.motor_asyncio import AsyncIOMotorClient

from emergentintegrations.llm.chat import LlmChat, UserMessage, ImageContent
from emergentintegrations.llm.openai.speech_to_text import OpenAISpeechToText
from emergentintegrations.llm.openai.text_to_speech import OpenAITextToSpeech

from auth import build_auth_router

# ---------- Setup ----------
load_dotenv()
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger("loan-wizard")

MONGO_URL = os.environ["MONGO_URL"]
DB_NAME = os.environ["DB_NAME"]
EMERGENT_LLM_KEY = os.environ["EMERGENT_LLM_KEY"]
JWT_SECRET = os.environ["JWT_SECRET"]

mongo_client = AsyncIOMotorClient(MONGO_URL)
db = mongo_client[DB_NAME]

app = FastAPI(title="Loan Wizard API", version="1.0.0")
api = APIRouter(prefix="/api")

# Auth router and current-user dependency (covers email/password + Google + OTP)
_auth_router, auth_current_user = build_auth_router(db)
api.include_router(_auth_router)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Auth cookies require credentialed CORS. We keep the main API at credentials=False but
# also install a second middleware layer for the auth endpoints using exact origins
# reflected from the request, which CORS allows with credentials.
@app.middleware("http")
async def _reflect_origin_for_auth(request: Request, call_next):
    response = await call_next(request)
    if request.url.path.startswith("/api/auth/"):
        origin = request.headers.get("origin")
        if origin:
            response.headers["Access-Control-Allow-Origin"] = origin
            response.headers["Access-Control-Allow-Credentials"] = "true"
            response.headers["Vary"] = "Origin"
    return response


# ---------- Constants: the conversation script ----------
ONBOARDING_PROMPTS = [
    {
        "key": "consent",
        "question": "Welcome to Poonawalla Fincorp. Please state your full name and clearly say 'I consent' to begin this video based loan application.",
    },
    {
        "key": "employment",
        "question": "Thank you. Could you please tell me your current employment status, your occupation, and the name of your employer?",
    },
    {
        "key": "income",
        "question": "Great. What is your approximate monthly income in Indian rupees, and do you have any other sources of income?",
    },
    {
        "key": "loan_purpose",
        "question": "Perfect. What is the primary purpose of this loan, and roughly how much amount are you looking to borrow?",
    },
    {
        "key": "financials",
        "question": "Last question. Do you have any existing loans, EMIs, or financial obligations we should know about?",
    },
]


# ---------- Models ----------
class SessionCreate(BaseModel):
    applicant_name: str = Field(..., min_length=2, max_length=120)
    phone: Optional[str] = None
    email: Optional[str] = None


class LeadCreate(BaseModel):
    applicant_name: str = Field(..., min_length=2, max_length=120)
    phone: Optional[str] = None
    email: Optional[str] = None
    channel: Optional[str] = "manual"  # manual | sms | whatsapp | qr | campaign


class ConsentPayload(BaseModel):
    consent_given: bool
    consent_text: str


class AdminLogin(BaseModel):
    username: str
    password: str


# ---------- Helpers ----------
def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def strip_mongo(doc: dict) -> dict:
    if not doc:
        return doc
    doc.pop("_id", None)
    return doc


def make_jwt(payload: dict) -> str:
    payload = {**payload, "exp": datetime.now(timezone.utc) + timedelta(hours=12)}
    return jwt.encode(payload, JWT_SECRET, algorithm="HS256")


def verify_jwt(token: str) -> dict:
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=["HS256"])
    except jwt.PyJWTError as e:
        raise HTTPException(status_code=401, detail=f"Invalid token: {e}")


async def require_admin(authorization: Optional[str] = Header(None)) -> dict:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing auth")
    token = authorization.split(" ", 1)[1]
    data = verify_jwt(token)
    if data.get("role") != "admin":
        raise HTTPException(status_code=403, detail="Not admin")
    return data


async def seed_admin():
    exists = await db.admins.find_one({"username": "admin"})
    if not exists:
        pw = bcrypt.hashpw(b"admin123", bcrypt.gensalt()).decode()
        await db.admins.insert_one(
            {"username": "admin", "password_hash": pw, "created_at": now_iso()}
        )
        logger.info("Seeded default admin: admin / admin123")


LOAN_PRODUCTS = [
    {
        "code": "PL_PRIME",
        "name": "Prime Personal Loan",
        "tagline": "Lowest rates for salaried professionals with strong income",
        "min_amount_inr": 50000,
        "max_amount_inr": 2500000,
        "tenure_months_options": [12, 24, 36, 48, 60],
        "base_interest_rate_pa": 11.49,
        "processing_fee_pct": 1.5,
        "eligibility": {
            "min_monthly_income_inr": 35000,
            "employment_types": ["salaried"],
            "min_age": 23,
            "max_age": 60,
        },
        "best_for": "Salaried, stable income, medium-high loan amount",
    },
    {
        "code": "PL_FLEX",
        "name": "Flex Personal Loan",
        "tagline": "Flexible eligibility with moderate rates for every profile",
        "min_amount_inr": 25000,
        "max_amount_inr": 1000000,
        "tenure_months_options": [6, 12, 18, 24, 36],
        "base_interest_rate_pa": 14.99,
        "processing_fee_pct": 2.0,
        "eligibility": {
            "min_monthly_income_inr": 18000,
            "employment_types": ["salaried", "self-employed"],
            "min_age": 21,
            "max_age": 65,
        },
        "best_for": "Any employment type, moderate amount, short tenure",
    },
    {
        "code": "BL_GROW",
        "name": "Business Growth Loan",
        "tagline": "Capital for self-employed & business owners",
        "min_amount_inr": 100000,
        "max_amount_inr": 5000000,
        "tenure_months_options": [12, 24, 36, 48, 60, 72],
        "base_interest_rate_pa": 13.25,
        "processing_fee_pct": 2.5,
        "eligibility": {
            "min_monthly_income_inr": 40000,
            "employment_types": ["self-employed", "business"],
            "min_age": 25,
            "max_age": 60,
        },
        "best_for": "Self-employed/business owners with higher capital needs",
    },
]


async def seed_products():
    count = await db.products.count_documents({})
    if count == 0:
        await db.products.insert_many([{**p} for p in LOAN_PRODUCTS])
        logger.info("Seeded %d loan products", len(LOAN_PRODUCTS))


@app.on_event("startup")
async def on_startup():
    await seed_admin()
    await seed_products()
    await db.sessions.create_index("session_id", unique=True)
    await db.sessions.create_index("created_at")


# ---------- Public: session lifecycle ----------
@api.get("/")
async def root():
    return {"status": "ok", "service": "loan-wizard", "time": now_iso()}


@api.get("/prompts")
async def get_prompts():
    return {"prompts": ONBOARDING_PROMPTS}


@api.post("/sessions")
async def create_session(payload: SessionCreate, request: Request, user: dict = Depends(auth_current_user)):
    session_id = str(uuid.uuid4())
    doc = {
        "session_id": session_id,
        "applicant_name": payload.applicant_name,
        "phone": payload.phone or user.get("phone"),
        "email": payload.email or user.get("email"),
        "user_id": user["user_id"],
        "status": "started",  # started -> recording -> processing -> completed / failed
        "consent": None,
        "answers": [],  # list of {key, question, transcript, audio_duration_ms}
        "age_estimate": None,
        "extracted": None,
        "risk": None,
        "offer": None,
        "ai_trace": [],
        "meta": {
            "ip": request.client.host if request.client else None,
            "user_agent": request.headers.get("user-agent"),
            "owner_email": user.get("email"),
            "phone_verified": bool(user.get("phone_verified", False)),
        },
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    await db.sessions.insert_one(doc)
    return {"session_id": session_id, "prompts": ONBOARDING_PROMPTS}


@api.get("/my/sessions")
async def list_my_sessions(user: dict = Depends(auth_current_user)):
    cursor = db.sessions.find({"user_id": user["user_id"]}, {"_id": 0}).sort("created_at", -1).limit(50)
    items = await cursor.to_list(length=50)
    return {"items": items}


@api.get("/sessions/{session_id}")
async def get_session(session_id: str):
    doc = await db.sessions.find_one({"session_id": session_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Session not found")
    return doc


@api.post("/sessions/{session_id}/consent")
async def record_consent(session_id: str, payload: ConsentPayload):
    res = await db.sessions.update_one(
        {"session_id": session_id},
        {"$set": {
            "consent": {
                "given": payload.consent_given,
                "text": payload.consent_text,
                "at": now_iso(),
            },
            "status": "recording",
            "updated_at": now_iso(),
        }},
    )
    if res.matched_count == 0:
        raise HTTPException(404, "Session not found")
    return {"ok": True}


# ---------- TTS ----------
@api.post("/tts")
async def tts(payload: Dict[str, str]):
    text = (payload.get("text") or "").strip()
    if not text:
        raise HTTPException(400, "text required")
    try:
        tts_client = OpenAITextToSpeech(api_key=EMERGENT_LLM_KEY)
        audio_bytes = await tts_client.generate_speech(
            text=text[:4000], model="tts-1", voice="nova", response_format="mp3"
        )
        b64 = base64.b64encode(audio_bytes).decode()
        return {"audio_base64": b64, "mime": "audio/mpeg"}
    except Exception as e:
        logger.exception("tts failed")
        raise HTTPException(500, f"TTS failed: {e}")


# ---------- STT: answer upload ----------
@api.post("/sessions/{session_id}/answer")
async def upload_answer(
    session_id: str,
    prompt_index: int = Form(...),
    audio: UploadFile = File(...),
):
    doc = await db.sessions.find_one({"session_id": session_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Session not found")
    if prompt_index < 0 or prompt_index >= len(ONBOARDING_PROMPTS):
        raise HTTPException(400, "invalid prompt_index")

    audio_bytes = await audio.read()
    if len(audio_bytes) == 0:
        raise HTTPException(400, "empty audio")

    # Wrap bytes in a file-like object with a proper filename so whisper-1 accepts it
    # Many browsers record as webm/opus
    filename = audio.filename or "audio.webm"
    ext = filename.split(".")[-1].lower()
    if ext not in ["mp3", "mp4", "mpeg", "mpga", "m4a", "wav", "webm"]:
        ext = "webm"
    bio = io.BytesIO(audio_bytes)
    bio.name = f"answer.{ext}"

    transcript = ""
    try:
        stt = OpenAISpeechToText(api_key=EMERGENT_LLM_KEY)
        result = await stt.transcribe(file=bio, model="whisper-1", response_format="text")
        # Response can be a str (text), a dict (json), or a TranscriptionResponse object.
        if isinstance(result, str):
            transcript = result.strip()
        elif isinstance(result, dict):
            transcript = (result.get("text") or "").strip()
        else:
            transcript = (getattr(result, "text", None) or str(result)).strip()
    except Exception as e:
        logger.exception("stt failed")
        raise HTTPException(500, f"Transcription failed: {e}")

    prompt = ONBOARDING_PROMPTS[prompt_index]
    answer_record = {
        "index": prompt_index,
        "key": prompt["key"],
        "question": prompt["question"],
        "transcript": transcript or "",
        "at": now_iso(),
        "audio_size_bytes": len(audio_bytes),
    }

    # Replace any existing answer at that index
    answers = [a for a in doc.get("answers", []) if a.get("index") != prompt_index]
    answers.append(answer_record)
    answers.sort(key=lambda x: x["index"])

    await db.sessions.update_one(
        {"session_id": session_id},
        {"$set": {"answers": answers, "updated_at": now_iso()}},
    )
    return {"ok": True, "transcript": transcript, "answer": answer_record}


# ---------- Vision: age estimation from a captured frame ----------
@api.post("/sessions/{session_id}/frame")
async def upload_frame(session_id: str, frame: UploadFile = File(...)):
    doc = await db.sessions.find_one({"session_id": session_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Session not found")

    img_bytes = await frame.read()
    if len(img_bytes) == 0:
        raise HTTPException(400, "empty frame")
    b64 = base64.b64encode(img_bytes).decode()

    try:
        chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"{session_id}-vision",
            system_message=(
                "You are a vision AI for a loan KYC system. Given a selfie/webcam frame, "
                "estimate the apparent age range of the person and report a confidence. "
                "Reply ONLY with a compact JSON object of this exact shape: "
                '{"age_min": <int>, "age_max": <int>, "confidence": "high|medium|low", '
                '"face_detected": <bool>, "notes": "<short string>"}. '
                "If no human face is clearly visible, set face_detected=false and age_min=age_max=0."
            ),
        ).with_model("openai", "gpt-4o")

        user_msg = UserMessage(
            text="Estimate the apparent age range of the person in this image.",
            file_contents=[ImageContent(image_base64=b64)],
        )
        raw = await chat.send_message(user_msg)
        parsed = _safe_json(raw)
        await db.sessions.update_one(
            {"session_id": session_id},
            {"$set": {"age_estimate": parsed, "updated_at": now_iso()}},
        )
        return {"ok": True, "age_estimate": parsed}
    except Exception as e:
        logger.exception("age estimation failed")
        raise HTTPException(500, f"Age estimation failed: {e}")


# ---------- Full agentic processing ----------
@api.post("/sessions/{session_id}/process")
async def process_session(session_id: str):
    doc = await db.sessions.find_one({"session_id": session_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Session not found")

    answers = doc.get("answers", [])
    if len(answers) == 0:
        raise HTTPException(400, "No answers recorded yet")

    await db.sessions.update_one(
        {"session_id": session_id},
        {"$set": {"status": "processing", "updated_at": now_iso()}},
    )

    trace: List[Dict[str, Any]] = []

    async def _fail(stage: str, err: Exception):
        await db.sessions.update_one(
            {"session_id": session_id},
            {"$set": {"status": "failed", "updated_at": now_iso(), "error": f"{stage}: {err}"}},
        )

    # Build the combined transcript block
    transcript_block = "\n".join(
        [f"[{a['key']}] Q: {a['question']}\n    A: {a.get('transcript','').strip()}" for a in answers]
    )
    age = doc.get("age_estimate") or {}

    # STEP 1: structured extraction
    try:
        extractor = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"{session_id}-extract",
            system_message=(
                "You are an information extraction agent for a loan underwriting system. "
                "From the applicant's transcript of a video onboarding call, extract a clean JSON object. "
                "Reply ONLY with JSON, no prose. Schema:\n"
                "{\n"
                '  "full_name": string,\n'
                '  "employment_status": string,  # e.g. salaried, self-employed, unemployed\n'
                '  "occupation": string,\n'
                '  "employer": string,\n'
                '  "monthly_income_inr": number,\n'
                '  "other_income_inr": number,\n'
                '  "loan_purpose": string,\n'
                '  "requested_amount_inr": number,\n'
                '  "existing_emis_inr": number,\n'
                '  "consent_given": boolean,\n'
                '  "notes": string\n'
                "}\n"
                "If any value is not clearly stated, use reasonable defaults (0 for numbers, empty string, false for booleans)."
            ),
        ).with_model("openai", "gpt-4o")

        raw = await extractor.send_message(UserMessage(text=transcript_block))
        extracted = _safe_json(raw)
        trace.append({"step": "extract", "output": extracted, "at": now_iso()})
    except Exception as e:
        logger.exception("extraction failed")
        await _fail("extract", e)
        raise HTTPException(500, f"Extraction failed: {e}")

    # STEP 2: risk & policy evaluation
    policy = {
        "min_age": 21,
        "max_age": 65,
        "min_monthly_income_inr": 15000,
        "max_foir": 0.55,  # max EMI / income ratio
        "base_interest_rate": 13.5,
        "max_loan_inr": 2500000,
    }
    try:
        risk_chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"{session_id}-risk",
            system_message=(
                "You are a loan risk assessment agent. Given the extracted applicant data, "
                "the age estimate from video, and policy rules, produce a risk evaluation. "
                "Reply ONLY with JSON. Schema:\n"
                "{\n"
                '  "risk_tier": "LOW|MEDIUM|HIGH",\n'
                '  "risk_score": number (0-100, higher = riskier),\n'
                '  "policy_passes": boolean,\n'
                '  "reasons": [string, ...],\n'
                '  "red_flags": [string, ...]\n'
                "}"
            ),
        ).with_model("openai", "gpt-4o")
        risk_prompt = {
            "extracted": extracted,
            "age_estimate": age,
            "policy": policy,
        }
        raw = await risk_chat.send_message(UserMessage(text=json.dumps(risk_prompt)))
        risk = _safe_json(raw)
        trace.append({"step": "risk", "output": risk, "at": now_iso()})
    except Exception as e:
        logger.exception("risk failed")
        await _fail("risk", e)
        raise HTTPException(500, f"Risk evaluation failed: {e}")

    # STEP 3: personalised offer generation (primary + alternatives) using product catalogue
    products = await db.products.find({}, {"_id": 0}).to_list(20)
    try:
        offer_chat = LlmChat(
            api_key=EMERGENT_LLM_KEY,
            session_id=f"{session_id}-offer",
            system_message=(
                "You are a personalised loan offer agent for Poonawalla Fincorp. "
                "Given the applicant's extracted details, risk evaluation, policy rules, and a catalogue "
                "of loan products, produce a personalised recommendation. Address the applicant by name "
                "in the rationale and reference their specific occupation and loan purpose. "
                "Pick the BEST matching product as the primary offer, plus up to TWO alternative offers "
                "(e.g. a 'lower EMI' alternative with longer tenure, a 'faster payoff' alternative with shorter tenure, "
                "or a different product if applicable). If risk is too high, set decision=REJECTED and return primary "
                "offer with zeros and empty alternatives.\n\n"
                "Reply ONLY with JSON of this exact shape (no prose, no code fences):\n"
                "{\n"
                '  "decision": "APPROVED|CONDITIONAL|REJECTED",\n'
                '  "primary": {\n'
                '    "product_code": string,\n'
                '    "product_name": string,\n'
                '    "tagline": string,\n'
                '    "approved_amount_inr": number,\n'
                '    "tenure_months": number,\n'
                '    "interest_rate_pa": number,\n'
                '    "monthly_emi_inr": number,\n'
                '    "processing_fee_inr": number,\n'
                '    "total_payable_inr": number\n'
                '  },\n'
                '  "alternatives": [ {\n'
                '    "label": "Lower EMI|Faster Payoff|Higher Amount|...",\n'
                '    "product_code": string,\n'
                '    "product_name": string,\n'
                '    "approved_amount_inr": number,\n'
                '    "tenure_months": number,\n'
                '    "interest_rate_pa": number,\n'
                '    "monthly_emi_inr": number,\n'
                '    "processing_fee_inr": number,\n'
                '    "benefit": string\n'
                '  } ],\n'
                '  "rationale": string (2-3 warm sentences, address applicant by first name, mention their occupation and loan purpose),\n'
                '  "personalised_tips": [string, string, string],\n'
                '  "confidence": number (0-1)\n'
                "}\n\n"
                "Use EMI formula: EMI = P*r*(1+r)^n / ((1+r)^n - 1), where r = rate/1200, n = months. "
                "Always respect each product's min/max amount, tenure options, and eligibility bands. "
                "Keep total EMI (including existing EMIs) below policy.max_foir * monthly_income. "
                "Never exceed policy.max_loan_inr overall. processing_fee_inr = approved_amount * processing_fee_pct / 100."
            ),
        ).with_model("openai", "gpt-4o")
        offer_prompt = {
            "extracted": extracted,
            "risk": risk,
            "policy": policy,
            "products": products,
        }
        raw = await offer_chat.send_message(UserMessage(text=json.dumps(offer_prompt)))
        offer = _safe_json(raw)
        trace.append({"step": "offer", "output": offer, "at": now_iso()})
    except Exception as e:
        logger.exception("offer failed")
        await _fail("offer", e)
        raise HTTPException(500, f"Offer generation failed: {e}")

    updated = {
        "extracted": extracted,
        "risk": risk,
        "offer": offer,
        "ai_trace": trace,
        "products_considered": [p["code"] for p in products],
        "status": "completed",
        "completed_at": now_iso(),
        "updated_at": now_iso(),
    }
    await db.sessions.update_one({"session_id": session_id}, {"$set": updated})
    return {"ok": True, **updated}


def _safe_json(raw: str) -> dict:
    """Robustly parse a JSON object from model output."""
    if not isinstance(raw, str):
        return {"_raw": str(raw)}
    s = raw.strip()
    # Strip common code-fence wrappers
    if s.startswith("```"):
        s = s.strip("`")
        # remove possible language tag at start
        if s.startswith("json"):
            s = s[4:]
        s = s.strip()
    # Try direct
    try:
        return json.loads(s)
    except Exception:
        pass
    # Find first { ... } block
    start = s.find("{")
    end = s.rfind("}")
    if start != -1 and end != -1 and end > start:
        try:
            return json.loads(s[start : end + 1])
        except Exception:
            pass
    return {"_raw": raw}


# ---------- Admin ----------
@api.post("/admin/login")
async def admin_login(payload: AdminLogin):
    user = await db.admins.find_one({"username": payload.username})
    if not user:
        raise HTTPException(401, "Invalid credentials")
    if not bcrypt.checkpw(payload.password.encode(), user["password_hash"].encode()):
        raise HTTPException(401, "Invalid credentials")
    token = make_jwt({"sub": payload.username, "role": "admin"})
    return {"token": token, "username": payload.username}


@api.get("/admin/sessions")
async def admin_list_sessions(
    _: dict = Depends(require_admin),
    status: Optional[str] = None,
    limit: int = 100,
):
    query: Dict[str, Any] = {}
    if status:
        query["status"] = status
    cursor = db.sessions.find(query, {"_id": 0}).sort("created_at", -1).limit(min(limit, 500))
    items = await cursor.to_list(length=limit)

    # KPI counts
    total = await db.sessions.count_documents({})
    completed = await db.sessions.count_documents({"status": "completed"})
    in_progress = await db.sessions.count_documents({"status": {"$in": ["started", "recording", "processing"]}})
    approved = await db.sessions.count_documents({"offer.decision": "APPROVED"})

    return {
        "items": items,
        "kpis": {
            "total": total,
            "completed": completed,
            "in_progress": in_progress,
            "approved": approved,
        },
    }


@api.get("/admin/sessions/{session_id}")
async def admin_get_session(session_id: str, _: dict = Depends(require_admin)):
    doc = await db.sessions.find_one({"session_id": session_id}, {"_id": 0})
    if not doc:
        raise HTTPException(404, "Session not found")
    return doc


@api.post("/admin/leads")
async def admin_create_lead(payload: LeadCreate, request: Request, _: dict = Depends(require_admin)):
    """Admin-initiated lead: pre-creates a session and returns a shareable secure link.
    If a registered customer already owns this phone number, the session is linked to
    their account immediately. Otherwise the lead is held as "pending claim" — it will
    attach to the user automatically once they sign up and verify this phone."""
    session_id = str(uuid.uuid4())
    app_url = os.environ.get("APP_URL", "").rstrip("/")
    link = f"{app_url}/wizard/{session_id}" if app_url else f"/wizard/{session_id}"

    # Attempt immediate claim if a user already owns this phone and has verified it
    linked_user_id = None
    linked_user_email = None
    if payload.phone:
        existing_user = await db.users.find_one(
            {"phone": payload.phone, "phone_verified": True},
            {"_id": 0, "user_id": 1, "email": 1},
        )
        if existing_user:
            linked_user_id = existing_user["user_id"]
            linked_user_email = existing_user.get("email")

    doc = {
        "session_id": session_id,
        "applicant_name": payload.applicant_name,
        "phone": payload.phone,
        "email": payload.email,
        "user_id": linked_user_id,  # may be None until claimed on phone verification
        "status": "started",
        "consent": None,
        "answers": [],
        "age_estimate": None,
        "extracted": None,
        "risk": None,
        "offer": None,
        "ai_trace": [],
        "meta": {
            "ip": request.client.host if request.client else None,
            "user_agent": request.headers.get("user-agent"),
            "lead_source": payload.channel or "manual",
            "created_by_admin": True,
            "linked_phone": payload.phone,
            "claim_status": "claimed" if linked_user_id else "pending",
            "linked_email_snapshot": linked_user_email,
        },
        "created_at": now_iso(),
        "updated_at": now_iso(),
    }
    await db.sessions.insert_one(doc)

    message = (
        f"Hi {payload.applicant_name}, your Poonawalla Fincorp loan application is ready. "
        f"Tap here to start a 90-second video call: {link}"
    )
    phone_clean = "".join(c for c in (payload.phone or "") if c.isdigit() or c == "+")
    sms_uri = f"sms:{phone_clean}?body={message}" if phone_clean else None
    wa_uri = f"https://wa.me/{phone_clean.lstrip('+')}?text={message}" if phone_clean else None

    return {
        "session_id": session_id,
        "link": link,
        "claim_status": doc["meta"]["claim_status"],
        "linked_user_id": linked_user_id,
        "share": {"sms": sms_uri, "whatsapp": wa_uri, "message": message},
    }


# ---------- Mount ----------
app.include_router(api)


@app.get("/")
async def app_root():
    return {"ok": True, "service": "loan-wizard"}
