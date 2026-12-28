from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd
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
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from .config import ARTIFACTS_DIR, MONGODB_URI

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

DIFFICULTY_MAP = {"Easy": 0, "Medium": 1, "Hard": 2}
QTYPE_MAP = {"MCQ": 0, "NAT": 1, "MSQ": 2}

LR_MODEL_PATH = ARTIFACTS_DIR / "logistic_regression.joblib"
RF_MODEL_PATH = ARTIFACTS_DIR / "random_forest.joblib"
METRICS_PATH = ARTIFACTS_DIR / "model_metrics.json"


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -20.0, 20.0)))


def build_synthetic_gate_interactions(n_samples: int = 5000, seed: int = 42) -> pd.DataFrame:
    """
    Generate realistic student-question attempt records calibrated to GATE CSE dynamics:
    - Higher prior/topic mastery increases probability of answering correctly
    - Hard / MSQ / NAT questions lower success probability compared to Easy 1M MCQs
    - Very rushed (<18s) or stalled (>150s) responses indicate guessing or struggle
    - Positive recent accuracy trend reflects learning momentum
    """
    rng = np.random.default_rng(seed)

    prev_accuracy = rng.beta(4.0, 3.0, size=n_samples)
    topic_noise = rng.normal(0.0, 0.14, size=n_samples)
    topic_accuracy = np.clip(prev_accuracy + topic_noise, 0.05, 0.98)

    difficulty_code = rng.choice([0, 1, 2], size=n_samples, p=[0.28, 0.44, 0.28])
    qtype_code = rng.choice([0, 1, 2], size=n_samples, p=[0.52, 0.28, 0.20])
    marks = np.where(difficulty_code == 0, rng.choice([1, 2], size=n_samples, p=[0.78, 0.22]),
                     rng.choice([1, 2], size=n_samples, p=[0.25, 0.75]))
    num_attempts = rng.integers(0, 45, size=n_samples)
    recent_accuracy_trend = np.clip(rng.normal(0.02, 0.16, size=n_samples), -0.5, 0.5)

    # Response time depends on difficulty and student mastery
    base_time = 42.0 + difficulty_code * 28.0 + qtype_code * 10.0 + (1.0 - topic_accuracy) * 35.0
    avg_response_time = np.clip(base_time + rng.normal(0.0, 22.0, size=n_samples), 8.0, 260.0)

    # Non-linear log-odds model for realistic ground-truth labels
    time_penalty = np.where(avg_response_time < 18.0, -0.55,
                   np.where(avg_response_time > 145.0, -0.45 * ((avg_response_time - 145.0) / 80.0), 0.15))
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
        }
    )


def extract_real_attempts_df(mongo_uri: str) -> pd.DataFrame:
    """Optionally mine real completed TestAttempt records from MongoDB for continual training."""
    if not mongo_uri:
        return pd.DataFrame()
    try:
        from pymongo import MongoClient

        client = MongoClient(mongo_uri, serverSelectionTimeoutMS=3000)
        db = client["gateprep"]
        attempts = list(
            db["testattempts"]
            .find({"status": {"$in": ["SUBMITTED", "AUTO_SUBMITTED"]}})
            .sort("createdAt", 1)
        )
        client.close()
    except Exception:
        return pd.DataFrame()

    rows: list[dict[str, Any]] = []
    user_history: dict[str, dict[str, Any]] = {}

    for att in attempts:
        uid = str(att.get("userId", ""))
        hist = user_history.setdefault(
            uid, {"total": 0, "correct": 0, "topics": {}, "recent_pcts": []}
        )
        prev_acc = (hist["correct"] / hist["total"]) if hist["total"] > 0 else 0.55
        recent = hist["recent_pcts"]
        trend = ((recent[-1] - (sum(recent[:-1]) / len(recent[:-1]))) / 100.0) if len(recent) >= 2 else 0.0

        res_by_order = {r["order"]: r for r in att.get("detailedResults", []) if "order" in r}
        for it in att.get("items", []):
            res = res_by_order.get(it.get("order"))
            if not res or not res.get("isAttempted"):
                continue
            topic = it.get("topic", "General")
            t_stat = hist["topics"].setdefault(topic, {"total": 0, "correct": 0})
            topic_acc = (t_stat["correct"] / t_stat["total"]) if t_stat["total"] > 0 else prev_acc

            is_correct = 1 if res.get("isCorrect") else 0
            rows.append(
                {
                    "prev_accuracy": round(prev_acc, 4),
                    "topic_accuracy": round(topic_acc, 4),
                    "avg_response_time": float(max(5.0, min(300.0, it.get("timeSpentSeconds") or 60.0))),
                    "difficulty_code": DIFFICULTY_MAP.get(it.get("difficulty", "Medium"), 1),
                    "num_attempts": int(t_stat["total"]),
                    "recent_accuracy_trend": round(max(-0.5, min(0.5, trend)), 4),
                    "qtype_code": QTYPE_MAP.get(it.get("qtype", "MCQ"), 0),
                    "marks": int(it.get("marks") or 1),
                    "is_correct": is_correct,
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


def _evaluate_binary_model(name: str, model: Any, X_test: pd.DataFrame, y_test: np.ndarray) -> dict[str, Any]:
    y_prob = model.predict_proba(X_test)[:, 1]
    y_pred = (y_prob >= 0.5).astype(int)
    cm = confusion_matrix(y_test, y_pred).tolist()
    return {
        "model": name,
        "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
        "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
        "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
        "f1_score": round(float(f1_score(y_test, y_pred, zero_division=0)), 4),
        "roc_auc": round(float(roc_auc_score(y_test, y_prob)), 4),
        "brier_score": round(float(brier_score_loss(y_test, y_prob)), 4),
        "confusion_matrix": cm,
    }


def train_and_save_models(include_mongo: bool = True) -> dict[str, Any]:
    """Train Logistic Regression (baseline) and Random Forest classifier and save artifacts + metrics."""
    synth_df = build_synthetic_gate_interactions(n_samples=5000, seed=42)
    real_df = extract_real_attempts_df(MONGODB_URI) if include_mongo else pd.DataFrame()

    if len(real_df) > 0:
        df = pd.concat([synth_df, real_df], ignore_index=True)
    else:
        df = synth_df

    X = df[FEATURE_COLUMNS]
    y = df["is_correct"].values

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=0.20, random_state=42, stratify=y
    )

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

    lr_metrics = _evaluate_binary_model("Logistic Regression (Baseline)", lr_pipeline, X_test, y_test)
    rf_metrics = _evaluate_binary_model("Random Forest Classifier", rf_model, X_test, y_test)

    importances = {
        col: round(float(val), 4)
        for col, val in zip(FEATURE_COLUMNS, rf_model.feature_importances_)
    }
    lr_coeffs = {
        col: round(float(val), 4)
        for col, val in zip(FEATURE_COLUMNS, lr_pipeline.named_steps["clf"].coef_[0])
    }

    report = {
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "dataset": {
            "total_samples": int(len(df)),
            "synthetic_samples": int(len(synth_df)),
            "real_attempt_samples": int(len(real_df)),
            "train_samples": int(len(X_train)),
            "test_samples": int(len(X_test)),
            "positive_rate": round(float(y.mean()), 4),
        },
        "features": FEATURE_COLUMNS,
        "recommended_model": "random_forest" if rf_metrics["roc_auc"] >= lr_metrics["roc_auc"] else "logistic_regression",
        "models": {
            "logistic_regression": {**lr_metrics, "coefficients": lr_coeffs},
            "random_forest": {**rf_metrics, "feature_importances": importances},
        },
    }

    joblib.dump(lr_pipeline, LR_MODEL_PATH)
    joblib.dump(rf_model, RF_MODEL_PATH)
    METRICS_PATH.write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report


class GatePerformancePredictor:
    """Lazy-loading wrapper around trained Logistic Regression and Random Forest pipelines."""

    def __init__(self) -> None:
        self.lr_model = None
        self.rf_model = None
        self.metrics: dict[str, Any] = {}
        self.ensure_loaded()

    def ensure_loaded(self) -> None:
        if not (LR_MODEL_PATH.exists() and RF_MODEL_PATH.exists() and METRICS_PATH.exists()):
            self.metrics = train_and_save_models(include_mongo=False)
        self.lr_model = joblib.load(LR_MODEL_PATH)
        self.rf_model = joblib.load(RF_MODEL_PATH)
        self.metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8"))

    def retrain(self, include_mongo: bool = True) -> dict[str, Any]:
        self.metrics = train_and_save_models(include_mongo=include_mongo)
        self.lr_model = joblib.load(LR_MODEL_PATH)
        self.rf_model = joblib.load(RF_MODEL_PATH)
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

        results = []
        for idx, (lr_p, rf_p) in enumerate(zip(lr_probs, rf_probs)):
            prob = float(rf_p)
            band = "High Mastery" if prob >= 0.72 else "Optimal Challenge" if prob >= 0.45 else "Needs Practice"
            results.append(
                {
                    "index": idx,
                    "predicted_success_prob": round(prob, 4),
                    "rf_probability": round(float(rf_p), 4),
                    "lr_probability": round(float(lr_p), 4),
                    "predicted_label": 1 if prob >= 0.5 else 0,
                    "readiness_band": band,
                }
            )
        return results

    def rank_adaptive_questions(
        self,
        student_profile: dict[str, Any],
        candidates: list[dict[str, Any]],
        count: int = 15,
        target_prob: float = 0.58,
    ) -> list[dict[str, Any]]:
        """
        Score validated candidate questions by combining:
        1. Weak-topic priority (topics with lower accuracy / higher error rate score higher)
        2. Zone of Proximal Development (closest predicted P(correct) to ~0.58)
        3. Slight variety jitter so repeated adaptive sessions remain fresh
        """
        if not candidates:
            return []

        topic_stats = student_profile.get("topic_stats") or {}
        prev_acc = float(student_profile.get("prev_accuracy", 0.55))
        avg_time = float(student_profile.get("avg_response_time", 60.0))
        trend = float(student_profile.get("recent_accuracy_trend", 0.0))

        feature_rows = []
        for q in candidates:
            sub_name = q.get("subtopic") or ""
            top_name = q.get("topic") or ""
            t_info = topic_stats.get(sub_name) or topic_stats.get(top_name) or {}
            t_acc = float(t_info.get("accuracy", prev_acc * 100.0)) / 100.0
            t_attempts = int(t_info.get("attempts", 0))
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
        for q, feat, pred in zip(candidates, feature_rows, preds):
            p = pred["predicted_success_prob"]
            weakness_score = 1.0 - feat["topic_accuracy"]
            zpd_fit = 1.0 - min(1.0, abs(p - target_prob) / 0.55)
            unexplored_bonus = 0.04 if feat["num_attempts"] < 3 else 0.0
            priority = 0.60 * weakness_score + 0.34 * zpd_fit + unexplored_bonus
            scored.append(
                {
                    "uid": q.get("uid"),
                    "id": q.get("id") or q.get("_id"),
                    "subject": q.get("subject"),
                    "topic": q.get("topic"),
                    "subtopic": q.get("subtopic"),
                    "difficulty": q.get("difficulty"),
                    "qtype": q.get("qtype"),
                    "marks": q.get("marks"),
                    "predicted_success_prob": p,
                    "lr_probability": pred["lr_probability"],
                    "readiness_band": pred["readiness_band"],
                    "priority_score": round(float(priority), 4),
                    "reason": (
                        f"Weak topic focus ({round(feat['topic_accuracy']*100)}% acc)"
                        if feat["topic_accuracy"] < 0.65
                        else f"Calibrated {q.get('difficulty')} challenge ({round(p*100)}% predicted success)"
                    ),
                }
            )

        scored.sort(key=lambda x: x["priority_score"], reverse=True)
        # Ensure topic diversity instead of picking all 15 from a single topic
        selected = []
        topic_counts: dict[str, int] = {}
        max_per_topic = max(3, math.ceil(count / 3))
        for item in scored:
            t = item.get("topic") or "General"
            if topic_counts.get(t, 0) < max_per_topic:
                selected.append(item)
                topic_counts[t] = topic_counts.get(t, 0) + 1
            if len(selected) >= count:
                break

        if len(selected) < count:
            chosen_uids = {s["uid"] for s in selected}
            for item in scored:
                if item["uid"] not in chosen_uids:
                    selected.append(item)
                if len(selected) >= count:
                    break

        return selected
