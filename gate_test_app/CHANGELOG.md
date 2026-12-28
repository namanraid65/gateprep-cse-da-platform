# Changelog

All notable changes to **GATEPrep (GATE CSE 2027)** are documented here.  
Format follows [Keep a Changelog](https://keepachangelog.com/) and Semantic Versioning.

## [Unreleased]

### Added
- **CI/CD & DevOps:** GitHub Actions CI workflow (`.github/workflows/ci.yml`), production env validator (`src/config/validateEnv.js`), post-deploy smoke checker (`scripts/smoke-check.js`), `frontend/.env.example`, pinned `NODE_VERSION: "22"` and reproducible `npm ci` in `render.yaml`, and `DEPLOYMENT_AND_RELEASES.md`.
- **Backup & Disaster Recovery:** AES-256-GCM encrypted backup/restore CLIs, `BackupMetadata`, non-destructive `integrityService.js`, historical `TestAttempt.items[].questionVersion` snapshot, admin `/api/admin/backups` & `/api/admin/integrity`, and `BACKUP_AND_RECOVERY.md`.
- **Beta Testing & Feedback:** Optional admin-managed `User.isBetaTester`, `/api/feedback` + UID-linked question reporting (duplicate open-report `409` guard, sanitized `pageRef`), `/feedback` UI, Admin **Feedback & Beta** triage tab with real aggregated metrics, and `BETA_TESTING_PLAN.md`.
- **Admin Console & Academic Audit:** RBAC-locked `/api/admin/*`, `AdminAuditLog`, question review/versioning, student disable/reactivate, non-overwriting bulk JSON import, and academic verification audit workflow.
- **Learning Experience:** Personal Formula & Notes Book (`/formula-book`), Daily 5-Q CS Challenge, and transparent topic mastery scoring.

### Changed
- **Frontend Performance & SEO:** Route-level code splitting (`React.lazy` + `manualChunks`), `build.assetsDir: "static"` (prevents `/assets/*` proxy collision), lazy KaTeX CSS, isolated `<ExamTimer />`, `AppShell` sidebar caching, lazy image loading, WCAG 2.2 AA accessibility upgrades, `ErrorBoundary`, `robots.txt`, and `sitemap.xml`.
- **Initial `/login` JS bundle:** Reduced from `1,386.44 kB` (`376.00 kB` gzip) to `320.84 kB` (`97.71 kB` gzip).

### Required Environment Changes
- Production now requires `MONGODB_URI` (`mongodb://` or `mongodb+srv://`) in addition to strong `JWT_SECRET` (≥32 chars).
- Add `BACKUP_ENCRYPTION_KEY` (≥16 chars) in production backup runner environments.
- Set `CLIENT_ORIGIN` to explicit origin(s) — wildcard `*` is rejected in production.

### Breaking Changes
- None for existing student accounts, historical exam attempts, or question UIDs (all schema additions are backward-compatible with safe defaults).

## [1.0.0] — Baseline (commit `67af633`)
- Pure GATE CSE (CS-only) platform with Practice Mode, strict Full Mock & PYQ CBT exams, active-test answer redaction, DOMPurify sanitization, JWT production guard, rate limiting, Dashboard Today card, and synthetic ML estimate disclaimers.
