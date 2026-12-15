# GATE CSE & DA — Complete PYQ Bank & GATEPrep CBT Exam Platform

This repository contains two integrated deliverables for **GATE CSE & DA (2007–2026)** preparation:

1. **`subjects/` & Master Question Bank (`GATE_CSE_PYQ_Bank.pdf`, `GATE_CSE_PYQ_Bank.docx`)**
   - All **1,985 verified GATE CSE PYQs** from **30 papers (2007–2026)** mapped to the **GATE 2027 Syllabus**.
   - **12 individual two-column Subject PDFs** in `subjects/` where every subtopic starts on a fresh page, ending with Subject Summaries, Quick-Reference Answer Keys, and Detailed Explanations.

2. **`gate_test_app/` — GATEPrep Online CBT Examination Platform**
   - Full-stack **React + Tailwind CSS + Recharts + KaTeX** frontend paired with a **Node.js + Express + MongoDB (Mongoose) + JWT** backend.
   - Simulates the real GATE Computer Based Test interface with server-controlled countdown timers, automatic submission on deadline expiration, official GATE marking (`+1/-0.33`, `+2/-0.67`, strict exact-set `MSQ`, and `NAT` ranges), detailed step-by-step review, and analytics.
   - Pre-seeded with all **1,985 PYQs** plus **verified GATE CS & DA curated questions** (`2,006` total questions).
   - See [gate_test_app/README.md](gate_test_app/README.md) for local setup and testing instructions.
