"""FastAPI entry point, signed token auth, REST endpoints, and production static serving."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.orm import Session

from backend.database import (
    BASE_DIR,
    STORAGE_DIR,
    Document,
    QuizAttempt,
    RevisionPlan,
    SessionLocal,
    Topic,
    TopicResult,
    User,
    get_db,
    init_db,
)
from backend.diagnostic import (
    build_or_update_revision_plan,
    compute_gap_report,
    generate_quiz_session,
    submit_and_evaluate_quiz,
)
from backend.ingestion import build_topic_map_and_weightage, ingest_uploaded_file
from backend.models import (
    AttemptSummaryOut,
    AuthResponse,
    DocumentOut,
    GapReportOut,
    LoginRequest,
    PlanGenerateRequest,
    QuizGenerateRequest,
    QuizQuestion,
    QuizSubmitRequest,
    RegisterRequest,
    RevisionPlanOut,
    TopicOut,
    TutorAskRequest,
    TutorAskResponse,
    UserOut,
)
from backend.rag_engine import (
    GeminiConfigError,
    answer_tutor_question_grounded,
    delete_document_chunks,
    get_rag_architecture_spec,
)
from backend.auth_utils import ensure_test_account, hash_password, verify_password

MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB
TOKEN_TTL_SECONDS = 7 * 24 * 3600
FRONTEND_DIST = BASE_DIR / "frontend" / "dist"


def _load_secret_key() -> bytes:
    env_key = os.getenv("SECRET_KEY", "").strip()
    if env_key:
        return env_key.encode("utf-8")
    secret_file = STORAGE_DIR / ".secret_key"
    if secret_file.exists():
        return secret_file.read_text(encoding="utf-8").strip().encode("utf-8")
    generated = secrets.token_hex(32)
    secret_file.write_text(generated, encoding="utf-8")
    return generated.encode("utf-8")


SECRET_KEY_BYTES = _load_secret_key()


def _create_signed_token(user_id: int) -> str:
    payload = json.dumps({"uid": user_id, "exp": int(time.time()) + TOKEN_TTL_SECONDS}).encode("utf-8")
    b64 = base64.urlsafe_b64encode(payload).decode("ascii").rstrip("=")
    sig = hmac.new(SECRET_KEY_BYTES, b64.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{b64}.{sig}"


def _verify_signed_token(token: str) -> Optional[int]:
    try:
        b64, sig = token.split(".", 1)
        expected = hmac.new(SECRET_KEY_BYTES, b64.encode("ascii"), hashlib.sha256).hexdigest()
        if not hmac.compare_digest(sig, expected):
            return None
        padded = b64 + "=" * (-len(b64) % 4)
        data = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        return int(data["uid"])
    except Exception:
        return None


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    db = SessionLocal()
    try:
        ensure_test_account(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="GapFinder AI API",
    description="RAG-grounded diagnostic study assistant API",
    version="1.0.0",
    lifespan=lifespan,
)

raw_origins = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").strip()
allowed_origins = [o.strip() for o in raw_origins.split(",") if o.strip()]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(GeminiConfigError)
async def gemini_error_handler(_request: Request, exc: GeminiConfigError):
    return JSONResponse(status_code=503, content={"detail": str(exc)})


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    """Resolve authenticated user from signed Bearer token."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status_code=401, detail="Authentication required")

    token = authorization.split(" ", 1)[1].strip()
    user_id = _verify_signed_token(token)
    if user_id is None:
        raise HTTPException(status_code=401, detail="Invalid or expired session token")

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="User session not found")
    return user


@app.get("/api/health")
def health_check():
    gemini_ready = bool(os.getenv("GEMINI_API_KEY", "").strip())
    return {"status": "ok", "service": "gapfinder-ai", "gemini_configured": gemini_ready}


@app.post("/api/auth/login", response_model=AuthResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    user = db.query(User).filter(User.email == email).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")

    token = _create_signed_token(user.id)
    return AuthResponse(
        token=token,
        user=UserOut(id=user.id, email=user.email, name=user.name, role=user.role),
    )


@app.post("/api/auth/register", response_model=AuthResponse)
def register(payload: RegisterRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if len(payload.password) < 6:
        raise HTTPException(status_code=400, detail="Password must be at least 6 characters")
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="Email is already registered")
    user = User(
        email=email,
        name=payload.name.strip() or "Student",
        password_hash=hash_password(payload.password),
        role="student",
    )
    db.add(user)
    db.commit()
    db.refresh(user)
    token = _create_signed_token(user.id)
    return AuthResponse(
        token=token,
        user=UserOut(id=user.id, email=user.email, name=user.name, role=user.role),
    )


@app.get("/api/auth/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)):
    return UserOut(id=user.id, email=user.email, name=user.name, role=user.role)


@app.get("/api/documents", response_model=list[DocumentOut])
def list_documents(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    docs = (
        db.query(Document)
        .filter(Document.user_id == user.id)
        .order_by(Document.uploaded_at.desc())
        .all()
    )
    return [
        DocumentOut(
            id=d.id,
            filename=d.filename,
            doc_type=d.doc_type,
            page_count=d.page_count,
            chunk_count=d.chunk_count,
            uploaded_at=d.uploaded_at.isoformat(),
        )
        for d in docs
    ]


@app.post("/api/documents/upload", response_model=DocumentOut)
async def upload_document(
    doc_type: str = Form(...),
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if doc_type not in ("syllabus", "notes", "past_paper"):
        raise HTTPException(status_code=400, detail="doc_type must be syllabus, notes, or past_paper")

    filename = file.filename or "uploaded_material.txt"
    if not filename.lower().endswith((".pdf", ".txt", ".md")):
        raise HTTPException(status_code=400, detail="Only PDF, TXT, and MD files are supported")

    content_bytes = await file.read()
    if not content_bytes:
        raise HTTPException(status_code=400, detail="Uploaded file is empty")
    if len(content_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded file exceeds 20 MB limit")

    doc = ingest_uploaded_file(
        db=db,
        user_id=user.id,
        filename=filename,
        doc_type=doc_type,
        content_bytes=content_bytes,
    )
    build_topic_map_and_weightage(db, user.id)

    return DocumentOut(
        id=doc.id,
        filename=doc.filename,
        doc_type=doc.doc_type,
        page_count=doc.page_count,
        chunk_count=doc.chunk_count,
        uploaded_at=doc.uploaded_at.isoformat(),
    )


@app.delete("/api/documents/{doc_id}")
def delete_document(
    doc_id: int,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    doc = db.query(Document).filter(Document.id == doc_id, Document.user_id == user.id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
    file_path = Path(doc.file_path)
    if file_path.exists():
        file_path.unlink(missing_ok=True)
    delete_document_chunks(user.id, doc.id)
    db.delete(doc)
    db.commit()
    build_topic_map_and_weightage(db, user.id)
    return {"deleted": doc_id}


@app.get("/api/topics", response_model=list[TopicOut])
def list_topics(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    topics = (
        db.query(Topic)
        .filter(Topic.user_id == user.id)
        .order_by(Topic.past_paper_frequency.desc(), Topic.id.asc())
        .all()
    )
    return [
        TopicOut(
            id=t.id,
            name=t.name,
            parent_topic=t.parent_topic,
            subtopics=json.loads(t.subtopics_json or "[]"),
            past_paper_frequency=t.past_paper_frequency,
            exam_weightage=t.exam_weightage,
            source_citation=t.source_citation,
        )
        for t in topics
    ]


@app.post("/api/topics/rebuild", response_model=list[TopicOut])
def rebuild_topics(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    topics = build_topic_map_and_weightage(db, user.id)
    return [
        TopicOut(
            id=t.id,
            name=t.name,
            parent_topic=t.parent_topic,
            subtopics=json.loads(t.subtopics_json or "[]"),
            past_paper_frequency=t.past_paper_frequency,
            exam_weightage=t.exam_weightage,
            source_citation=t.source_citation,
        )
        for t in topics
    ]


@app.post("/api/quiz/generate", response_model=list[QuizQuestion])
def generate_quiz(
    payload: QuizGenerateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    questions = generate_quiz_session(
        db=db,
        user_id=user.id,
        topic_ids=payload.topic_ids,
        questions_per_topic=payload.questions_per_topic,
        include_short_answer=payload.include_short_answer,
    )
    if not questions:
        raise HTTPException(
            status_code=400,
            detail="No grounded questions could be generated. Upload a syllabus and study notes first.",
        )
    return questions


@app.post("/api/quiz/submit")
def submit_quiz(
    payload: QuizSubmitRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not payload.answers:
        raise HTTPException(status_code=400, detail="Submit at least one answer")
    return submit_and_evaluate_quiz(
        db=db,
        user_id=user.id,
        title=payload.title,
        answers=[a.model_dump() for a in payload.answers],
    )


@app.get("/api/gap-report", response_model=GapReportOut)
def get_gap_report(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return compute_gap_report(db, user.id)


@app.get("/api/revision-plan", response_model=RevisionPlanOut)
def get_revision_plan(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    plan = (
        db.query(RevisionPlan)
        .filter(RevisionPlan.user_id == user.id)
        .order_by(RevisionPlan.updated_at.desc())
        .first()
    )
    if not plan:
        return build_or_update_revision_plan(db, user.id, days_available=5, hours_per_day=2.0)

    payload = json.loads(plan.plan_json or "{}")
    return RevisionPlanOut(
        id=plan.id,
        days_available=plan.days_available,
        hours_per_day=plan.hours_per_day,
        updated_at=plan.updated_at.isoformat(),
        summary=payload.get("summary", ""),
        days=payload.get("days", []),
    )


@app.post("/api/revision-plan", response_model=RevisionPlanOut)
def update_revision_plan(
    payload: PlanGenerateRequest,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return build_or_update_revision_plan(
        db=db,
        user_id=user.id,
        days_available=payload.days_available,
        hours_per_day=payload.hours_per_day,
    )


@app.post("/api/tutor/ask", response_model=TutorAskResponse)
def ask_grounded_tutor(
    payload: TutorAskRequest,
    user: User = Depends(get_current_user),
):
    if not payload.question.strip():
        raise HTTPException(status_code=400, detail="Question cannot be empty")
    return answer_tutor_question_grounded(
        user_id=user.id,
        question=payload.question.strip(),
        topic_name=payload.topic_name,
    )


@app.get("/api/progress", response_model=list[AttemptSummaryOut])
def get_progress_history(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    attempts = (
        db.query(QuizAttempt)
        .filter(QuizAttempt.user_id == user.id)
        .order_by(QuizAttempt.created_at.asc(), QuizAttempt.id.asc())
        .all()
    )
    out: list[AttemptSummaryOut] = []
    for a in attempts:
        t_rows = (
            db.query(TopicResult)
            .filter(TopicResult.attempt_id == a.id)
            .order_by(TopicResult.id.asc())
            .all()
        )
        out.append(
            AttemptSummaryOut(
                id=a.id,
                title=a.title,
                total_questions=a.total_questions,
                correct_count=a.correct_count,
                accuracy_pct=a.accuracy_pct,
                created_at=a.created_at.isoformat(),
                topic_scores=[
                    {
                        "topic_name": tr.topic_name,
                        "accuracy_pct": tr.accuracy_pct,
                        "status": tr.status,
                    }
                    for tr in t_rows
                ],
            )
        )
    return out


@app.get("/api/rag/architecture")
def rag_architecture():
    return get_rag_architecture_spec()


# Serve built production React bundle on the same origin when frontend/dist exists
if (FRONTEND_DIST / "index.html").exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="API endpoint not found")
        candidate = FRONTEND_DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
