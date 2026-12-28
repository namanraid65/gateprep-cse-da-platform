from __future__ import annotations

import hashlib
import json
import math
import os
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.dummy import DummyClassifier
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    brier_score_loss,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)
from sklearn.model_selection import GroupShuffleSplit, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .config import ARTIFACTS_DIR, MONGODB_URI

MODEL_ARTIFACT_VERSION = "2.0.0"

FEATURE_COLUMNS = [
    "prev_accuracy",
    "topic_accuracy",
    "avg_response_time",
    "difficulty_code",
    "num_attempts",
    "recent_accuracy_trend",
    "qtype_code",
    "marks",
]

FEATURE_SPEC: dict[str, dict[str, Any]] = {
    "prev_accuracy": {
        "type": "float",
        "range": [0.0, 1.0],
        "default": 0.55,
        "definition": "Overall historical accuracy on attempted questions prior to the target question (excludes unanswered).",
    },
    "topic_accuracy": {
        "type": "float",
        "range": [0.0, 1.0],
        "default": 0.55,
        "definition": "Historical accuracy on the target subtopic/topic (falls back to prev_accuracy when zero attempts exist).",
    },
    "avg_response_time": {
        "type": "float",
        "range": [5.0, 300.0],
        "default": 60.0,
        "definition": "Mean seconds spent per attempted question (excludes unanswered items; clipped to [5, 300]).",
    },
    "difficulty_code": {
        "type": "int",
        "range": [0, 2],
        "mapping": {"Easy": 0, "Medium": 1, "Hard": 2},
        "default": 1,
        "definition": "Ordinal difficulty encoding aligned with question bank metadata.",
    },
    "num_attempts": {
        "type": "int",
        "range": [0, 100000],
        "default": 0,
        "definition": "Prior count of attempted questions in the target topic/subtopic (never counts unanswered).",
    },
    "recent_accuracy_trend": {
        "type": "float",
        "range": [-0.5, 0.5],
        "default": 0.0,
        "definition": "Latest attempt accuracy minus mean of prior recent attempts (expressed on [-0.5, 0.5]).",
    },
    "qtype_code": {
        "type": "int",
        "range": [0, 2],
        "mapping": {"MCQ": 0, "NAT": 1, "MSQ": 2},
        "default": 0,
        "definition": "GATE question type encoding.",
    },
    "marks": {
        "type": "int",
        "range": [1, 2],
        "default": 1,
        "definition": "Official GATE question weight in marks (1 or 2).",
    },
}

DIFFICULTY_MAP = {"Easy": 0, "Medium": 1, "Hard": 2}
QTYPE_MAP = {"MCQ": 0, "NAT": 1, "MSQ": 2}

# Keep CS 2027 Linear Algebra out-of-syllabus guard aligned with Node cs2027SyllabusAllowlist.js
OUT_OF_SYLLABUS_LA_SUBTOPICS = {
    "subspaces",
    "span",
    "basis and dimension",
    "vector spaces",
    "vector spaces and subspaces",
    "basis",
    "dimension",
}
OUT_OF_SYLLABUS_LA_PYQ_UIDS = {"2014_CS3|15", "2007_CS|27"}
OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS = {
    "2008_CS|21",
    "2013_CS|23",
    "2014_CS3|56",
    "2015_CS3|36",
}
OUT_OF_SYLLABUS_PYQ_UIDS = OUT_OF_SYLLABUS_LA_PYQ_UIDS | OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS

SYNTHETIC_GENERATION_NOTES = (
    "Synthetic labels are sampled from Bernoulli(sigmoid(logit)) over 5,000 simulated GATE CSE interactions "
    "(no real student attempts). Inputs: prev_accuracy ~ Beta(4,3); topic_accuracy = clip(prev_accuracy + N(0,0.14)); "
    "difficulty_code ~ Categorical([0.28,0.44,0.28]); qtype_code ~ Categorical([0.52,0.28,0.20]); "
    "num_attempts ~ UniformInt(0,44); recent_accuracy_trend ~ clip(N(0.02,0.16)); "
    "avg_response_time depends on difficulty, qtype, and mastery. "
    "Logit = -1.35 + 1.65*prev_accuracy + 2.45*topic_accuracy - 0.72*difficulty_code - 0.28*qtype_code "
    "- 0.15*(marks-1) + 1.10*recent_accuracy_trend + 0.35*log1p(num_attempts)/log1p(45) "
    "+ time_penalty + 0.9*(topic_accuracy*(1 - difficulty_code/3)). "
    "IMPORTANT: Synthetic metrics reflect recoverability of that formula, NOT real-world student accuracy or GATE rank prediction."
)

LR_MODEL_PATH = ARTIFACTS_DIR / "logistic_regression.joblib"
RF_MODEL_PATH = ARTIFACTS_DIR / "random_forest.joblib"
METRICS_PATH = ARTIFACTS_DIR / "model_metrics.json"


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -20.0, 20.0)))


def _anonymize_student_id(raw_id: str) -> str:
    salt = os.getenv("ML_ANON_SALT", "gateprep-cs-2027-anon-salt")
    return hashlib.sha256(f"{salt}:{raw_id}".encode("utf-8")).hexdigest()[:16]


def _resolve_mongo_db_name(mongo_uri: str) -> str:
    try:
        parsed = urlparse(mongo_uri)
        name = (parsed.path or "").lstrip("/").split("?")[0].strip()
        if name:
            return name
    except Exception:
        pass
    return "gateprep"


def _is_eligible_cs_item(subject: str, topic: str, subtopic: str, uid: str = "") -> bool:
    if uid and uid in OUT_OF_SYLLABUS_PYQ_UIDS:
        return False
    s_low = (subject or "").lower()
    if "legacy" in s_low or "out of gate" in s_low or "removed from gate" in s_low:
        return False
    if s_low == "engineering mathematics" and (topic or "").strip().lower() == "linear algebra":
        if (subtopic or "").strip().lower() in OUT_OF_SYLLABUS_LA_SUBTOPICS:
            return False
    return True


def build_synthetic_gate_interactions(n_samples: int = 5000, seed: int = 42) -> pd.DataFrame:
    """
    Generate synthetic student-question attempt records calibrated to assumed GATE CSE dynamics.
    These records are strictly synthetic (never real student data) and are flagged as experimental.
    """
    rng = np.random.default_rng(seed)

    prev_accuracy = rng.beta(4.0, 3.0, size=n_samples)
    topic_noise = rng.normal(0.0, 0.14, size=n_samples)
    topic_accuracy = np.clip(prev_accuracy + topic_noise, 0.05, 0.98)

    difficulty_code = rng.choice([0, 1, 2], size=n_samples, p=[0.28, 0.44, 0.28])
    qtype_code = rng.choice([0, 1, 2], size=n_samples, p=[0.52, 0.28, 0.20])
    marks = np.where(
        difficulty_code == 0,
        rng.choice([1, 2], size=n_samples, p=[0.78, 0.22]),
        rng.choice([1, 2], size=n_samples, p=[0.25, 0.75]),
    )
    num_attempts = rng.integers(0, 45, size=n_samples)
    recent_accuracy_trend = np.clip(rng.normal(0.02, 0.16, size=n_samples), -0.5, 0.5)

    base_time = 42.0 + difficulty_code * 28.0 + qtype_code * 10.0 + (1.0 - topic_accuracy) * 35.0
    avg_response_time = np.clip(base_time + rng.normal(0.0, 22.0, size=n_samples), 8.0, 260.0)

    time_penalty = np.where(
        avg_response_time < 18.0,
        -0.55,
        np.where(avg_response_time > 145.0, -0.45 * ((avg_response_time - 145.0) / 80.0), 0.15),
    )
    experience_boost = 0.35 * np.log1p(num_attempts) / np.log1p(45.0)
    interaction_term = 0.9 * (topic_accuracy * (1.0 - difficulty_code / 3.0))

    logit = (
        -1.35
        + 1.65 * prev_accuracy
        + 2.45 * topic_accuracy
        - 0.72 * difficulty_code
        - 0.28 * qtype_code
        - 0.15 * (marks - 1)
        + 1.10 * recent_accuracy_trend
        + experience_boost
        + time_penalty
        + interaction_term
    )
    probs = _sigmoid(logit)
    label = rng.binomial(1, probs)

    return pd.DataFrame(
        {
            "prev_accuracy": np.round(prev_accuracy, 4),
            "topic_accuracy": np.round(topic_accuracy, 4),
            "avg_response_time": np.round(avg_response_time, 1),
            "difficulty_code": difficulty_code,
            "num_attempts": num_attempts,
            "recent_accuracy_trend": np.round(recent_accuracy_trend, 4),
            "qtype_code": qtype_code,
            "marks": marks,
            "is_correct": label,
            "is_synthetic": 1,
            "student_hash": [f"synth_{i % 250:04d}" for i in range(n_samples)],
            "attempted_at": "",
        }
    )


def extract_real_attempts_df(mongo_uri: str, require_consent: bool = True) -> pd.DataFrame:
    """
    Mine consented, anonymized completed TestAttempt records from MongoDB for continual training.
    Strictly excludes PII (name, email, IP, raw userId) from model features.
    """
    if not mongo_uri:
        return pd.DataFrame()
    try:
        from pymongo import MongoClient

        client = MongoClient(mongo_uri, serverSelectionTimeoutMS=3000)
        db = client[_resolve_mongo_db_name(mongo_uri)]
        consented_ids: set[str] | None = None
        if require_consent:
            consented_users = db["users"].find({"mlTrainingOptIn": True}, {"_id": 1})
            consented_ids = {str(u["_id"]) for u in consented_users}
            if not consented_ids:
                client.close()
                return pd.DataFrame()

        attempts = list(
            db["testattempts"]
            .find({"status": {"$in": ["SUBMITTED", "AUTO_SUBMITTED"]}})
            .sort("submittedAt", 1)
        )
        client.close()
    except Exception:
        return pd.DataFrame()

    rows: list[dict[str, Any]] = []
    seen_attempt_ids: set[str] = set()
    user_history: dict[str, dict[str, Any]] = {}

    for att in attempts:
        att_id = str(att.get("_id", ""))
        if att_id and att_id in seen_attempt_ids:
            continue
        if att_id:
            seen_attempt_ids.add(att_id)

        raw_uid = str(att.get("userId", ""))
        if not raw_uid:
            continue
        if consented_ids is not None and raw_uid not in consented_ids:
            continue

        anon_id = _anonymize_student_id(raw_uid)
        hist = user_history.setdefault(
            anon_id, {"total": 0, "correct": 0, "topics": {}, "recent_pcts": []}
        )
        prev_acc = (hist["correct"] / hist["total"]) if hist["total"] > 0 else 0.55
        recent = hist["recent_pcts"]
        trend = ((recent[-1] - (sum(recent[:-1]) / len(recent[:-1]))) / 100.0) if len(recent) >= 2 else 0.0
        submitted_at = att.get("submittedAt") or att.get("createdAt")
        attempted_at_iso = submitted_at.isoformat() if hasattr(submitted_at, "isoformat") else str(submitted_at or "")

        res_by_order = {r["order"]: r for r in att.get("detailedResults", []) if "order" in r}
        for it in att.get("items", []):
            res = res_by_order.get(it.get("order"))
            if not res or not res.get("isAttempted"):
                continue
            subj = it.get("subject", "")
            topic = it.get("topic", "General")
            subtopic = it.get("subtopic", topic)
            if not _is_eligible_cs_item(subj, topic, subtopic, str(it.get("uid", ""))):
                continue

            topic_key = f"{subj}::{subtopic or topic}"
            t_stat = hist["topics"].setdefault(topic_key, {"total": 0, "correct": 0})
            topic_acc = (t_stat["correct"] / t_stat["total"]) if t_stat["total"] > 0 else prev_acc

            raw_time = it.get("timeSpentSeconds")
            avg_t = float(raw_time) if raw_time is not None and float(raw_time) > 0 else 60.0
            is_correct = 1 if res.get("isCorrect") else 0
            rows.append(
                {
                    "prev_accuracy": round(prev_acc, 4),
                    "topic_accuracy": round(topic_acc, 4),
                    "avg_response_time": float(max(5.0, min(300.0, avg_t))),
                    "difficulty_code": DIFFICULTY_MAP.get(it.get("difficulty", "Medium"), 1),
                    "num_attempts": int(t_stat["total"]),
                    "recent_accuracy_trend": round(max(-0.5, min(0.5, trend)), 4),
                    "qtype_code": QTYPE_MAP.get(it.get("qtype", "MCQ"), 0),
                    "marks": int(2 if int(it.get("marks") or 1) == 2 else 1),
                    "is_correct": is_correct,
                    "is_synthetic": 0,
                    "student_hash": anon_id,
                    "attempted_at": attempted_at_iso,
                }
            )
            hist["total"] += 1
            hist["correct"] += is_correct
            t_stat["total"] += 1
            t_stat["correct"] += is_correct

        pct = float((att.get("summary") or {}).get("accuracy") or 0.0)
        hist["recent_pcts"].append(pct)
        if len(hist["recent_pcts"]) > 5:
            hist["recent_pcts"] = hist["recent_pcts"][-5:]

    return pd.DataFrame(rows)


def split_dataset_leakage_free(
    df: pd.DataFrame,
    seed: int = 42,
    prefer_time_split: bool = False,
) -> tuple[pd.DataFrame, pd.DataFrame, pd.DataFrame, str]:
    """
    Create disjoint train / validation / test (60% / 20% / 20%) splits without leakage.
    - When `prefer_time_split=True` and timestamps exist, uses chronological splitting.
    - When `student_hash` has >= 5 distinct students, uses GroupShuffleSplit so no student
      leaks across train, validation, and test partitions.
    - Otherwise falls back to stratified random split.
    """
    if prefer_time_split and "attempted_at" in df.columns and (df["attempted_at"].astype(str) != "").all():
        ordered = df.sort_values("attempted_at").reset_index(drop=True)
        n = len(ordered)
        tr_end = max(1, int(n * 0.60))
        va_end = max(tr_end + 1, int(n * 0.80))
        return ordered.iloc[:tr_end], ordered.iloc[tr_end:va_end], ordered.iloc[va_end:], "chronological_time_split"

    if "student_hash" in df.columns and df["student_hash"].nunique() >= 5:
        gss1 = GroupShuffleSplit(n_splits=1, test_size=0.20, random_state=seed)
        train_val_idx, test_idx = next(gss1.split(df, df["is_correct"], groups=df["student_hash"]))
        train_val_df = df.iloc[train_val_idx].reset_index(drop=True)
        test_df = df.iloc[test_idx].reset_index(drop=True)

        gss2 = GroupShuffleSplit(n_splits=1, test_size=0.25, random_state=seed + 1)
        train_idx, val_idx = next(
            gss2.split(train_val_df, train_val_df["is_correct"], groups=train_val_df["student_hash"])
        )
        return (
            train_val_df.iloc[train_idx].reset_index(drop=True),
            train_val_df.iloc[val_idx].reset_index(drop=True),
            test_df,
            "group_by_student_split",
        )

    y = df["is_correct"].values
    train_val_df, test_df = train_test_split(df, test_size=0.20, random_state=seed, stratify=y)
    train_df, val_df = train_test_split(
        train_val_df, test_size=0.25, random_state=seed + 1, stratify=train_val_df["is_correct"].values
    )
    return train_df.reset_index(drop=True), val_df.reset_index(drop=True), test_df.reset_index(drop=True), "stratified_random_split"


def _compute_metrics_from_probs(name: str, y_true: np.ndarray, y_prob: np.ndarray) -> dict[str, Any]:
    y_pred = (y_prob >= 0.5).astype(int)
    cm = confusion_matrix(y_true, y_pred, labels=[0, 1]).tolist()
    roc_val = round(float(roc_auc_score(y_true, y_prob)), 4) if len(np.unique(y_true)) > 1 else None
    return {
        "model": name,
        "accuracy": round(float(accuracy_score(y_true, y_pred)), 4),
        "precision": round(float(precision_score(y_true, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_true, y_pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_true, y_pred, zero_division=0)), 4),
        "roc_auc": roc_val,
        "brier_score": round(float(brier_score_loss(y_true, y_prob)), 4),
        "confusion_matrix": cm,
    }


def _evaluate_binary_model(name: str, model: Any, X_eval: pd.DataFrame, y_eval: np.ndarray) -> dict[str, Any]:
    y_prob = model.predict_proba(X_eval)[:, 1]
    return _compute_metrics_from_probs(name, y_eval, y_prob)


def _prior_accuracy_baseline_probs(X_eval: pd.DataFrame) -> np.ndarray:
    """Simple non-ML rule baseline: average of overall prior accuracy and topic accuracy."""
    probs = 0.5 * X_eval["prev_accuracy"].to_numpy(dtype=float) + 0.5 * X_eval["topic_accuracy"].to_numpy(dtype=float)
    return np.clip(probs, 0.0, 1.0)


def _wrap_artifact(model: Any, model_name: str, synthetic_only: bool) -> dict[str, Any]:
    return {
        "model": model,
        "metadata": {
            "model_name": model_name,
            "artifact_version": MODEL_ARTIFACT_VERSION,
            "sklearn_version": sklearn.__version__,
            "features": list(FEATURE_COLUMNS),
            "synthetic_only": synthetic_only,
            "trained_at": datetime.now(timezone.utc).isoformat(),
        },
    }


def _unwrap_artifact(loaded: Any) -> tuple[Any, dict[str, Any]]:
    if isinstance(loaded, dict) and "model" in loaded and "metadata" in loaded:
        return loaded["model"], dict(loaded["metadata"])
    return loaded, {"artifact_version": "1.0.0-legacy", "sklearn_version": "unknown", "features": list(FEATURE_COLUMNS)}


def train_and_save_models(include_mongo: bool = True, require_consent: bool = True) -> dict[str, Any]:
    """
    Train Logistic Regression and Random Forest models using a 3-way leakage-free split
    (train / validation / test) and compare against majority-class & prior-accuracy baselines.
    """
    synth_df = build_synthetic_gate_interactions(n_samples=5000, seed=42)
    real_df = extract_real_attempts_df(MONGODB_URI, require_consent=require_consent) if include_mongo else pd.DataFrame()
    synthetic_only = len(real_df) == 0

    df = pd.concat([synth_df, real_df], ignore_index=True) if len(real_df) > 0 else synth_df
    train_df, val_df, test_df, split_strategy = split_dataset_leakage_free(
        df, seed=42, prefer_time_split=(len(real_df) >= 200 and synthetic_only is False)
    )

    X_train, y_train = train_df[FEATURE_COLUMNS], train_df["is_correct"].values
    X_val, y_val = val_df[FEATURE_COLUMNS], val_df["is_correct"].values
    X_test, y_test = test_df[FEATURE_COLUMNS], test_df["is_correct"].values

    # Simple Baselines
    majority_clf = DummyClassifier(strategy="most_frequent")
    majority_clf.fit(X_train, y_train)
    maj_test_metrics = _evaluate_binary_model("Baseline: Majority Class", majority_clf, X_test, y_test)
    prior_test_metrics = _compute_metrics_from_probs(
        "Baseline: Prior + Topic Accuracy Average", y_test, _prior_accuracy_baseline_probs(X_test)
    )

    # Candidate ML Models
    lr_pipeline = Pipeline(
        [
            ("scaler", StandardScaler()),
            ("clf", LogisticRegression(max_iter=1000, C=1.0, random_state=42)),
        ]
    )
    lr_pipeline.fit(X_train, y_train)

    rf_model = RandomForestClassifier(
        n_estimators=160,
        max_depth=10,
        min_samples_leaf=4,
        random_state=42,
        n_jobs=-1,
    )
    rf_model.fit(X_train, y_train)

    lr_val_metrics = _evaluate_binary_model("Logistic Regression", lr_pipeline, X_val, y_val)
    rf_val_metrics = _evaluate_binary_model("Random Forest Classifier", rf_model, X_val, y_val)
    lr_test_metrics = _evaluate_binary_model("Logistic Regression", lr_pipeline, X_test, y_test)
    rf_test_metrics = _evaluate_binary_model("Random Forest Classifier", rf_model, X_test, y_test)

    importances = {
        col: round(float(val), 4)
        for col, val in zip(FEATURE_COLUMNS, rf_model.feature_importances_)
    }
    lr_coeffs = {
        col: round(float(val), 4)
        for col, val in zip(FEATURE_COLUMNS, lr_pipeline.named_steps["clf"].coef_[0])
    }

    best_auc_model = (
        "random_forest"
        if (rf_val_metrics["roc_auc"] or 0.0) >= (lr_val_metrics["roc_auc"] or 0.0)
        else "logistic_regression"
    )
    best_test_auc = (
        rf_test_metrics["roc_auc"] if best_auc_model == "random_forest" else lr_test_metrics["roc_auc"]
    )
    prior_auc = prior_test_metrics["roc_auc"] or 0.5
    beats_baselines = bool((best_test_auc or 0.0) > prior_auc)

    report = {
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "artifact_version": MODEL_ARTIFACT_VERSION,
        "sklearn_version": sklearn.__version__,
        "experimental": True,
        "synthetic_only": synthetic_only,
        "prediction_label": "experimental_estimate",
        "disclaimer": (
            "EXPERIMENTAL ESTIMATE: Trained exclusively on synthetic data (0 real consented student attempts). "
            "Do NOT interpret metrics as real-world predictive accuracy or GATE rank prediction."
            if synthetic_only
            else "EXPERIMENTAL ESTIMATE: Hybrid synthetic + consented anonymized attempts. Validate thoroughly before high-stakes decisions."
        ),
        "synthetic_generation_notes": SYNTHETIC_GENERATION_NOTES,
        "anonymization_policy": {
            "requires_user_opt_in_field": "users.mlTrainingOptIn === true",
            "pii_excluded": ["name", "email", "ip", "raw_user_id", "passwordHash"],
            "grouping_key": "salted_sha256_prefix_16",
        },
        "dataset": {
            "total_samples": int(len(df)),
            "synthetic_samples": int(len(synth_df)),
            "real_attempt_samples": int(len(real_df)),
            "synthetic_only": synthetic_only,
            "train_samples": int(len(train_df)),
            "validation_samples": int(len(val_df)),
            "test_samples": int(len(test_df)),
            "split_strategy": split_strategy,
            "unique_groups": int(df["student_hash"].nunique()),
            "positive_rate": round(float(df["is_correct"].mean()), 4),
            "insufficient_real_data": len(real_df) < 200,
        },
        "features": FEATURE_COLUMNS,
        "feature_spec": FEATURE_SPEC,
        "baselines": {
            "majority_class": maj_test_metrics,
            "prior_accuracy_average": prior_test_metrics,
        },
        "beats_baselines_on_test": beats_baselines,
        "recommended_model": best_auc_model,
        "models": {
            "logistic_regression": {
                **lr_test_metrics,
                "validation_metrics": lr_val_metrics,
                "coefficients": lr_coeffs,
            },
            "random_forest": {
                **rf_test_metrics,
                "validation_metrics": rf_val_metrics,
                "feature_importances": importances,
            },
        },
    }

    joblib.dump(_wrap_artifact(lr_pipeline, "logistic_regression", synthetic_only), LR_MODEL_PATH)
    joblib.dump(_wrap_artifact(rf_model, "random_forest", synthetic_only), RF_MODEL_PATH)
    METRICS_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


class GatePerformancePredictor:
    """Lazy-loading wrapper around trained Logistic Regression and Random Forest pipelines."""

    def __init__(self) -> None:
        self.lr_model = None
        self.rf_model = None
        self.metrics: dict[str, Any] = {}
        self.artifact_status: dict[str, Any] = {
            "compatible": False,
            "warnings": [],
            "sklearn_version": sklearn.__version__,
            "artifact_sklearn_version": "unknown",
            "artifact_version": "unknown",
            "synthetic_only": True,
            "experimental": True,
        }
        self.ensure_loaded()

    def ensure_loaded(self) -> None:
        warnings: list[str] = []
        if not (LR_MODEL_PATH.exists() and RF_MODEL_PATH.exists() and METRICS_PATH.exists()):
            self.metrics = train_and_save_models(include_mongo=False)
            warnings.append("Artifacts were missing and regenerated using synthetic-only training data.")

        try:
            lr_raw = joblib.load(LR_MODEL_PATH)
            rf_raw = joblib.load(RF_MODEL_PATH)
            self.lr_model, lr_meta = _unwrap_artifact(lr_raw)
            self.rf_model, rf_meta = _unwrap_artifact(rf_raw)
            self.metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8"))
        except Exception:
            warnings.append("Saved artifacts failed to load; rebuilt synthetic baseline artifacts safely.")
            self.metrics = train_and_save_models(include_mongo=False)
            self.lr_model, lr_meta = _unwrap_artifact(joblib.load(LR_MODEL_PATH))
            self.rf_model, rf_meta = _unwrap_artifact(joblib.load(RF_MODEL_PATH))

        art_sklearn = str(rf_meta.get("sklearn_version") or self.metrics.get("sklearn_version") or "unknown")
        art_features = list(rf_meta.get("features") or self.metrics.get("features") or [])
        compatible = True

        if art_sklearn not in ("unknown", sklearn.__version__):
            compatible = False
            warnings.append(
                f"scikit-learn mismatch: artifact built with {art_sklearn}, runtime is {sklearn.__version__}."
            )
        if art_features and art_features != FEATURE_COLUMNS:
            compatible = False
            warnings.append("Artifact feature schema does not match runtime FEATURE_COLUMNS.")
        if self.lr_model is None or self.rf_model is None:
            compatible = False
            warnings.append("One or more model objects failed validation.")

        ds = self.metrics.get("dataset") or {}
        synthetic_only = bool(self.metrics.get("synthetic_only", ds.get("real_attempt_samples", 0) == 0))
        self.artifact_status = {
            "compatible": compatible,
            "warnings": warnings,
            "sklearn_version": sklearn.__version__,
            "artifact_sklearn_version": art_sklearn,
            "artifact_version": str(rf_meta.get("artifact_version") or self.metrics.get("artifact_version") or "1.0.0"),
            "synthetic_only": synthetic_only,
            "experimental": bool(self.metrics.get("experimental", True)),
        }

    def retrain(self, include_mongo: bool = True) -> dict[str, Any]:
        self.metrics = train_and_save_models(include_mongo=include_mongo)
        self.ensure_loaded()
        return self.metrics

    def _to_frame(self, rows: list[dict[str, Any]]) -> pd.DataFrame:
        formatted = []
        for r in rows:
            diff_val = r.get("difficulty_code")
            if diff_val is None:
                diff_val = DIFFICULTY_MAP.get(str(r.get("difficulty", "Medium")), 1)
            qtype_val = r.get("qtype_code")
            if qtype_val is None:
                qtype_val = QTYPE_MAP.get(str(r.get("qtype", "MCQ")), 0)

            formatted.append(
                {
                    "prev_accuracy": float(np.clip(r.get("prev_accuracy", 0.55), 0.0, 1.0)),
                    "topic_accuracy": float(np.clip(r.get("topic_accuracy", 0.55), 0.0, 1.0)),
                    "avg_response_time": float(np.clip(r.get("avg_response_time", 60.0), 5.0, 300.0)),
                    "difficulty_code": int(diff_val),
                    "num_attempts": int(max(0, r.get("num_attempts", 0))),
                    "recent_accuracy_trend": float(np.clip(r.get("recent_accuracy_trend", 0.0), -0.5, 0.5)),
                    "qtype_code": int(qtype_val),
                    "marks": int(2 if int(r.get("marks", 1)) == 2 else 1),
                }
            )
        return pd.DataFrame(formatted, columns=FEATURE_COLUMNS)

    def predict_one(self, features: dict[str, Any]) -> dict[str, Any]:
        return self.predict_batch([features])[0]

    def predict_batch(self, items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not items:
            return []
        df = self._to_frame(items)
        lr_probs = self.lr_model.predict_proba(df)[:, 1]
        rf_probs = self.rf_model.predict_proba(df)[:, 1]

        rec_model = self.metrics.get("recommended_model", "random_forest")
        synthetic_only = bool(self.artifact_status.get("synthetic_only", True))
        results = []
        for idx, (lr_p, rf_p) in enumerate(zip(lr_probs, rf_probs)):
            prob = float(lr_p) if rec_model == "logistic_regression" else float(rf_p)
            band = "High Mastery" if prob >= 0.72 else "Optimal Challenge" if prob >= 0.45 else "Needs Practice"
            results.append(
                {
                    "index": idx,
                    "predicted_success_prob": round(prob, 4),
                    "rf_probability": round(float(rf_p), 4),
                    "lr_probability": round(float(lr_p), 4),
                    "predicted_label": 1 if prob >= 0.5 else 0,
                    "readiness_band": band,
                    "model_used": rec_model,
                    "experimental": True,
                    "is_synthetic_model": synthetic_only,
                    "prediction_label": "experimental_estimate",
                }
            )
        return results

    def rank_adaptive_questions(
        self,
        student_profile: dict[str, Any],
        candidates: list[dict[str, Any]],
        count: int = 15,
        target_prob: float = 0.58,
        incorrect_uids: list[str] | None = None,
        correct_uids: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        """
        Transparent GATE CSE adaptive selection strategy:
        1. Strictly filters out legacy / out-of-syllabus CS 2027 items.
        2. Prioritizes weak topics & previously incorrect questions for targeted revision.
        3. Deprioritizes (and avoids when enough fresh items exist) already-answered-correctly questions.
        4. Balances difficulty mix (Easy / Medium / Hard) and topic diversity across the session.
        """
        if not candidates:
            return []

        eligible_candidates = [
            q
            for q in candidates
            if _is_eligible_cs_item(
                str(q.get("subject", "")),
                str(q.get("topic", "")),
                str(q.get("subtopic", "")),
                str(q.get("uid", "")),
            )
        ]
        if not eligible_candidates:
            return []

        incorrect_set = set(incorrect_uids or student_profile.get("incorrect_uids") or [])
        correct_set = set(correct_uids or student_profile.get("correct_uids") or [])
        fresh_or_retry = [q for q in eligible_candidates if q.get("uid") not in correct_set]
        pool = fresh_or_retry if len(fresh_or_retry) >= count else eligible_candidates

        topic_stats = student_profile.get("topic_stats") or {}
        prev_acc = float(student_profile.get("prev_accuracy", 0.55))
        avg_time = float(student_profile.get("avg_response_time", 60.0))
        trend = float(student_profile.get("recent_accuracy_trend", 0.0))

        feature_rows = []
        meta_flags: list[dict[str, Any]] = []
        for q in pool:
            subj = q.get("subject") or ""
            top_name = q.get("topic") or ""
            sub_name = q.get("subtopic") or ""
            t_info = (
                topic_stats.get(f"{subj}::{sub_name}")
                or topic_stats.get(f"{subj}::{top_name}")
                or topic_stats.get(sub_name)
                or topic_stats.get(top_name)
                or {}
            )
            has_topic_history = bool(t_info) and int(t_info.get("attempts", 0)) > 0
            t_acc = float(t_info.get("accuracy", prev_acc * 100.0)) / 100.0
            t_attempts = int(t_info.get("attempts", 0))
            is_retry_wrong = q.get("uid") in incorrect_set
            already_correct = q.get("uid") in correct_set
            meta_flags.append(
                {
                    "has_history": has_topic_history,
                    "is_retry_wrong": is_retry_wrong,
                    "already_correct": already_correct,
                }
            )
            feature_rows.append(
                {
                    "prev_accuracy": prev_acc,
                    "topic_accuracy": t_acc,
                    "avg_response_time": float(t_info.get("avg_time", avg_time)),
                    "difficulty": q.get("difficulty", "Medium"),
                    "num_attempts": t_attempts,
                    "recent_accuracy_trend": trend,
                    "qtype": q.get("qtype", "MCQ"),
                    "marks": q.get("marks", 1),
                }
            )

        preds = self.predict_batch(feature_rows)
        scored = []
        for q, feat, pred, flags in zip(pool, feature_rows, preds, meta_flags):
            p = pred["predicted_success_prob"]
            weakness_score = 1.0 - feat["topic_accuracy"]
            zpd_fit = 1.0 - min(1.0, abs(p - target_prob) / 0.55)
            unexplored_bonus = 0.08 if feat["num_attempts"] < 3 else 0.0
            retry_boost = 0.28 if flags["is_retry_wrong"] else 0.0
            repeat_penalty = -0.35 if flags["already_correct"] else 0.0
            priority = 0.52 * weakness_score + 0.28 * zpd_fit + unexplored_bonus + retry_boost + repeat_penalty

            if flags["is_retry_wrong"]:
                reason = f"Revision: previously incorrect in {q.get('subtopic') or q.get('topic')}"
            elif not flags["has_history"]:
                reason = f"Insufficiently practiced topic ({q.get('difficulty')} · experimental est. {round(p*100)}%)"
            elif feat["topic_accuracy"] < 0.65:
                reason = f"Weak topic focus ({round(feat['topic_accuracy']*100)}% acc, {feat['num_attempts']} attempts)"
            else:
                reason = f"Balanced {q.get('difficulty')} challenge (experimental est. {round(p*100)}%)"

            scored.append(
                {
                    "uid": q.get("uid"),
                    "id": q.get("id") or q.get("_id"),
                    "subject": q.get("subject"),
                    "topic": q.get("topic"),
                    "subtopic": q.get("subtopic"),
                    "difficulty": q.get("difficulty") or "Medium",
                    "qtype": q.get("qtype"),
                    "marks": q.get("marks"),
                    "predicted_success_prob": p,
                    "lr_probability": pred["lr_probability"],
                    "rf_probability": pred["rf_probability"],
                    "readiness_band": pred["readiness_band"],
                    "experimental": True,
                    "is_synthetic_model": pred["is_synthetic_model"],
                    "prediction_label": "experimental_estimate",
                    "priority_score": round(float(priority), 4),
                    "is_retry_wrong": flags["is_retry_wrong"],
                    "reason": reason,
                }
            )

        scored.sort(key=lambda x: x["priority_score"], reverse=True)

        # Balance difficulty mix (approx 30% Easy / 45% Medium / 25% Hard) & cap per-topic repeats
        easy_cap = max(1, math.ceil(count * 0.35))
        med_cap = max(1, math.ceil(count * 0.50))
        hard_cap = max(1, math.ceil(count * 0.35))
        diff_caps = {"Easy": easy_cap, "Medium": med_cap, "Hard": hard_cap}
        diff_counts: dict[str, int] = {"Easy": 0, "Medium": 0, "Hard": 0}
        topic_counts: dict[str, int] = {}
        max_per_topic = max(3, math.ceil(count / 3))

        selected: list[dict[str, Any]] = []
        chosen_uids: set[str] = set()

        # Pass 1: respect both topic cap and difficulty balance cap
        for item in scored:
            t_key = f"{item.get('subject') or ''}::{item.get('subtopic') or item.get('topic') or 'General'}"
            d_key = item.get("difficulty") or "Medium"
            if topic_counts.get(t_key, 0) < max_per_topic and diff_counts.get(d_key, 0) < diff_caps.get(d_key, count):
                selected.append(item)
                chosen_uids.add(str(item.get("uid")))
                topic_counts[t_key] = topic_counts.get(t_key, 0) + 1
                diff_counts[d_key] = diff_counts.get(d_key, 0) + 1
            if len(selected) >= count:
                break

        # Pass 2: relax difficulty cap, keep topic diversity
        if len(selected) < count:
            for item in scored:
                uid = str(item.get("uid"))
                if uid in chosen_uids:
                    continue
                t_key = f"{item.get('subject') or ''}::{item.get('subtopic') or item.get('topic') or 'General'}"
                if topic_counts.get(t_key, 0) < max_per_topic:
                    selected.append(item)
                    chosen_uids.add(uid)
                    topic_counts[t_key] = topic_counts.get(t_key, 0) + 1
                if len(selected) >= count:
                    break

        # Pass 3: fill remaining by highest priority score
        if len(selected) < count:
            for item in scored:
                uid = str(item.get("uid"))
                if uid not in chosen_uids:
                    selected.append(item)
                    chosen_uids.add(uid)
                if len(selected) >= count:
                    break

        return selected
