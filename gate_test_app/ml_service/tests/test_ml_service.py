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


def test_ml_service_auth_retrain_protection_and_rate_limit(monkeypatch):
    from app import config as app_config
    from app.main import reset_rate_limits

    reset_rate_limits()

    # 1. /retrain must fail closed when ML_SERVICE_API_KEY is unset
    monkeypatch.setattr(app_config, "ML_SERVICE_API_KEY", "")
    r_disabled = client.post("/retrain")
    assert r_disabled.status_code == 403

    # 2. When ML_SERVICE_API_KEY is configured, unauthorized calls to protected endpoints & /retrain fail (401)
    monkeypatch.setattr(app_config, "ML_SERVICE_API_KEY", "super-secret-ml-service-key-2027")
    assert client.get("/health").status_code == 200  # health stays public
    assert client.get("/model-metrics").status_code == 401
    assert client.get("/model-metrics", headers={"X-ML-API-Key": "wrong-key"}).status_code == 401
    assert client.post("/retrain").status_code == 401
    assert client.post("/retrain", headers={"X-ML-API-Key": "wrong"}).status_code == 401
    assert client.post("/predict", json={"prev_accuracy": 0.5, "topic_accuracy": 0.5}).status_code == 401

    # 3. Authorized call with matching X-ML-API-Key succeeds
    ok_res = client.get("/model-metrics", headers={"X-ML-API-Key": "super-secret-ml-service-key-2027"})
    assert ok_res.status_code == 200

    # 4. In production mode without ML_SERVICE_API_KEY, protected endpoints fail closed (503)
    monkeypatch.setattr(app_config, "ML_SERVICE_API_KEY", "")
    monkeypatch.setattr(app_config, "APP_ENV", "production")
    assert client.get("/model-metrics").status_code == 503
    assert client.post("/predict", json={"prev_accuracy": 0.5, "topic_accuracy": 0.5}).status_code == 503

    # 5. Rate limiter returns HTTP 429 when limit exceeded
    monkeypatch.setattr(app_config, "APP_ENV", "development")
    monkeypatch.setattr(app_config, "ML_SERVICE_API_KEY", "k")
    monkeypatch.setattr(app_config, "ML_RATE_LIMIT_PER_MIN", 3)
    reset_rate_limits()
    assert client.get("/model-metrics", headers={"X-ML-API-Key": "k"}).status_code == 200
    assert client.get("/model-metrics", headers={"X-ML-API-Key": "k"}).status_code == 200
    assert client.get("/model-metrics", headers={"X-ML-API-Key": "k"}).status_code == 200
    r429 = client.get("/model-metrics", headers={"X-ML-API-Key": "k"})
    assert r429.status_code == 429
    assert "Retry-After" in r429.headers
    reset_rate_limits()


def test_synthetic_metadata_baselines_and_leakage_free_split():
    from app.ml_predictor import (
        FEATURE_COLUMNS,
        build_synthetic_gate_interactions,
        split_dataset_leakage_free,
    )

    h = client.get("/health").json()
    assert h["artifact_status"]["compatible"] is True
    assert h["artifact_status"]["synthetic_only"] is True
    assert h["artifact_status"]["experimental"] is True
    assert h["rag_corpus_version"] == "cs2027-v2"

    m = client.get("/model-metrics").json()
    assert m["experimental"] is True
    assert m["synthetic_only"] is True
    assert m["prediction_label"] == "experimental_estimate"
    assert m["features"] == FEATURE_COLUMNS
    assert "synthetic" in m["disclaimer"].lower()
    assert "majority_class" in m["baselines"]
    assert "prior_accuracy_average" in m["baselines"]
    assert m["dataset"]["train_samples"] > 0
    assert m["dataset"]["validation_samples"] > 0
    assert m["dataset"]["test_samples"] > 0

    df = build_synthetic_gate_interactions(n_samples=600, seed=7)
    tr, va, te, strategy = split_dataset_leakage_free(df, seed=7)
    assert strategy == "group_by_student_split"
    assert set(tr["student_hash"]).isdisjoint(set(va["student_hash"]))
    assert set(tr["student_hash"]).isdisjoint(set(te["student_hash"]))
    assert set(va["student_hash"]).isdisjoint(set(te["student_hash"]))

    # Chronological time-based split check
    df["attempted_at"] = [f"2026-01-{(i % 28) + 1:02d}T10:00:00Z" for i in range(len(df))]
    tr_t, va_t, te_t, strat_t = split_dataset_leakage_free(df, seed=7, prefer_time_split=True)
    assert strat_t == "chronological_time_split"
    assert tr_t["attempted_at"].max() <= va_t["attempted_at"].min()
    assert va_t["attempted_at"].max() <= te_t["attempted_at"].min()


def test_adaptive_retry_incorrect_skip_correct_and_oos_guard():
    res = client.post(
        "/adaptive-select",
        json={
            "student_profile": {
                "prev_accuracy": 0.60,
                "topic_stats": {
                    "Operating System::Deadlock": {"accuracy": 40.0, "attempts": 5, "avg_time": 90.0},
                },
            },
            "candidates": [
                {"uid": "2014_CS3|15", "subject": "Engineering Mathematics", "topic": "Linear Algebra", "subtopic": "Matrices", "difficulty": "Medium", "qtype": "MCQ", "marks": 1},
                {"uid": "CURATED|LA|SUB|01", "subject": "Engineering Mathematics", "topic": "Linear Algebra", "subtopic": "Subspaces", "difficulty": "Medium", "qtype": "MCQ", "marks": 1},
                {"uid": "ALREADY_OK", "subject": "Operating System", "topic": "Operating System", "subtopic": "Deadlock", "difficulty": "Easy", "qtype": "MCQ", "marks": 1},
                {"uid": "RETRY_BAD", "subject": "Operating System", "topic": "Operating System", "subtopic": "Deadlock", "difficulty": "Medium", "qtype": "MCQ", "marks": 2},
                {"uid": "FRESH_Q", "subject": "Algorithms", "topic": "Algorithms", "subtopic": "Searching, sorting, hashing", "difficulty": "Medium", "qtype": "MCQ", "marks": 1},
            ],
            "count": 2,
            "incorrect_uids": ["RETRY_BAD"],
            "correct_uids": ["ALREADY_OK"],
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["experimental"] is True
    uids = [x["uid"] for x in body["selected"]]
    assert "2014_CS3|15" not in uids
    assert "CURATED|LA|SUB|01" not in uids
    assert "ALREADY_OK" not in uids
    assert uids[0] == "RETRY_BAD"
    assert "Revision:" in body["selected"][0]["reason"]


def test_rag_oos_exclusion_dedup_and_low_confidence_guard():
    from app.rag_engine import GateRagEngine

    engine = GateRagEngine()
    corpus_uids = {r.get("uid") for r in engine.records}
    assert "2014_CS3|15" not in corpus_uids
    assert "2007_CS|27" not in corpus_uids

    # Near-duplicate detection check
    orig_records = engine.records
    dup_a = {
        "uid": "DUP_TEST_A",
        "kind": "question",
        "subject": "Databases",
        "topic": "Databases",
        "subtopic": "Normalization",
        "year": 2024,
        "streams": ["CS"],
        "stem_text": "Consider a relational schema R with attributes A B C D and functional dependencies determine whether R is in BCNF or 3NF",
        "explanation_text": "Check candidate keys and BCNF decomposition.",
    }
    dup_b = {**dup_a, "uid": "DUP_TEST_B"}
    try:
        from app.rag_engine import _is_near_duplicate, _normalized_stem_fingerprint
        fp_a = _normalized_stem_fingerprint(dup_a["stem_text"])
        fp_b = _normalized_stem_fingerprint(dup_b["stem_text"])
        assert _is_near_duplicate(fp_b, [fp_a]) is True
    finally:
        engine.records = orig_records

    # Low-confidence gibberish query returns clarification prompt
    low_res = client.post("/tutor/ask", json={"question": "xzqvk mnpwrty flibberish", "mode": "explain"})
    assert low_res.status_code == 200
    low_body = low_res.json()
    assert low_body["low_confidence"] is True
    assert low_body["explanation_origin"] == "low_confidence_guard"
    assert low_body["retrieved_context"] == []

    # exclude_uids respected
    s1 = client.post("/semantic-search", json={"query": "Dijkstra shortest path", "top_k": 3}).json()["results"]
    assert len(s1) > 0
    first_uid = s1[0]["uid"]
    assert "source_classification" in s1[0]
    s2 = client.post("/semantic-search", json={"query": "Dijkstra shortest path", "top_k": 3, "exclude_uids": [first_uid]}).json()["results"]
    assert all(r["uid"] != first_uid for r in s2)


def test_study_planner_excludes_completed_and_oos_topics():
    res = client.post(
        "/study-plan",
        json={
            "topic_performance": [
                {"subject": "Engineering Mathematics", "topic": "Subspaces", "accuracy": 20.0, "incorrect": 5},
                {"subject": "Databases", "topic": "ER-model", "accuracy": 55.0, "incorrect": 2},
            ],
            "days": 14,
            "daily_minutes": 90,
            "syllabus_status": {
                "er-model": "Completed",
                "databases::er-model": "Completed",
            },
            "mistake_counts": {},
        },
    )
    assert res.status_code == 200
    plan = res.json()
    topics = {w["topic"].lower() for w in plan["weak_topics"]}
    assert "subspaces" not in topics
    assert "er-model" not in topics
    assert all(t["topic"].lower() != "subspaces" for t in plan["tasks"])
    assert all(t["topic"].lower() != "er-model" for t in plan["tasks"])
