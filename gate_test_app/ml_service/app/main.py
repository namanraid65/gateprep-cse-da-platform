from __future__ import annotations

from typing import Any, Literal

from fastapi import FastAPI
from pydantic import BaseModel, Field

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


class PredictFeatureInput(BaseModel):
    prev_accuracy: float = Field(0.55, ge=0.0, le=1.0)
    topic_accuracy: float = Field(0.55, ge=0.0, le=1.0)
    avg_response_time: float = Field(60.0, ge=1.0, le=600.0)
    difficulty: str = "Medium"
    num_attempts: int = Field(0, ge=0)
    recent_accuracy_trend: float = Field(0.0, ge=-1.0, le=1.0)
    qtype: str = "MCQ"
    marks: int = 1


class BatchPredictInput(BaseModel):
    items: list[PredictFeatureInput]


class AdaptiveSelectInput(BaseModel):
    student_profile: dict[str, Any] = Field(default_factory=dict)
    candidates: list[dict[str, Any]] = Field(default_factory=list)
    count: int = Field(15, ge=1, le=65)
    target_prob: float = Field(0.58, ge=0.2, le=0.9)


class SemanticSearchInput(BaseModel):
    query: str = Field(..., min_length=2)
    top_k: int = Field(8, ge=1, le=30)
    subject: str | None = None
    stream: Literal["CS"] | None = "CS"
    only_questions: bool = True


class TutorAskInput(BaseModel):
    question: str = Field(..., min_length=3)
    subject: str | None = None
    topic: str | None = None
    top_k: int = Field(5, ge=1, le=10)
    mode: str = Field("explain")
    stream: Literal["CS"] = Field("CS")
    student_context: dict[str, Any] = Field(default_factory=dict)
    user_wrong_answer: str | None = None


class StudyPlanInput(BaseModel):
    topic_performance: list[dict[str, Any]] = Field(default_factory=list)
    days: int = Field(14, ge=7, le=365)
    daily_minutes: int = Field(90, ge=20, le=600)
    study_days_per_week: int = Field(7, ge=5, le=7)
    high_yield_catalog: list[dict[str, Any]] = Field(default_factory=list)
    priority_subjects: list[str] = Field(default_factory=list)
    subject_confidence: dict[str, str] = Field(default_factory=dict)
    strategy: str = Field("auto")
    syllabus_status: dict[str, str] = Field(default_factory=dict)
    mistake_counts: dict[str, int] = Field(default_factory=dict)


@app.get("/health")
def health() -> dict[str, Any]:
    return {
        "ok": True,
        "service": "GATEPrep ML & RAG Service",
        "models_loaded": predictor.rf_model is not None and predictor.lr_model is not None,
        "rag_documents": len(rag_engine.records),
        "embedding_backend": rag_engine.backend,
    }


@app.get("/model-metrics")
def get_model_metrics() -> dict[str, Any]:
    return predictor.metrics


@app.post("/retrain")
def retrain_models(include_mongo: bool = True) -> dict[str, Any]:
    return predictor.retrain(include_mongo=include_mongo)


@app.post("/predict")
def predict_single(payload: PredictFeatureInput) -> dict[str, Any]:
    return predictor.predict_one(payload.model_dump())


@app.post("/predict-batch")
def predict_batch(payload: BatchPredictInput) -> dict[str, Any]:
    preds = predictor.predict_batch([it.model_dump() for it in payload.items])
    return {"predictions": preds}


@app.post("/adaptive-select")
def adaptive_select(payload: AdaptiveSelectInput) -> dict[str, Any]:
    selected = predictor.rank_adaptive_questions(
        student_profile=payload.student_profile,
        candidates=payload.candidates,
        count=payload.count,
        target_prob=payload.target_prob,
    )
    return {"selected": selected, "count": len(selected)}


@app.post("/semantic-search")
def semantic_search(payload: SemanticSearchInput) -> dict[str, Any]:
    results = rag_engine.search(
        query=payload.query,
        top_k=payload.top_k,
        subject=payload.subject,
        only_questions=payload.only_questions,
        stream=payload.stream,
    )
    return {"results": results, "embedding_backend": rag_engine.backend}


@app.post("/tutor/ask")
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
    )


@app.post("/study-plan")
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
