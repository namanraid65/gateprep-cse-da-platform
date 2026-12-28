# GATEPrep CSE 2027 — Beta-Testing Plan & Evaluation Framework

> **Status: BETA-TESTING PLAN (No real student beta cohort has participated yet.)**  
> Zero student feedback, satisfaction ratings, or engagement statistics are fabricated in this document. Live metrics populate automatically inside **Admin Console → Feedback & Beta** (`GET /api/admin/beta-metrics`) once invited students begin using the platform.

Scope: **GATE Computer Science & Engineering (`CS`) only.** Beta access is optional and admin-managed (`User.isBetaTester`) — never mandatory for existing accounts.

---

## 1. Student Persona Evaluation

| Persona | Core Need | Current GATEPrep Coverage | Key Friction / Risk to Test in Beta |
|---|---|---|---|
| **Student A — Beginner** | Syllabus clarity, topic-wise learning, clear wrong-answer explanations | Official CS 2027 Syllabus Tracker (4 statuses + concept/PYQ/test split), instant Practice Mode, AI GATE Tutor | Does a first-time user discover Syllabus Tracker → Practice Mode within 2 minutes without feeling overwhelmed by 16 sidebar links? |
| **Student B — Intermediate** | PYQs, practice tests, weak-topic detection, measurable progress | 1,985 PYQs + curated LA questions, Topic/Subject/Custom tests, Analytics, Mistake Notebook | Are weak-topic thresholds ("Insufficient Data" vs "Weak") intuitive? Do PYQ filters feel snappy on mobile? |
| **Student C — Advanced** | Hard questions, accurate 65-Q / 100-M / 180-min simulation | Full Mock Tests (GA 15M + EM 13M + CS 72M), server-enforced timer, strict proctoring, virtual calculator | Does the timer stay drift-free across reconnects? Are any hard/NAT questions flagged for formatting or answer-key ambiguity? |
| **Student D — Revision-Stage** | Quick revision, mistake tracking, realistic readiness signals | Mistake Notebook (categories + notes + revision tests), Formula & Notes Book, Spaced-Repetition Study Planner, 5-Q Daily Challenge | Is jumping from an error in Result Review → Mistake Notebook → Formula Book effortless? |

---

## 2. Controlled Beta-Testing Workflow

1. **Invite Cohort:** Admin toggles `isBetaTester` via `PATCH /api/admin/students/:id/beta` (logged in `AdminAuditLog`). Recommended Wave 1 size: **10–25 GATE CS aspirants** across all 4 personas.
2. **Non-Interrupting Feedback:** Students submit feedback at `/feedback` (**Beta Feedback** in the sidebar) — intentionally **omitted** inside active `ExamCbtPage` exams so concentration and focus-monitoring strikes are never interrupted.
3. **Question Reporting:** Students flag exact `questionUid` values from Question Bank (`Report` link → `/feedback?uid=<UID>`) or manually on `/feedback`. Original questions remain untouched until an authorized reviewer completes academic verification.
4. **Privacy Guardrails:** Optional `pageRef` strips query strings, hashes, and exam/attempt IDs (`/exam/[redacted]`, `/result/[redacted]`). Students see only their own submissions; `internalNotes` are strictly admin-only.

---

## 3. End-to-End Beta-Test Scenarios

### A. Registration & Onboarding
1. Register a new account at `/register` → verify redirect to `/dashboard` with empty/new-student states (zero fake progress).
2. Log out and log back in at `/login` → confirm session persists.
3. Open **Syllabus Tracker** → mark 1 subtopic `Learning` → confirm dashboard updates completion separately from question coverage.

### B. Preparation
4. Select a CS subject & topic in **Practice Tests** → answer MCQ, MSQ, and NAT questions using **Check Answer** → verify instant explanation & grading without fullscreen/proctoring.
5. Bookmark a question → open **Bookmarked Questions** → confirm persistence.
6. Click **Report** on a question in **Question Bank** → submit a report with exact UID → confirm duplicate click returns `409 Conflict` and original question stays unchanged.

### C. Examination
7. Start a **Full Mock Test** → verify GA first, 1M technical, 2M technical, 65 questions / 100 marks / 180 min.
8. Navigate questions via palette, mark for review, answer NAT with virtual keypad, open Scientific Calculator.
9. Refresh browser mid-exam → confirm server timer continues accurately and saved answers persist.
10. Disconnect briefly and reconnect → confirm offline queue syncs.
11. Let a short Custom Test expire → verify automatic backend submission and idempotent result page.

### D. Learning Support
12. Ask **AI GATE Tutor** `"What is LU decomposition?"` → confirm structured step-by-step response and grounded CS references (or honest fallback message when ML service is offline).
13. Generate a **Study Plan**, log a **Formula Note**, review **Mistake Notebook**, and inspect **Performance Analytics**.

### E. Administration
14. Open `/admin` → **Feedback & Beta** tab → filter/search feedback & question reports, assign reviewer, write `internalNotes` + student-visible `adminResponse`, mark `Resolved`.
15. Verify `AdminAuditLog` captured `BETA_ACCESS_CHANGE`, `FEEDBACK_UPDATE`, and `QUESTION_REPORT_UPDATE`.
16. Confirm a regular student gets `403` on all `/api/admin/*` routes and cannot view another student's feedback.

---

## 4. Prioritization Framework (P0–P3)

| Priority | Definition | Examples | Target SLA |
|---|---|---|---|
| **P0 — Critical** | Data loss, security vulnerabilities, incorrect scoring, exam failure | Timer reset, lost answers, answer-key leak during exam, wrong negative marks | Immediate hotfix |
| **P1 — High** | Broken student workflow, incorrect academic content, unreliable AI Tutor | Wrong PYQ answer key, missing diagram, crashes on mobile, misleading Tutor answer | 24–72 hours |
| **P2 — Medium** | Confusing navigation, missing helpful workflow, slow performance | Filter UX friction, slow chart load, missing empty-state guidance | Next beta cycle |
| **P3 — Low** | Minor visual inconsistencies, cosmetic polish | Spacing tweaks, wording polish, nice-to-have feature ideas | Backlog |

Every triaged item tracks: **Description**, **Severity (`P0–P3`)**, **Reproduction steps**, **Affected page/UID**, **Proposed fix (`adminResponse` / `internalNotes`)**, and **Verification status (`New` → `Under Review` → `Planned` → `In Progress` → `Resolved` / `Rejected`)**.

---

## 5. Product Metrics Definitions (`GET /api/admin/beta-metrics`)

| Metric | Definition (Anti-Vanity) |
|---|---|
| **Weekly Active Students** | Distinct users who updated/submitted a test, queried AI Tutor, updated syllabus progress, or saved a note in the last 7 days. Simple page visits are **excluded**. |
| **Repeat Usage Students** | Distinct users who completed tests across ≥2 different calendar days. |
| **Test Completion Rate** | `(SUBMITTED + AUTO_SUBMITTED) / Total Started Attempts × 100`. |
| **Average Time / Question** | Total `summary.timeTakenSeconds` across completed attempts ÷ attempted (`correct + incorrect`) questions. |
| **Question Report Frequency** | `Total Question Reports / Total Attempted Questions × 100` (reports per 100 attempts). |
| **Avg Feedback Resolution Time** | Mean hours from `Feedback.createdAt` to `Feedback.resolvedAt` for `Resolved` items. |
| **Satisfaction Rating** | Mean of optional `1–5` ratings submitted alongside feedback (`N/A` until ratings exist). |

---

## 6. Post-Beta Report Template (Fill Only With Real Data)

- **Wave / Dates:** _Pending_
- **Invited / Active Beta Students:** _See `/api/admin/beta-metrics`_
- **Most-Used / Least-Used Features:** _Pending real activity_
- **Top Reported Bugs & Question UIDs:** _Pending real reports_
- **Mock-Test Reliability Incidents:** _Pending_
- **Student Satisfaction & Feature Requests:** _Pending_
- **Prioritized Next-Sprint Actions (P0 → P3):** _Pending triage_
