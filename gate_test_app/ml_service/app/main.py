from __future__ import annotations

import hmac
import threading
import time
from collections import defaultdict, deque
from typing import Any, Literal

from fastapi import Depends, FastAPI, Header, HTTPException, Request, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from . import config as app_config
from .ml_predictor import GatePerformancePredictor
from .rag_engine import GateRagEngine
from .study_planner import generate_spaced_repetition_plan

app = FastAPI(
    title="GATEPrep AI/ML Adaptive Learning Service",
    version="1.0.0",
    description="Scikit-Learn performance predictor, Sentence-Transformers semantic search, RAG GATE Tutor, and spaced-repetition study planner.",
)

predictor = GatePerformancePredictor()
rag_engine = GateRagEngine()

_rate_lock = threading.Lock()
_rate_buckets: dict[str, deque[float]] = defaultdict(deque)


def reset_rate_limits() -> None:
    with _rate_lock:
        _rate_buckets.clear()


def _check_rate_limit(bucket_key: str, max_requests: int, window_seconds: int) -> int | None:
    now = time.monotonic()
    cutoff = now - window_seconds
    with _rate_lock:
        dq = _rate_buckets[bucket_key]
        while dq and dq[0] <= cutoff:
            dq.popleft()
        if len(dq) >= max_requests:
            retry_after = max(1, int(window_seconds - (now - dq[0])))
            return retry_after
        dq.append(now)
    return None


@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    path = request.url.path
    if path == "/health":
        return await call_next(request)

    client_ip = (
        request.headers.get("x-forwarded-for", "").split(",")[0].strip()
        or (request.client.host if request.client else "unknown")
    )
    if path == "/retrain":
        retry = _check_rate_limit(
            f"retrain:{client_ip}",
            app_config.ML_RETRAIN_LIMIT_PER_HOUR,
            3600,
        )
    else:
        retry = _check_rate_limit(
            f"api:{client_ip}",
            app_config.ML_RATE_LIMIT_PER_MIN,
            60,
        )
    if retry is not None:
        return JSONResponse(
            status_code=429,
            content={"detail": "Rate limit exceeded. Please retry later."},
            headers={"Retry-After": str(retry)},
        )
    return await call_next(request)


def require_service_auth(
    x_ml_api_key: str | None = Header(default=None, alias="X-ML-API-Key"),
) -> None:
    configured = (app_config.ML_SERVICE_API_KEY or "").strip()
    if not configured:
        if app_config.APP_ENV == "production":
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="ML service authentication is not configured.",
            )
        return
    if not x_ml_api_key or not hmac.compare_digest(x_ml_api_key.strip(), configured):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing ML service API key.",
        )


def require_retrain_auth(
    x_ml_api_key: str | None = Header(default=None, alias="X-ML-API-Key"),
) -> None:
    configured = (app_config.ML_SERVICE_API_KEY or "").strip()
    if not configured:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Retraining is disabled until ML_SERVICE_API_KEY is configured.",
        )
    if not x_ml_api_key or not hmac.compare_digest(x_ml_api_key.strip(), configured):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing ML service API key.",
        )


class PredictFeatureInput(BaseModel):
    prev_accuracy: float = Field(0.55, ge=0.0, le=1.0)
    topic_accuracy: float = Field(0.55, ge=0.0, le=1.0)
    avg_response_time: float = Field(60.0, ge=1.0, le=600.0)
    difficulty: Literal["Easy", "Medium", "Hard"] = "Medium"
    num_attempts: int = Field(0, ge=0, le=100000)
    recent_accuracy_trend: float = Field(0.0, ge=-1.0, le=1.0)
    qtype: Literal["MCQ", "MSQ", "NAT"] = "MCQ"
    marks: Literal[1, 2] = 1


class BatchPredictInput(BaseModel):
    items: list[PredictFeatureInput] = Field(..., max_length=100)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception):
    return JSONResponse(
        status_code=500,
        content={"detail": "Internal ML service error."},
    )


class AdaptiveSelectInput(BaseModel):
    student_profile: dict[str, Any] = Field(default_factory=dict)
    candidates: list[dict[str, Any]] = Field(default_factory=list, max_length=600)
    count: int = Field(15, ge=1, le=65)
    target_prob: float = Field(0.58, ge=0.2, le=0.9)
    incorrect_uids: list[str] = Field(default_factory=list, max_length=500)
    correct_uids: list[str] = Field(default_factory=list, max_length=1500)


class SemanticSearchInput(BaseModel):
    query: str = Field(..., min_length=2, max_length=500)
    top_k: int = Field(8, ge=1, le=30)
    subject: str | None = Field(default=None, max_length=120)
    stream: Literal["CS"] | None = "CS"
    only_questions: bool = True
    exclude_uids: list[str] = Field(default_factory=list, max_length=300)


class TutorAskInput(BaseModel):
    question: str = Field(..., min_length=3, max_length=2000)
    subject: str | None = Field(default=None, max_length=120)
    topic: str | None = Field(default=None, max_length=200)
    top_k: int = Field(5, ge=1, le=10)
    mode: Literal[
        "explain",
        "hint_first",
        "pyq_walkthrough",
        "practice_question",
        "diagnose_mistake",
    ] = Field("explain")
    stream: Literal["CS"] = Field("CS")
    student_context: dict[str, Any] = Field(default_factory=dict)
    user_wrong_answer: str | None = Field(default=None, max_length=200)
    exclude_uids: list[str] = Field(default_factory=list, max_length=300)


class StudyPlanInput(BaseModel):
    topic_performance: list[dict[str, Any]] = Field(default_factory=list, max_length=200)
    days: int = Field(14, ge=7, le=365)
    daily_minutes: int = Field(90, ge=20, le=600)
    study_days_per_week: int = Field(7, ge=5, le=7)
    high_yield_catalog: list[dict[str, Any]] = Field(default_factory=list, max_length=200)
    priority_subjects: list[str] = Field(default_factory=list, max_length=20)
    subject_confidence: dict[str, str] = Field(default_factory=dict)
    strategy: str = Field("auto", max_length=40)
    syllabus_status: dict[str, str] = Field(default_factory=dict)
    mistake_counts: dict[str, int] = Field(default_factory=dict)


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "service": "GATEPrep ML & RAG Service",
        "models_loaded": predictor.rf_model is not None and predictor.lr_model is not None,
        "artifact_status": predictor.artifact_status,
        "rag_documents": len(rag_engine.records),
        "rag_corpus_version": app_config.RAG_CORPUS_VERSION,
        "embedding_backend": rag_engine.backend,
    }


@app.get("/model-metrics", dependencies=[Depends(require_service_auth)])
def get_model_metrics() -> dict[str, Any]:
    return predictor.metrics


@app.post("/retrain", dependencies=[Depends(require_retrain_auth)])
def retrain_models(include_mongo: bool = True) -> dict[str, Any]:
    return predictor.retrain(include_mongo=include_mongo)


@app.post("/predict", dependencies=[Depends(require_service_auth)])
def predict_single(payload: PredictFeatureInput) -> dict[str, Any]:
    return predictor.predict_one(payload.model_dump())


@app.post("/predict-batch", dependencies=[Depends(require_service_auth)])
def predict_batch(payload: BatchPredictInput) -> dict[str, Any]:
    preds = predictor.predict_batch([it.model_dump() for it in payload.items])
    return {"predictions": preds}


@app.post("/adaptive-select", dependencies=[Depends(require_service_auth)])
def adaptive_select(payload: AdaptiveSelectInput) -> dict[str, Any]:
    selected = predictor.rank_adaptive_questions(
        student_profile=payload.student_profile,
        candidates=payload.candidates,
        count=payload.count,
        target_prob=payload.target_prob,
        incorrect_uids=payload.incorrect_uids,
        correct_uids=payload.correct_uids,
    )
    return {
        "selected": selected,
        "count": len(selected),
        "experimental": True,
        "is_synthetic_model": bool(predictor.artifact_status.get("synthetic_only", True)),
    }


@app.post("/semantic-search", dependencies=[Depends(require_service_auth)])
def semantic_search(payload: SemanticSearchInput) -> dict[str, Any]:
    results = rag_engine.search(
        query=payload.query,
        top_k=payload.top_k,
        subject=payload.subject,
        only_questions=payload.only_questions,
        stream=payload.stream,
        exclude_uids=payload.exclude_uids,
    )
    return {
        "results": results,
        "embedding_backend": rag_engine.backend,
        "corpus_version": app_config.RAG_CORPUS_VERSION,
    }


@app.post("/tutor/ask", dependencies=[Depends(require_service_auth)])
def tutor_ask(payload: TutorAskInput) -> dict[str, Any]:
    return rag_engine.answer_doubt(
        question=payload.question,
        subject=payload.subject,
        topic=payload.topic,
        top_k=payload.top_k,
        mode=payload.mode,
        stream=payload.stream,
        student_context=payload.student_context,
        user_wrong_answer=payload.user_wrong_answer,
        exclude_uids=payload.exclude_uids,
    )


@app.post("/study-plan", dependencies=[Depends(require_service_auth)])
def create_study_plan(payload: StudyPlanInput) -> dict[str, Any]:
    return generate_spaced_repetition_plan(
        topic_performance=payload.topic_performance,
        rag_engine=rag_engine,
        days=payload.days,
        daily_minutes=payload.daily_minutes,
        study_days_per_week=payload.study_days_per_week,
        high_yield_catalog=payload.high_yield_catalog,
        priority_subjects=payload.priority_subjects,
        subject_confidence=payload.subject_confidence,
        strategy=payload.strategy,
        syllabus_status=payload.syllabus_status,
        mistake_counts=payload.mistake_counts,
    )
