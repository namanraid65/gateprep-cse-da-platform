# GATEPrep — AI/ML Powered Adaptive Learning & GATE CSE Examination Platform

An intelligent, production-ready **GATE Computer Science & Engineering (CSE)** preparation and Computer-Based Test (CBT) platform combining:
- **Realistic GATE CBT Engine** (server-controlled countdown timers, autosave, tab-switch proctoring, virtual scientific calculator, exact GATE `+1/-1/3`, `+2/-2/3`, MSQ, NAT marking)
- **ML Performance Prediction** (**Scikit-Learn** Logistic Regression baseline + Random Forest Classifier trained on historical mastery, topic accuracy, response time, difficulty, attempt count, and learning trend)
- **Adaptive Test Generator** (targets weak topics in the student's optimal challenge zone using live ML predictions)
- **AI GATE Tutor (RAG + LLM)** (**Sentence-Transformers** `all-MiniLM-L6-v2` semantic retrieval over 1,992 GATE PYQs + study notes, paired with swappable Groq / OpenAI / Ollama / grounded local RAG synthesis)
- **Personalized Spaced-Repetition Study Planner** (SM-2 review intervals + daily/weekly completion tracking + one-click topic drills)
- **Smart Semantic Question Recommendations** (NLP cosine similarity search across the verified question bank)
- **Graceful Degradation** (all core exam, analytics, and adaptive/tutor fallbacks continue working even if the Python FastAPI ML microservice is offline)

---

## Pre-Seeded Question Bank
- **1,985 Official GATE CSE PYQs (2007–2026)** across 30 exam papers with diagrams, code blocks, tables, KaTeX math, official keys, and structured step-by-step solutions (`Concept & Key Idea`, `Step-by-Step Solution`, `Option-by-Option Analysis`, `Final Answer`).
- **7 Curated & Verified GATE CSE Practice Questions** covering Linear Algebra (`Subspaces`, `Span`, `Basis and Dimension`, `LU Decomposition`).
- **Demo Student Account:** `demo@gateprep.in` / `GatePrep@2027` (plus Google/Gmail OAuth Sign-In support).

---

## Project Architecture & Directory Structure

```text
gate_test_app/
├── assets/                          # Official extracted diagrams & math PNGs served at /assets
├── data/
│   └── questions_web.json           # 1,985 official GATE CSE PYQs with detailed solutions
├── ml_service/                      # Python + FastAPI AI/ML Microservice (:8000)
│   ├── app/
│   │   ├── config.py                # Environment & LLM provider settings
│   │   ├── main.py                  # FastAPI REST endpoints (/predict, /adaptive-select, /tutor/ask, /study-plan, /semantic-search)
│   │   ├── ml_predictor.py          # Logistic Regression + Random Forest training, evaluation & adaptive ranking
│   │   ├── rag_engine.py            # Sentence-Transformers embeddings, GATE study notes & swappable LLM/RAG synthesizer
│   │   └── study_planner.py         # Spaced-repetition daily/weekly schedule generator
│   ├── artifacts/                   # Trained .joblib pipelines, model_metrics.json, rag_vectors.npz, rag_meta.json
│   ├── tests/
│   │   └── test_ml_service.py       # Pytest + FastAPI TestClient verification suite
│   ├── train_models.py              # Standalone training + RAG semantic index builder script
│   ├── requirements.txt
│   └── .env.example
├── backend/                         # Node.js + Express + Mongoose API (:5000)
│   ├── src/
│   │   ├── app.js                   # Express middleware, static assets, routes
│   │   ├── server.js                # Server entry point
│   │   ├── middleware/auth.js       # JWT sign/verify + role support
│   │   ├── models/                  # MongoDB SDD Collections
│   │   │   ├── User.js              # USER (local JWT + Google OAuth)
│   │   │   ├── Question.js          # QUESTION (PYQs + manual/AI validated bank)
│   │   │   ├── TestAttempt.js       # TEST_ATTEMPT + embedded ATTEMPT_ITEM & detailedResults
│   │   │   ├── MLPrediction.js      # ML_PREDICTION
│   │   │   ├── Recommendation.js    # RECOMMENDATION
│   │   │   ├── StudyPlan.js         # STUDY_PLAN
│   │   │   └── AiInteraction.js     # AI_INTERACTION
│   │   ├── routes/                  # authRoutes, questionRoutes, testRoutes, analyticsRoutes, aiRoutes
│   │   ├── services/                # gradingService, timerService, testGeneratorService, mlClientService
│   │   └── seed/                    # seedDatabase.js & curatedCsLinearAlgebra.js
│   ├── tests/gateprep.test.js       # Vitest + Supertest integration test suite
│   └── .env.example
└── frontend/                        # React 19 + Vite + Tailwind CSS + Recharts + KaTeX (:5173)
    └── src/
        ├── components/              # AppShell, RichContent, GoogleSignInButton, ScientificCalculatorModal
        ├── context/                 # AuthContext, ThemeContext
        └── pages/                   # DashboardPage, AdaptiveTestPage, AiTutorPage, StudyPlannerPage,
                                     # ExamCbtPage, ResultReviewPage, AnalyticsPage, PracticePage,
                                     # MockTestsPage, PyqPapersPage, CustomTestPage, QuestionBankPage,
                                     # HistoryPage, BookmarksPage, LoginPage, RegisterPage
```

---

## MongoDB Database Design (SDD Collections)

1. **`USER`** (`users`): Authentication profile (`name`, `email`, `passwordHash`, `googleId`, `authProvider`, `role: student|admin`, `targetStream`, `bookmarks[]`).
2. **`QUESTION`** (`questions`): Verified GATE question bank (`uid`, `subject`, `topic`, `subtopic`, `year`, `difficulty`, `qtype`, `marks`, `stemHtml`, `options`, `answerKey`, `explanationHtml`, `isValidated`).
3. **`TEST_ATTEMPT`** (`testattempts`): 1:N user test sessions including embedded **`ATTEMPT_ITEM`** responses (`status`, `selectedOption`, `selectedOptions`, `natAnswer`, `timeSpentSeconds`), server-enforced `deadlineAt`, `proctoring`, `summary`, and `detailedResults`.
4. **`ML_PREDICTION`** (`mlpredictions`): 1:N prediction logs storing student feature vectors, `predictedSuccessProb`, `rfProbability`, `lrProbability`, and `readinessBand`.
5. **`RECOMMENDATION`** (`recommendations`): 1:N semantic/weak-area question recommendations with `similarityScore`, `embeddingBackend`, and rationale.
6. **`STUDY_PLAN`** (`studyplans`): 1:N personalized spaced-repetition schedules (`durationDays`, `weakTopics`, `tasks[]` with completion timestamps).
7. **`AI_INTERACTION`** (`aiinteractions`): 1:N AI Tutor doubt queries, RAG-retrieved source PYQs/notes, LLM provider metadata, and step-by-step responses.

---

## ML Model Evaluation Metrics (`train_models.py`)

Evaluated on a stratified 20% holdout split (`4,000` train / `1,000` test samples across 8 student-question features: `prev_accuracy`, `topic_accuracy`, `avg_response_time`, `difficulty_code`, `num_attempts`, `recent_accuracy_trend`, `qtype_code`, `marks`):

| Model | Accuracy | Precision | Recall | F1 Score | ROC-AUC | Brier Score |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: |
| **Logistic Regression (Baseline)** | `0.7320` | `0.7562` | `0.8756` | `0.8115` | `0.7607` | `0.1828` |
| **Random Forest Classifier** | `0.7160` | `0.7438` | `0.8680` | `0.8011` | `0.7496` | `0.1867` |

Semantic Search / RAG Index: **`sentence-transformers:all-MiniLM-L6-v2`** encoding **2,003 documents** (`1,992` GATE CSE questions + `11` subject reference guides), with automatic TF-IDF fallback if offline.

---

## Environment Variables

### Backend (`backend/.env`)
```env
PORT=5000
JWT_SECRET=your_strong_secret_at_least_32_chars
JWT_EXPIRES_IN=7d
MONGODB_URI=mongodb+srv://...   # Optional in dev (auto-uses persistent mongodb-memory-server if empty)
CLIENT_ORIGIN=http://localhost:5173
GOOGLE_CLIENT_ID=               # Optional Google OAuth Web Client ID
ML_SERVICE_URL=http://127.0.0.1:8000
ML_SERVICE_API_KEY=             # Shared secret matching ml_service/.env
```

### AI/ML Service (`ml_service/.env`)
```env
ML_PORT=8000
MONGODB_URI=                    # Optional; uses ../data/questions_web.json if empty
EMBEDDING_MODEL=all-MiniLM-L6-v2
LLM_PROVIDER=auto               # auto | groq | openai | ollama | local_rag
GROQ_API_KEY=                   # Free-tier Groq Llama 3.3 70B support
OPENAI_API_KEY=                 # Optional OpenAI GPT-4o-mini support
OLLAMA_BASE_URL=http://localhost:11434/v1
ML_SERVICE_API_KEY=             # Shared secret required in X-ML-API-Key header
```

---

## Database Indexes, Retention Policies & Migrations

### Key Compound Indexes
- **`questions`**: unique `uid`; `{ subject, topic, subtopic }`; `{ isValidated, streams, csSyllabusEligible, subject, topic, subtopic }`; `{ isValidated, streams, csSyllabusEligible, year: -1 }`; `{ sourceType, isValidated, streams, paperId, year: -1 }`; text search index.
- **`testattempts`**: `{ userId, createdAt: -1 }`; `{ userId, status, submittedAt: -1 }`; `{ status, mode, deadlineAt }`; partial unique `{ userId, mode }` for `status: "IN_PROGRESS"`.
- **`mistakeentries`**: unique `{ userId, questionId, stream }`; `{ userId, stream, resolved, nextRevisionAt }`; `{ userId, stream, subject, errorCategory }`; `{ userId, stream, wrongCount: -1, attemptDate: -1 }`.
- **`mlpredictions`**: `{ userId, createdAt: -1 }`; `{ userId, subject, topic, createdAt: -1 }`.
- **`recommendations`**: `{ userId, createdAt: -1 }`; `{ userId, source, createdAt: -1 }`.
- **`aiinteractions`**: `{ userId, createdAt: -1 }`; `{ userId, reportedIncorrect, createdAt: -1 }`.
- **`studyplans`**: `{ userId, status, createdAt: -1 }`; `{ userId, stream, status, createdAt: -1 }`.
- **`syllabusprogresses`**: unique `{ userId, stream }`.

### TTL Retention Policies & Array Caps
- **`MLPrediction`**: auto-expires after **90 days** (`createdAt` TTL index).
- **`Recommendation`**: auto-expires after **60 days** (`createdAt` TTL index).
- **`AiInteraction`**: partial TTL expires only **unreported & unrated** chats after **180 days** (`reportedIncorrect: false, helpfulRating: null`). Reported or rated records are kept permanently.
- **`TestAttempt`, `User`, `Question`, `MistakeEntry`, `StudyPlan`, `SyllabusProgress`**: **No TTL** — student attempts, scores, mistakes, and progress are preserved permanently.
- **Array caps**: `TestAttempt.proctoring.events` capped at latest **50** events; `MistakeEntry.attemptHistory` capped at latest **50** events (preserving exact `wrongCount` and `attemptCount` totals).

### Idempotent Seeding & Synchronization
- `ensureSeeded()` diffs **all** raw PYQs (`data/questions_web.json`) and curated CS questions by stable `uid` using one projection query.
- Missing PYQs or curated items are inserted idempotently without creating duplicates or deleting existing questions.
- Existing records marked `adminEdited: true` are **skipped** automatically during sync unless invoked explicitly with `npm run seed -- --force-sync`.
- Mongoose automatically creates missing indexes on startup (`autoIndex: true` in dev; on existing large Atlas production clusters, run `Model.syncIndexes()` once during a maintenance window if `autoIndex` is disabled).

### Deployment (Render Free Tier + Optional ML Service)
- `render.yaml` deploys the Node API + built React frontend as one web service with `/api/health` checking live MongoDB readiness (`200` connected / `503` disconnected; zero secrets exposed).
- **ML Service Note:** `render.yaml` does **not** provision the Python FastAPI `ml_service` container automatically. When `ML_SERVICE_URL` is unset or unreachable, the Node backend degrades gracefully using local heuristics, MongoDB hybrid search, and the synchronized Node study planner (`fallback: true`). To enable live FastAPI inference, host `ml_service/` separately (e.g., Render Web Service / Railway) and set matching `ML_SERVICE_URL` and `ML_SERVICE_API_KEY` env vars on the backend.

---

## Running Locally (3 Services)

### 1. Start AI/ML Service (FastAPI + Scikit-Learn + Sentence-Transformers)
```bash
cd ml_service
pip install -r requirements.txt
python train_models.py --no-mongo     # Trains LR + RF models and builds RAG index
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

### 2. Start Backend API (Node.js + Express)
```bash
cd backend
npm install
npm run seed                          # Seeds 1,992 GATE CSE questions + demo account
npm run dev                           # Starts API on http://localhost:5000
```

### 3. Start Frontend (React + Vite)
```bash
cd frontend
npm install
npm run dev                           # Starts Vite UI on http://localhost:5173
```

---

## Automated Tests

```bash
# 1. Python FastAPI + ML + RAG tests
cd ml_service && python -m pytest -v

# 2. Node.js Backend API + Grading + Auth + Graceful ML Fallback tests
cd backend && npm test

# 3. Frontend Production Bundle Check
cd frontend && npm run build
```

---

## Free-Tier Deployment Guide
- **MongoDB Atlas (Free M0):** Create cluster and copy `MONGODB_URI`.
- **Node Backend + Built Frontend (Render Free Web Service):** Uses root `render.yaml` (`cd gate_test_app/frontend && npm install --include=dev && npm run build && cd ../backend && npm install --omit=dev`). Add `MONGODB_URI`, `JWT_SECRET`, `GOOGLE_CLIENT_ID` (optional), and `ML_SERVICE_URL` (pointing to your FastAPI URL).
- **Python FastAPI ML Service (Render / Railway / Hugging Face Spaces):** Deploy `gate_test_app/ml_service` with start command `uvicorn app.main:app --host 0.0.0.0 --port $PORT`. Set `GROQ_API_KEY` (free tier) or leave unset to run the grounded local RAG synthesizer automatically. Even if the ML service sleeps on a free tier, the Node backend degrades gracefully with local heuristic/keyword fallbacks so exams never fail.
