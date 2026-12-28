from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from .rag_engine import GateRagEngine

# Canonical 5-Year (2022–2026) High-ROI GATE CSE Subtopics ordered by avg marks x appearance probability
DEFAULT_PRIORITY_TOPICS = [
    {
        "subject": "General Aptitude",
        "topic": "Quantitative Aptitude",
        "avg_marks": 5.38,
        "appearance_pct": 100.0,
        "accuracy": 55.0,
    },
    {
        "subject": "Compiler Design",
        "topic": "Lexical analysis, parsing, syntax-directed translation",
        "avg_marks": 4.12,
        "appearance_pct": 100.0,
        "accuracy": 50.0,
    },
    {
        "subject": "Algorithms",
        "topic": "Graph traversals, minimum spanning trees, shortest paths",
        "avg_marks": 4.00,
        "appearance_pct": 100.0,
        "accuracy": 52.0,
    },
    {
        "subject": "Programming and Data Structures",
        "topic": "Trees, binary search trees, binary heaps",
        "avg_marks": 3.38,
        "appearance_pct": 100.0,
        "accuracy": 55.0,
    },
    {
        "subject": "Operating System",
        "topic": "Memory management and virtual memory",
        "avg_marks": 3.25,
        "appearance_pct": 100.0,
        "accuracy": 52.0,
    },
    {
        "subject": "Programming and Data Structures",
        "topic": "Programming in C",
        "avg_marks": 3.12,
        "appearance_pct": 100.0,
        "accuracy": 58.0,
    },
    {
        "subject": "Computer Organization and Architecture",
        "topic": "Memory interfacing and hierarchy: performance, cache memory mapping",
        "avg_marks": 3.50,
        "appearance_pct": 87.5,
        "accuracy": 50.0,
    },
    {
        "subject": "Computer Networks",
        "topic": "IPv4 - Fragmentation, CIDR Notation, Network Address Translation",
        "avg_marks": 2.88,
        "appearance_pct": 100.0,
        "accuracy": 54.0,
    },
    {
        "subject": "Theory of Computation",
        "topic": "Context-free grammars and push-down automata",
        "avg_marks": 2.75,
        "appearance_pct": 100.0,
        "accuracy": 52.0,
    },
    {
        "subject": "Digital Logic",
        "topic": "Design of combinational and sequential circuits",
        "avg_marks": 2.75,
        "appearance_pct": 100.0,
        "accuracy": 55.0,
    },
    {
        "subject": "General Aptitude",
        "topic": "Spatial Aptitude",
        "avg_marks": 2.75,
        "appearance_pct": 100.0,
        "accuracy": 58.0,
    },
    {
        "subject": "Databases",
        "topic": "Relational model: relational algebra, tuple calculus, SQL",
        "avg_marks": 2.50,
        "appearance_pct": 100.0,
        "accuracy": 56.0,
    },
    {
        "subject": "Theory of Computation",
        "topic": "Regular expressions and finite automata",
        "avg_marks": 2.38,
        "appearance_pct": 100.0,
        "accuracy": 58.0,
    },
    {
        "subject": "Engineering Mathematics",
        "topic": "Conditional probability and Bayes theorem",
        "avg_marks": 2.38,
        "appearance_pct": 87.5,
        "accuracy": 52.0,
    },
    {
        "subject": "Digital Logic",
        "topic": "Number representation and arithmetic (fixed and floating point)",
        "avg_marks": 2.25,
        "appearance_pct": 100.0,
        "accuracy": 60.0,
    },
    {
        "subject": "Programming and Data Structures",
        "topic": "Arrays, stacks, queues, linked lists",
        "avg_marks": 2.50,
        "appearance_pct": 87.5,
        "accuracy": 58.0,
    },
]

SPACED_REPETITION_STAGES = [
    (0, "CONCEPT_REVIEW", "High-Yield Concept Mastery & Formula Sheet + Guided PYQs", "Easy"),
    (2, "TIMED_DRILL", "Spaced Recall #1 (Day +2): 2-Mark Scoring Timed Drill", "Medium"),
    (6, "SPACED_REVISION", "Spaced Recall #2 (Day +6): Full-Exam Hard PYQ Synthesis", "Hard"),
]


def _normalize_key(text: str) -> str:
    return " ".join((text or "").lower().split())


def _compute_roi_fields(entry: dict[str, Any], weight_lookup: dict[str, dict[str, Any]]) -> dict[str, Any]:
    t_name = entry["topic"]
    w = weight_lookup.get(_normalize_key(t_name))
    if not w:
        # Partial substring match for legacy/short topic names
        nk = _normalize_key(t_name)
        for k, cand in weight_lookup.items():
            if nk in k or k in nk:
                w = cand
                break

    avg_marks = float(entry.get("avg_marks") or (w["avg_marks"] if w else 1.5))
    appearance_pct = float(entry.get("appearance_pct") or (w["appearance_pct"] if w else 60.0))
    acc = max(0.0, min(100.0, float(entry.get("accuracy", 50.0))))
    incorrect = int(entry.get("incorrect", 0))

    # Recoverable Marks ROI = Expected Weight in Paper * (1 - Accuracy) + bonus for repeated errors
    appearance_prob = appearance_pct / 100.0
    potential_gain = round(avg_marks * appearance_prob * max(0.25, 1.0 - acc / 100.0), 2)
    roi_score = round(potential_gain + 0.35 * min(incorrect, 4), 3)

    return {
        **entry,
        "avg_marks": round(avg_marks, 2),
        "appearance_pct": round(appearance_pct, 1),
        "potential_gain": potential_gain,
        "roi_score": roi_score,
    }


def generate_spaced_repetition_plan(
    topic_performance: list[dict[str, Any]],
    rag_engine: GateRagEngine | None = None,
    days: int = 14,
    daily_minutes: int = 90,
    high_yield_catalog: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """
    Max-Marks Score-Optimizing Spaced-Repetition Planner:
    1. Identifies weak topics (<75% accuracy or >=2 incorrect) AND untouched 100%-chance high-weightage subtopics.
    2. Ranks all candidates by Expected Recoverable Marks (5Y Avg Marks x Appearance Prob x Weakness Gap).
    3. Schedules spaced-repetition cycles (Day +0 -> Day +2 -> Day +6) so highest-mark subtopics lock in early.
    """
    days = max(7, min(30, int(days)))
    catalog = high_yield_catalog if high_yield_catalog else DEFAULT_PRIORITY_TOPICS

    weight_lookup: dict[str, dict[str, Any]] = {}
    for item in DEFAULT_PRIORITY_TOPICS:
        weight_lookup[_normalize_key(item["topic"])] = item
    for item in catalog:
        t_name = item.get("subtopic") or item.get("topic") or ""
        if t_name:
            weight_lookup[_normalize_key(t_name)] = {
                "subject": item.get("subject", "General"),
                "topic": t_name,
                "avg_marks": float(item.get("avg_marks", 1.5)),
                "appearance_pct": float(item.get("appearance_pct", 60.0)),
            }

    cleaned = [
        {
            "subject": t.get("subject", "General"),
            "topic": t.get("topic", "Core"),
            "accuracy": float(t.get("accuracy", 50.0)),
            "incorrect": int(t.get("incorrect", 0)),
        }
        for t in (topic_performance or [])
        if t.get("topic")
    ]

    strong_topics = {_normalize_key(c["topic"]) for c in cleaned if c["accuracy"] >= 75.0 and c["incorrect"] < 2}
    weak_candidates = [
        _compute_roi_fields(c, weight_lookup)
        for c in cleaned
        if c["accuracy"] < 75.0 or c["incorrect"] >= 2
    ]

    # Target enough high-yield subtopics to saturate the plan horizon & maximize total GATE marks
    target_focus_count = min(10, max(6, round((days * daily_minutes) / 180)))

    existing_keys = {_normalize_key(c["topic"]) for c in weak_candidates}
    if len(weak_candidates) < target_focus_count:
        sorted_catalog = sorted(
            catalog,
            key=lambda d: float(d.get("avg_marks", 1.5)) * (float(d.get("appearance_pct", 60.0)) / 100.0),
            reverse=True,
        )
        for d in sorted_catalog:
            t_name = d.get("subtopic") or d.get("topic") or ""
            nk = _normalize_key(t_name)
            if not nk or nk in existing_keys or nk in strong_topics:
                continue
            weak_candidates.append(
                _compute_roi_fields(
                    {
                        "subject": d.get("subject", "General"),
                        "topic": t_name,
                        "accuracy": float(d.get("accuracy", 52.0)),
                        "incorrect": 0,
                        "avg_marks": d.get("avg_marks"),
                        "appearance_pct": d.get("appearance_pct"),
                    },
                    weight_lookup,
                )
            )
            existing_keys.add(nk)
            if len(weak_candidates) >= target_focus_count:
                break

    # Sort strictly by Expected Recoverable Marks ROI descending (Max Marks First!)
    weak_candidates.sort(key=lambda x: (x["roi_score"], x["avg_marks"], -x["accuracy"]), reverse=True)
    focus_topics = weak_candidates[:target_focus_count]

    start_date = datetime.now(timezone.utc).date()
    day_buckets: dict[int, list[dict[str, Any]]] = {d: [] for d in range(1, days + 1)}
    pyq_cache: dict[str, list[dict[str, Any]]] = {}

    for idx, t in enumerate(focus_topics):
        t_key = f"{t['subject']}::{t['topic']}"
        if t_key not in pyq_cache:
            if rag_engine is not None:
                hits = rag_engine.search(
                    f"{t['subject']} {t['topic']}", top_k=4, subject=t["subject"], only_questions=True
                )
                pyq_cache[t_key] = [
                    {"uid": h["uid"], "year": h.get("year"), "qtype": h.get("qtype"), "marks": h.get("marks")}
                    for h in hits
                ]
            else:
                pyq_cache[t_key] = []

        base_day = (idx % max(1, days - 6)) + 1
        for offset, activity_type, stage_label, target_diff in SPACED_REPETITION_STAGES:
            scheduled_day = min(days, base_day + offset)
            day_buckets[scheduled_day].append(
                {
                    "task_id": f"day{scheduled_day}_{idx}_{activity_type.lower()}",
                    "day": scheduled_day,
                    "scheduled_date": (start_date + timedelta(days=scheduled_day - 1)).isoformat(),
                    "subject": t["subject"],
                    "topic": t["topic"],
                    "current_accuracy": round(t["accuracy"], 1),
                    "avg_marks": t["avg_marks"],
                    "appearance_pct": t["appearance_pct"],
                    "potential_gain": t["potential_gain"],
                    "activity_type": activity_type,
                    "title": f"{t['topic']}: {stage_label}",
                    "target_difficulty": target_diff,
                    "estimated_minutes": max(30, min(60, daily_minutes // 2)),
                    "recommended_questions": pyq_cache[t_key][:3],
                    "completed": False,
                }
            )

    tasks: list[dict[str, Any]] = []
    for day_num in range(1, days + 1):
        items = day_buckets[day_num]
        if not items:
            if day_num % 7 == 0:
                items.append(
                    {
                        "task_id": f"day{day_num}_mock",
                        "day": day_num,
                        "scheduled_date": (start_date + timedelta(days=day_num - 1)).isoformat(),
                        "subject": "All Subjects",
                        "topic": "Full-Syllabus Score Maximization Mock & Error Audit",
                        "current_accuracy": round(sum(c["accuracy"] for c in focus_topics) / len(focus_topics), 1),
                        "avg_marks": round(sum(c["avg_marks"] for c in focus_topics), 1),
                        "appearance_pct": 100.0,
                        "potential_gain": round(sum(c["potential_gain"] for c in focus_topics), 1),
                        "activity_type": "MOCK_CHECKPOINT",
                        "title": f"Day {day_num} Checkpoint: Max-Score Mock & Negative-Mark Audit",
                        "target_difficulty": "Medium",
                        "estimated_minutes": min(90, daily_minutes),
                        "recommended_questions": [],
                        "completed": False,
                    }
                )
            else:
                pick = focus_topics[day_num % len(focus_topics)]
                items.append(
                    {
                        "task_id": f"day{day_num}_mixed",
                        "day": day_num,
                        "scheduled_date": (start_date + timedelta(days=day_num - 1)).isoformat(),
                        "subject": pick["subject"],
                        "topic": pick["topic"],
                        "current_accuracy": round(pick["accuracy"], 1),
                        "avg_marks": pick["avg_marks"],
                        "appearance_pct": pick["appearance_pct"],
                        "potential_gain": pick["potential_gain"],
                        "activity_type": "MIXED_PRACTICE",
                        "title": f"{pick['topic']}: Mixed 2-Mark Scoring Speed Drill",
                        "target_difficulty": "Medium",
                        "estimated_minutes": min(45, daily_minutes),
                        "recommended_questions": pyq_cache.get(f"{pick['subject']}::{pick['topic']}", [])[:3],
                        "completed": False,
                    }
                )
        tasks.extend(items)

    total_marks_covered = round(sum(c["avg_marks"] for c in focus_topics), 1)
    expected_score_boost = round(sum(c["potential_gain"] for c in focus_topics), 1)

    return {
        "duration_days": days,
        "daily_minutes": daily_minutes,
        "weak_topics": focus_topics,
        "estimated_marks_coverage": total_marks_covered,
        "expected_score_boost": expected_score_boost,
        "total_tasks": len(tasks),
        "tasks": tasks,
    }
