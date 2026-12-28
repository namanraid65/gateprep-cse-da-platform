from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from .rag_engine import GateRagEngine

# Official GATE CSE core focus topics ordered by syllabus weightage
DEFAULT_PRIORITY_TOPICS = [
    {"subject": "Engineering Mathematics", "topic": "Discrete Mathematics", "accuracy": 55.0},
    {"subject": "Engineering Mathematics", "topic": "Linear Algebra", "accuracy": 58.0},
    {"subject": "Algorithms", "topic": "Graph Algorithms", "accuracy": 56.0},
    {"subject": "Programming and Data Structures", "topic": "Trees", "accuracy": 60.0},
    {"subject": "Operating System", "topic": "Process Synchronization", "accuracy": 54.0},
    {"subject": "Databases", "topic": "Normalization", "accuracy": 62.0},
    {"subject": "Computer Networks", "topic": "TCP and IP Addressing", "accuracy": 57.0},
    {"subject": "Theory of Computation", "topic": "Decidability and Undecidability", "accuracy": 50.0},
]

SPACED_REPETITION_STAGES = [
    (0, "CONCEPT_REVIEW", "Core Concept & Formula Revision + Guided PYQs", "Easy"),
    (2, "TIMED_DRILL", "Spaced Recall #1 (Day +2): Medium Timed Practice", "Medium"),
    (6, "SPACED_REVISION", "Spaced Recall #2 (Day +6): Mixed Hard PYQ Synthesis", "Hard"),
]


def generate_spaced_repetition_plan(
    topic_performance: list[dict[str, Any]],
    rag_engine: GateRagEngine | None = None,
    days: int = 14,
    daily_minutes: int = 90,
) -> dict[str, Any]:
    """
    Build a spaced-repetition personalized study schedule:
    - Weakest topics receive earlier Day 1 concept drills + Day +2 and Day +6 spaced reviews
    - Recommends verified GATE CSE PYQs semantically matching each study task
    """
    days = max(7, min(30, int(days)))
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
    # Only treat topics below 75% accuracy (or >= 2 errors) as weak targets for remedial scheduling
    weak_candidates = [
        c for c in cleaned if c["accuracy"] < 75.0 or c["incorrect"] >= 2
    ]
    weak_candidates.sort(key=lambda x: (x["accuracy"], -x["incorrect"]))

    if len(weak_candidates) < 4:
        existing_topics = {c["topic"] for c in weak_candidates}
        strong_topics = {c["topic"] for c in cleaned if c["accuracy"] >= 75.0 and c["incorrect"] < 2}
        for d in DEFAULT_PRIORITY_TOPICS:
            if d["topic"] not in existing_topics and d["topic"] not in strong_topics:
                weak_candidates.append({**d, "incorrect": 0})
            if len(weak_candidates) >= 6:
                break

    focus_topics = weak_candidates[: min(6, len(weak_candidates))]
    start_date = datetime.now(timezone.utc).date()

    # Place spaced-repetition blocks across days 1..days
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
                    "activity_type": activity_type,
                    "title": f"{t['topic']}: {stage_label}",
                    "target_difficulty": target_diff,
                    "estimated_minutes": max(30, min(60, daily_minutes // 2)),
                    "recommended_questions": pyq_cache[t_key][:3],
                    "completed": False,
                }
            )

    # Fill any empty days with adaptive revision / full mock checkpoints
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
                        "topic": "Cumulative Mock & Error Log Review",
                        "current_accuracy": round(sum(c["accuracy"] for c in focus_topics) / len(focus_topics), 1),
                        "activity_type": "MOCK_CHECKPOINT",
                        "title": f"Day {day_num} Checkpoint: Adaptive Mixed Quiz & Mistakes Audit",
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
                        "activity_type": "MIXED_PRACTICE",
                        "title": f"{pick['topic']}: Mixed 10-Question PYQ Speed Drill",
                        "target_difficulty": "Medium",
                        "estimated_minutes": min(45, daily_minutes),
                        "recommended_questions": pyq_cache.get(f"{pick['subject']}::{pick['topic']}", [])[:3],
                        "completed": False,
                    }
                )
        tasks.extend(items)

    return {
        "duration_days": days,
        "daily_minutes": daily_minutes,
        "weak_topics": focus_topics,
        "total_tasks": len(tasks),
        "tasks": tasks,
    }
