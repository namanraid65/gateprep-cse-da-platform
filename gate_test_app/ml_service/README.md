# GATEPrep ML & RAG Service (CS-Only · GATE 2027)

Python FastAPI microservice powering:
- **Experimental Performance Prediction** (`Logistic Regression` + `Random Forest` vs majority & prior-accuracy baselines)
- **Adaptive Question Selection** (weak-topic focus, retry of previously incorrect items, skip already-correct items, Easy/Medium/Hard & topic diversity balance, strict CS 2027 allowlist)
- **Semantic Search & Grounded RAG AI Tutor** (TF-IDF + optional Sentence-Transformers embeddings, duplicate suppression, low-confidence clarification, active-exam protections enforced by Node backend)
- **Spaced-Repetition Study Planner** (monotonic `INITIAL -> DAY_1 -> DAY_3 -> DAY_7 -> DAY_15 -> DAY_30`, daily budget caps, Completed-topic exclusion, CS 2027 only)

## Important Honest Limitations
- Default trained models (`artifacts/logistic_regression.joblib`, `artifacts/random_forest.joblib`) are trained on **5,000 synthetic interactions** (`synthetic_only: true`, `experimental: true`).
- Metrics in `artifacts/model_metrics.json` measure recoverability of the documented synthetic log-odds formula, **not** real-world student accuracy or GATE rank prediction.
- All prediction endpoints return `prediction_label: "experimental_estimate"` and `is_synthetic_model: true` until trained on sufficient consented real student data (`users.mlTrainingOptIn === true`).
- PII (`name`, `email`, `ip`, raw `userId`) is strictly excluded from model features; real attempts are grouped using a salted SHA-256 prefix hash (`ML_ANON_SALT`).

## 8 Shared Model Input Features (Node ↔ Python Parity)
1. `prev_accuracy` (`float`, `[0.0, 1.0]`): Overall prior accuracy on attempted questions (excludes unanswered).
2. `topic_accuracy` (`float`, `[0.0, 1.0]`): Prior accuracy on the target subtopic/topic (defaults to `prev_accuracy`).
3. `avg_response_time` (`float`, `[5.0, 300.0]`): Mean seconds per attempted question (excludes unanswered).
4. `difficulty_code` (`int`, `0=Easy, 1=Medium, 2=Hard`).
5. `num_attempts` (`int`, `>=0`): Prior attempted count in the target subtopic/topic.
6. `recent_accuracy_trend` (`float`, `[-0.5, 0.5]`): Latest attempt accuracy minus prior recent average.
7. `qtype_code` (`int`, `0=MCQ, 1=NAT, 2=MSQ`).
8. `marks` (`int`, `1` or `2`).

## Install, Train, Test & Run
```bash
pip install -r requirements.txt
# Optional dense embeddings:
# pip install -r requirements-embeddings.txt

# Train models (3-way train/val/test split + baseline comparison) and rebuild RAG index:
python train_models.py --no-mongo --tfidf-only

# Run automated tests:
pytest -v

# Start server (set ML_SERVICE_API_KEY in production!):
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

## Security & Deployment
- Copy `.env.example` to `.env` and set `ML_SERVICE_API_KEY` (same secret as backend `ML_SERVICE_API_KEY`).
- In `APP_ENV=production`, all endpoints except `/health` fail closed (`503`) if `ML_SERVICE_API_KEY` is unset.
- `/retrain` always fails closed (`403` when key unset, `401` when key invalid) and is rate-limited.
- If the ML service is offline, the Node backend gracefully falls back to local heuristics, MongoDB hybrid search, and the synchronized Node spaced-repetition planner while returning `fallback: true`.
