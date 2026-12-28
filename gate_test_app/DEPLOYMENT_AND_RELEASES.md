# GATEPrep CSE 2027 — Deployment, CI/CD & Release Runbook

Scope: **GATE Computer Science & Engineering (`CS`) only.**

---

## 1. Architecture Overview

| Service | Tech Stack | Deployed via `render.yaml`? | Notes |
|---|---|---|---|
| **Frontend + Backend Web Service** (`gateprep-platform`) | React + Vite (`dist/static/*`) served by Node.js 22 + Express | **Yes** (`plan: free`) | Single-service deployment; Express serves SPA, `/api/*`, and question diagrams at `/assets/*`. |
| **Database** | MongoDB Atlas (M0 free tier or M10+ recommended later) | External (`MONGODB_URI`) | M0 lacks automated PITR; use [BACKUP_AND_RECOVERY.md](./backend/BACKUP_AND_RECOVERY.md). |
| **Python ML/RAG Service** (`ml_service`) | FastAPI + scikit-learn + joblib + optional LLM | **No** (optional external host) | Node backend gracefully falls back to MongoDB hybrid retrieval when `ML_SERVICE_URL` is unset or offline. |

### Exact Build & Start Commands (from repo root)
- **Build:** `cd gate_test_app/frontend && npm ci --include=dev && npm run build && cd ../backend && npm ci --omit=dev`
- **Start:** `cd gate_test_app/backend && npm start`
- **Health Check:** `GET /api/health` (returns HTTP `200` with `dbConnected: true`, or `503` if MongoDB is disconnected).

---

## 2. Environment Variables (Placeholders Only)

| Variable | Service | Required in Prod? | Purpose |
|---|---|---|---|
| `NODE_ENV` | Backend | Yes (`production`) | Disables dev fallbacks, enables strict CORS/JWT/env validation. |
| `NODE_VERSION` | Render | Yes (`22`) | Pins LTS runtime for Mongoose 9 & Vite 6. |
| `JWT_SECRET` | Backend | **Yes** (≥32 chars, strong) | Signs JWT tokens (`generateValue: true` in `render.yaml`). |
| `JWT_EXPIRES_IN` | Backend | No (`7d`) | JWT expiry window. |
| `MONGODB_URI` | Backend | **Yes** (`mongodb://` / `mongodb+srv://`) | External MongoDB connection string. Never commit or log. |
| `CLIENT_ORIGIN` | Backend | Recommended (no `*`) | Comma-separated trusted origins for CORS. |
| `GOOGLE_CLIENT_ID` | Backend | Optional | Enables Google Sign-In verification. |
| `ML_SERVICE_URL` | Backend | Optional | External FastAPI base URL (`http://` or `https://`). |
| `ML_SERVICE_API_KEY` | Backend + ML | Required if ML set | Shared secret sent in `X-ML-API-Key`. |
| `BACKUP_ENCRYPTION_KEY` | Backend / Backup Runner | Required for prod backups | AES-256-GCM key (≥16 chars; recommended 32 random bytes hex). |
| `BACKUP_KEEP_COUNT` | Backend / Backup Runner | No (`14`) | Local retention count before oldest backups are pruned. |
| `VITE_API_URL` | Frontend | Optional | Empty for single-service Render; backend origin only if hosted separately. |
| `VITE_GOOGLE_CLIENT_ID` | Frontend | Optional | Must match backend `GOOGLE_CLIENT_ID`. |

See [.env.example](./backend/.env.example), [frontend/.env.example](./frontend/.env.example), and [ml_service/.env.example](./ml_service/.env.example).

---

## 3. Automated GitHub Actions CI (`.github/workflows/ci.yml`)

Runs automatically on `push` to `main`/`master` and on `pull_request` (read-only permissions; **never auto-deploys untrusted PRs**; zero paid features required):

1. **`frontend`:** `npm ci --include=dev` → `npm run build` → confirms `dist/index.html`, `dist/robots.txt`, `dist/sitemap.xml`, `dist/static/`.
2. **`backend`:** `npm ci --include=dev` → `node --check` on all 4 operational scripts → full Vitest suite (`npm test`).
3. **`ml-service`:** Python 3.11 → `pip install -r requirements.txt` → FastAPI import check → `pytest -v`.
4. **`security-hygiene`:** Blocks committed `.env` files and hardcoded `mongodb+srv://` credentials; confirms `render.yaml` and all `.env.example` templates exist.

---

## 4. Database Migration Safety Rules

1. **Idempotent Seeding:** `seedDatabase.js` uses stable `uid` keys and preserves `adminEdited` documents.
2. **Never Auto-Destruct:** Never run destructive schema drops or bulk overwrites during app startup.
3. **Backup First:** Before any risky migration, run `npm run backup` and verify recovery with `npm run verify-recovery`.
4. **Prevent Concurrent Migrations:** Scale to 1 runner / execute manual migration scripts from a single operator shell — never fire migrations automatically from multiple concurrent web instances.
5. **Backward Compatibility:** Prefer additive schema changes (new optional fields with defaults like `questionVersion: 1`, `isBetaTester: false`) so rolling back application code stays compatible with existing MongoDB documents.
6. **Production Approval:** Never run production migrations without explicit administrator approval.

---

## 5. Release Management & Checklist

Use **Semantic Versioning** (`MAJOR.MINOR.PATCH`) recorded in [CHANGELOG.md](./CHANGELOG.md).

### Pre-Release Checklist
- [ ] All 4 GitHub Actions CI jobs green on the target commit.
- [ ] `CHANGELOG.md` updated with changes, breaking changes, and any new env vars.
- [ ] New/changed env vars configured in Render **before** deploying code that requires them.
- [ ] Encrypted backup completed if any schema/migration change is included.
- [ ] Known-good previous Render deploy ID / Git tag noted for rollback.

### Post-Deployment Verification
1. Run the non-destructive smoke checker:
   ```bash
   cd gate_test_app/backend
   BASE_URL=https://gateprep-platform.onrender.com npm run smoke-check
   ```
   *(Optionally pass `SMOKE_TEST_TOKEN=<test-account-jwt>` for a read-only authenticated `/api/questions?limit=1` probe — never run destructive tests against real student data.)*
2. Manually spot-check with a **dedicated test account**: Login → Question Bank → start short Practice Test → save answer → submit → verify Result Review → check AI Tutor responds (or shows clean fallback if ML offline).

---

## 6. Rollback & Failure Recovery Matrix

| Failure Scenario | Automated or Manual? | Safe Procedure |
|---|---|---|
| **Failed frontend build / bad UI** | Manual (Render Dashboard) | Roll back Render web service to the previous known-good deploy. |
| **Failed backend startup / crash** | Automated (Render health check keeps old deploy up if new deploy fails `/api/health`) / Manual rollback | Inspect redacted startup error (`env_validated`), fix env var or revert commit/deploy. |
| **Broken env var** | Manual (Render Env UI) | Restore prior env value and redeploy. Never log secret values while debugging. |
| **DB migration failure** | **Admin approval required** | Do **not** auto-rollback data blindly. Pause writes, inspect `GET /api/admin/integrity`, and restore from verified pre-migration encrypted backup only into a test DB first. |
| **ML service unavailable** | Automated fallback | Backend continues serving exams/analytics and falls back to MongoDB hybrid retrieval for AI Tutor automatically. |
| **Incompatible app/DB version** | Manual | Deploy previous app release; additive defaults prevent crashes on older docs. |

---

## 7. Automated vs Manual Setup

- **Automated in Repo:** GitHub Actions CI, `validateEnv()` startup checks, `npm ci` reproducibility in `render.yaml`, `/api/health` DB check, `smoke-check.js`, encrypted backup/restore scripts, ML fallback.
- **Manual Setup Required by Owner:**
  1. Push changes to GitHub to trigger `.github/workflows/ci.yml`.
  2. In **GitHub → Settings → Branches**, add branch protection on `main` requiring all 4 CI jobs before merge.
  3. In **Render Dashboard**, verify `MONGODB_URI`, `CLIENT_ORIGIN`, `BACKUP_ENCRYPTION_KEY`, and optional `GOOGLE_CLIENT_ID` / `ML_SERVICE_URL` / `ML_SERVICE_API_KEY`.
  4. Tag releases (`git tag v1.1.0 && git push --tags`) when promoting a verified release.
  5. Configure off-dyno scheduled backups per [BACKUP_AND_RECOVERY.md](./backend/BACKUP_AND_RECOVERY.md).
