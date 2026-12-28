import os
os.environ.setdefault("SKIP_HF_MODEL", "1")

from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)


def test_health_and_model_metrics():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] is True
    assert body["models_loaded"] is True
    assert body["rag_documents"] > 0

    m_res = client.get("/model-metrics")
    assert m_res.status_code == 200
    metrics = m_res.json()
    assert "logistic_regression" in metrics["models"]
    assert "random_forest" in metrics["models"]
    assert metrics["models"]["random_forest"]["roc_auc"] > 0.70


def test_predict_and_adaptive_select():
    p_res = client.post(
        "/predict",
        json={
            "prev_accuracy": 0.78,
            "topic_accuracy": 0.82,
            "avg_response_time": 45.0,
            "difficulty": "Easy",
            "num_attempts": 18,
            "recent_accuracy_trend": 0.1,
            "qtype": "MCQ",
            "marks": 1,
        },
    )
    assert p_res.status_code == 200
    pred = p_res.json()
    assert 0.0 <= pred["predicted_success_prob"] <= 1.0
    assert pred["predicted_success_prob"] > 0.5

    candidates = [
        {"uid": "Q1", "subject": "Algorithms", "topic": "Dynamic Programming", "subtopic": "LCS", "difficulty": "Hard", "qtype": "NAT", "marks": 2},
        {"uid": "Q2", "subject": "Databases", "topic": "Normalization", "subtopic": "BCNF", "difficulty": "Medium", "qtype": "MCQ", "marks": 1},
        {"uid": "Q3", "subject": "Engineering Mathematics", "topic": "Linear Algebra", "subtopic": "Rank", "difficulty": "Easy", "qtype": "MCQ", "marks": 1},
    ]
    a_res = client.post(
        "/adaptive-select",
        json={
            "student_profile": {
                "prev_accuracy": 0.62,
                "topic_stats": {
                    "Dynamic Programming": {"accuracy": 35.0, "attempts": 4, "avg_time": 110.0},
                    "Linear Algebra": {"accuracy": 85.0, "attempts": 12, "avg_time": 35.0},
                },
            },
            "candidates": candidates,
            "count": 2,
        },
    )
    assert a_res.status_code == 200
    sel = a_res.json()["selected"]
    assert len(sel) == 2
    assert sel[0]["uid"] == "Q1"


def test_semantic_search_tutor_and_study_plan():
    s_res = client.post("/semantic-search", json={"query": "Dijkstra shortest path negative edges", "top_k": 3})
    assert s_res.status_code == 200
    assert len(s_res.json()["results"]) > 0

    lu_search = client.post("/semantic-search", json={"query": "what is lu decomposition", "top_k": 3})
    assert lu_search.status_code == 200
    lu_hits = lu_search.json()["results"]
    assert len(lu_hits) > 0
    assert any("lu" in (r.get("subtopic") or "").lower() or "lu" in (r.get("stem_text") or "").lower() for r in lu_hits)

    lu_tutor = client.post("/tutor/ask", json={"question": "what is lu decomposition", "mode": "explain"})
    assert lu_tutor.status_code == 200
    lu_body = lu_tutor.json()
    assert "LU Decomposition" in lu_body["answer"]
    assert "Doolittle" in lu_body["answer"]
    assert any(c.get("uid") == "NOTE|EM|LU" for c in lu_body["retrieved_context"])

    t_res = client.post(
        "/tutor/ask",
        json={"question": "Explain conflict serializability and strict 2PL in DBMS", "subject": "Databases"},
    )
    assert t_res.status_code == 200
    tutor = t_res.json()
    assert len(tutor["answer"]) > 50
    assert len(tutor["retrieved_context"]) > 0

    sp_res = client.post(
        "/study-plan",
        json={
            "topic_performance": [
                {"subject": "Theory of Computation", "topic": "Decidability", "accuracy": 40.0, "incorrect": 6},
                {"subject": "Operating System", "topic": "Deadlocks", "accuracy": 55.0, "incorrect": 3},
            ],
            "days": 14,
            "daily_minutes": 90,
        },
    )
    assert sp_res.status_code == 200
    plan = sp_res.json()
    assert plan["duration_days"] == 14
    assert len(plan["tasks"]) >= 14
    # Enforce realistic human-paced daily budgets (never > daily_minutes or > 2-3 tasks/day)
    from collections import defaultdict
    mins_by_day = defaultdict(int)
    cnt_by_day = defaultdict(int)
    for t in plan["tasks"]:
        mins_by_day[t["day"]] += t["estimated_minutes"]
        cnt_by_day[t["day"]] += 1
    assert all(m <= 90 for m in mins_by_day.values())
    assert all(c <= 2 for c in cnt_by_day.values())

    # Long-horizon 11-month (330-day) full syllabus roadmap check
    long_res = client.post("/study-plan", json={"topic_performance": [], "days": 330, "daily_minutes": 120})
    assert long_res.status_code == 200
    lp = long_res.json()
    assert lp["duration_days"] == 330
    assert lp["max_daily_minutes_scheduled"] <= 120
    assert lp["max_topics_per_day"] <= 2
    assert len(lp["roadmap_phases"]) == 3
    assert len(lp["weak_topics"]) >= 18

    # Personalized student plan test: Student A (prefers Math & DBMS, strong in Compiler Design) vs Student B (prefers OS)
    plan_a = client.post(
        "/study-plan",
        json={
            "topic_performance": [],
            "days": 14,
            "daily_minutes": 90,
            "priority_subjects": ["Engineering Mathematics", "Databases"],
            "subject_confidence": {"Compiler Design": "strong", "Databases": "beginner"},
        },
    ).json()
    plan_b = client.post(
        "/study-plan",
        json={
            "topic_performance": [],
            "days": 14,
            "daily_minutes": 90,
            "priority_subjects": ["Operating System"],
        },
    ).json()
    assert plan_a["tasks"][0]["subject"] in ("Engineering Mathematics", "Databases")
    assert all(w["subject"] != "Compiler Design" for w in plan_a["weak_topics"])
    assert plan_b["tasks"][0]["subject"] == "Operating System"
    assert plan_a["tasks"][0]["topic"] != plan_b["tasks"][0]["topic"]

    # Verify weekly rest days when study_days_per_week=6 (Sunday Day 7 & 14 rest-free)
    weekly_rest = client.post(
        "/study-plan",
        json={"topic_performance": [], "days": 14, "daily_minutes": 140, "study_days_per_week": 6},
    ).json()
    scheduled_days = {t["day"] for t in weekly_rest["tasks"]}
    assert 7 not in scheduled_days
    assert 14 not in scheduled_days
    assert 6 in scheduled_days


def test_rag_excludes_legacy_and_adaptive_matches_subtopic():
    from app.rag_engine import GateRagEngine

    engine = GateRagEngine()
    res = engine.search("RSA digital signature cyclomatic complexity", top_k=10, only_questions=True)
    assert all("legacy" not in (r.get("subject") or "").lower() for r in res)

    a_res = client.post(
        "/adaptive-select",
        json={
            "student_profile": {
                "prev_accuracy": 0.78,
                "topic_stats": {
                    "Memory management and virtual memory": {"accuracy": 20.0, "attempts": 6, "avg_time": 120.0},
                    "Searching, sorting, hashing": {"accuracy": 90.0, "attempts": 10, "avg_time": 30.0},
                },
            },
            "candidates": [
                {
                    "uid": "C1",
                    "subject": "Algorithms",
                    "topic": "Algorithms",
                    "subtopic": "Searching, sorting, hashing",
                    "difficulty": "Medium",
                    "qtype": "MCQ",
                    "marks": 1,
                },
                {
                    "uid": "C2",
                    "subject": "Operating System",
                    "topic": "Operating System",
                    "subtopic": "Memory management and virtual memory",
                    "difficulty": "Hard",
                    "qtype": "NAT",
                    "marks": 2,
                },
            ],
            "count": 2,
        },
    )
    assert a_res.status_code == 200
    selected = a_res.json()["selected"]
    assert selected[0]["uid"] == "C2"
    assert "20%" in selected[0]["reason"]


def test_faculty_tutor_modes_misconceptions_and_cs_lock():
    da_block = client.post(
        "/tutor/ask",
        json={"question": "Explain gradient descent", "stream": "DA"},
    )
    assert da_block.status_code == 422

    da_search_block = client.post(
        "/semantic-search",
        json={"query": "Dijkstra algorithm", "stream": "DA"},
    )
    assert da_search_block.status_code == 422

    hint_res = client.post(
        "/tutor/ask",
        json={
            "question": "Are Context-Free Languages closed under intersection and complementation?",
            "subject": "Theory of Computation",
            "mode": "hint_first",
            "stream": "CS",
            "student_context": {"weak_topics": [{"subject": "Theory of Computation", "topic": "Context-Free Grammars", "accuracy": 40.0, "incorrect": 3}]},
        },
    )
    assert hint_res.status_code == 200
    body = hint_res.json()
    assert body["mode"] == "hint_first"
    assert len(body["hints"]) >= 2
    assert len(body["misconceptions"]) >= 1
    assert len(body["recommended_topics"]) >= 1

    # Verify strict 5-step GATEPrep Tutor structure + reason-before-answer + weak-topic revision tip
    exp_res = client.post(
        "/tutor/ask",
        json={
            "question": "Explain conflict serializability and strict 2PL",
            "subject": "Databases",
            "mode": "explain",
            "stream": "CS",
            "student_context": {"weak_topics": [{"subject": "Databases", "topic": "Transactions", "accuracy": 35.0, "incorrect": 4}]},
        },
    )
    assert exp_res.status_code == 200
    ans = exp_res.json()["answer"]
    for heading in (
        "1. Concept & Key Idea",
        "2. Step-by-step Solution",
        "3. Why Other Options Are Wrong",
        "4. Common Trap / Shortcut",
        "5. Final Answer",
        "Revision Tip",
    ):
        assert heading in ans
    assert ans.index("2. Step-by-step Solution") < ans.index("5. Final Answer")

    set_res = client.post(
        "/tutor/ask",
        json={
            "question": "Generate 5 high-quality GATE CSE style questions on Pipelining",
            "subject": "Computer Organization and Architecture",
            "mode": "practice_question",
            "stream": "CS",
        },
    )
    assert set_res.status_code == 200
    set_ans = set_res.json()["answer"]
    assert "Q1." in set_ans and "Q2." in set_ans
    assert "Concept:" in set_ans and "Option Analysis:" in set_ans and "Correct Answer:" in set_ans

    sim_res = client.post(
        "/tutor/ask",
        json={
            "question": "Create 3 similar questions to this GATE PYQ, slightly varying the numbers/data but keeping the same concept: Find TLB EMAT with 90% hit rate",
            "subject": "Operating System",
            "mode": "practice_question",
            "stream": "CS",
        },
    )
    assert sim_res.status_code == 200
    sim_ans = sim_res.json()["answer"]
    assert "Q1." in sim_ans and "Q4." not in sim_ans

    sprint_res = client.post(
        "/tutor/ask",
        json={
            "question": "Based on these weak topics of a student: Deadlocks (35%), BCNF (58%) and accuracy levels, create a 7-day focused study plan with daily micro-drills (number of questions + difficulty mix).",
            "mode": "explain",
            "stream": "CS",
        },
    )
    assert sprint_res.status_code == 200
    sprint_ans = sprint_res.json()["answer"]
    assert "Day 1" in sprint_ans and "Day 7" in sprint_ans
    assert "Micro-Drill" in sprint_ans and "Deadlocks" in sprint_ans

    drill_res = client.post(
        "/tutor/ask",
        json={
            "question": "Generate a 15-question adaptive drill targeting these weak areas: Dynamic Programming, Graph Algorithms, Normalization. Difficulty distribution: 5 Easy, 6 Medium, 4 Hard. Prefer recent year style questions.",
            "mode": "practice_question",
            "stream": "CS",
        },
    )
    assert drill_res.status_code == 200
    drill_ans = drill_res.json()["answer"]
    assert "15-Question Adaptive Drill" in drill_ans
    assert "Q1." in drill_ans and "Q15." in drill_ans

    # Verify Initial -> Day 1 -> Day 3 -> Day 7 -> Day 15 -> Day 30 spaced-repetition stages,
    # syllabus Completed exclusion, mistake prioritization, and recommendation reasons
    sr_res = client.post(
        "/study-plan",
        json={
            "topic_performance": [
                {"subject": "Operating System", "topic": "Memory management and virtual memory", "accuracy": 40.0, "incorrect": 4},
            ],
            "days": 45,
            "daily_minutes": 180,
            "syllabus_status": {
                "quantitative aptitude": "Completed",
                "memory management and virtual memory": "Revision Required",
            },
            "mistake_counts": {"memory management and virtual memory": 3},
        },
    )
    assert sr_res.status_code == 200
    sr = sr_res.json()
    stages = {t.get("revision_stage") for t in sr["tasks"]}
    assert {"INITIAL", "DAY_1", "DAY_3", "DAY_7", "DAY_15", "DAY_30"}.issubset(stages)
    assert all(t.get("reason") for t in sr["tasks"])
    assert sr["max_daily_minutes_scheduled"] <= 180
    assert any(t.get("mistake_count", 0) == 3 for t in sr["tasks"])
    assert all(t["topic"] != "Quantitative Aptitude" for t in sr["weak_topics"])
