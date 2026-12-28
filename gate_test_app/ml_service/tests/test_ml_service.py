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
