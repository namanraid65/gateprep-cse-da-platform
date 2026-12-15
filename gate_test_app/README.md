# GATEPrep — GATE CS & DA Online Examination Platform

Full-stack GATE Computer Based Test (CBT) simulation platform built with **React + Tailwind CSS + Recharts + KaTeX**, **Node.js + Express**, **MongoDB (Mongoose)**, and **JWT Authentication**.

## Pre-Seeded Question Bank
- **1,985 Official GATE CSE PYQs (2007–2026)** across all 30 exam sessions with diagrams, code blocks, tables, math formulas, official keys, and explanations.
- **21+ Curated & Verified GATE CS / DA Practice Questions** covering Linear Algebra (`Subspaces`, `Span`, `Basis and Dimension`, `LU Decomposition`), Artificial Intelligence (`A*`, `Alpha-Beta Pruning`, `Bayesian Networks`), Machine Learning (`Ridge Regression`, `SVM`, `PCA`, `Decision Trees`, `MLP`), and Data Warehousing (`Star/Snowflake Schema`, `OLAP`).
- Demo Student Account: `demo@gateprep.in` / `GatePrep@2027`

## Directory Layout
```text
gate_test_app/
├── assets/          # Official extracted diagrams & math PNGs served at /assets
├── data/            # Verified PYQ dataset (questions_web.json)
├── backend/         # Express API, Mongoose models, server-side timer & GATE grading
└── frontend/        # React + Vite + Tailwind + Recharts + KaTeX CBT UI
```

## Setup & Running Locally

### 1. Backend
```bash
cd backend
npm install
# Optional: set MONGODB_URI in .env to use external MongoDB;
# When omitted, backend automatically runs a persistent local wiredTiger MongoDB in backend/db_data
npm run seed
npm run dev          # Starts API on http://localhost:5000
```

### 2. Frontend
```bash
cd frontend
npm install
npm run dev          # Starts Vite UI on http://localhost:5173 (proxies /api and /assets to :5000)
```

### 3. Run Automated Backend Verification Tests
```bash
cd backend
npm test             # Runs Vitest + Supertest suite (grading, auth, timer expiry, auto-submit, AI validation)
```

## Production Deployment Notes
- Set a strong `JWT_SECRET`, `MONGODB_URI`, and `CLIENT_ORIGIN` in `backend/.env`.
- Build frontend static bundle via `cd frontend && npm run build` (`dist/`), and serve via Nginx / Vercel / Express static middleware in front of the Express API.
