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
        "accuracy": 50.0,
    },
    {
        "subject": "Compiler Design",
        "topic": "Lexical analysis, parsing, syntax-directed translation",
        "avg_marks": 4.12,
        "appearance_pct": 100.0,
        "accuracy": 48.0,
    },
    {
        "subject": "Algorithms",
        "topic": "Graph traversals, minimum spanning trees, shortest paths",
        "avg_marks": 4.00,
        "appearance_pct": 100.0,
        "accuracy": 50.0,
    },
    {
        "subject": "Programming and Data Structures",
        "topic": "Trees, binary search trees, binary heaps",
        "avg_marks": 3.38,
        "appearance_pct": 100.0,
        "accuracy": 52.0,
    },
    {
        "subject": "Operating System",
        "topic": "Memory management and virtual memory",
        "avg_marks": 3.25,
        "appearance_pct": 100.0,
        "accuracy": 50.0,
    },
    {
        "subject": "Programming and Data Structures",
        "topic": "Programming in C",
        "avg_marks": 3.12,
        "appearance_pct": 100.0,
        "accuracy": 54.0,
    },
    {
        "subject": "Computer Organization and Architecture",
        "topic": "Memory interfacing and hierarchy: performance, cache memory mapping",
        "avg_marks": 3.50,
        "appearance_pct": 87.5,
        "accuracy": 48.0,
    },
    {
        "subject": "Computer Networks",
        "topic": "IPv4 - Fragmentation, CIDR Notation, Network Address Translation",
        "avg_marks": 2.88,
        "appearance_pct": 100.0,
        "accuracy": 52.0,
    },
    {
        "subject": "Theory of Computation",
        "topic": "Context-free grammars and push-down automata",
        "avg_marks": 2.75,
        "appearance_pct": 100.0,
        "accuracy": 50.0,
    },
    {
        "subject": "Digital Logic",
        "topic": "Design of combinational and sequential circuits",
        "avg_marks": 2.75,
        "appearance_pct": 100.0,
        "accuracy": 52.0,
    },
    {
        "subject": "General Aptitude",
        "topic": "Spatial Aptitude",
        "avg_marks": 2.75,
        "appearance_pct": 100.0,
        "accuracy": 54.0,
    },
    {
        "subject": "Databases",
        "topic": "Relational model: relational algebra, tuple calculus, SQL",
        "avg_marks": 2.50,
        "appearance_pct": 100.0,
        "accuracy": 54.0,
    },
    {
        "subject": "Theory of Computation",
        "topic": "Regular expressions and finite automata",
        "avg_marks": 2.38,
        "appearance_pct": 100.0,
        "accuracy": 55.0,
    },
    {
        "subject": "Engineering Mathematics",
        "topic": "Conditional probability and Bayes theorem",
        "avg_marks": 2.38,
        "appearance_pct": 87.5,
        "accuracy": 50.0,
    },
    {
        "subject": "Digital Logic",
        "topic": "Number representation and arithmetic (fixed and floating point)",
        "avg_marks": 2.25,
        "appearance_pct": 100.0,
        "accuracy": 56.0,
    },
    {
        "subject": "Programming and Data Structures",
        "topic": "Arrays, stacks, queues, linked lists",
        "avg_marks": 2.50,
        "appearance_pct": 87.5,
        "accuracy": 54.0,
    },
    {
        "subject": "Engineering Mathematics",
        "topic": "Graphs: connectivity, matching, colouring",
        "avg_marks": 2.62,
        "appearance_pct": 62.5,
        "accuracy": 50.0,
    },
    {
        "subject": "Computer Organization and Architecture",
        "topic": "Instruction set and addressing modes",
        "avg_marks": 2.12,
        "appearance_pct": 87.5,
        "accuracy": 52.0,
    },
]


def _normalize_key(text: str) -> str:
    return " ".join((text or "").lower().split())


def _compute_roi_fields(
    entry: dict[str, Any],
    weight_lookup: dict[str, dict[str, Any]],
    subject_best_lookup: dict[str, dict[str, Any]],
) -> dict[str, Any]:
    subj = entry["subject"]
    t_name = entry["topic"]
    nk = _normalize_key(t_name)
    sk = _normalize_key(subj)

    w = weight_lookup.get(nk)
    if not w and (nk == sk or nk in ("calculus", "linear algebra", "discrete mathematics", "probability and statistics")):
        w = subject_best_lookup.get(nk) or subject_best_lookup.get(sk)
        if w:
            t_name = w["topic"]

    if not w:
        for k, cand in weight_lookup.items():
            if nk in k or k in nk:
                w = cand
                break

    if not w:
        w = subject_best_lookup.get(sk)

    avg_marks = float(entry.get("avg_marks") or (w["avg_marks"] if w else 1.8))
    appearance_pct = float(entry.get("appearance_pct") or (w["appearance_pct"] if w else 70.0))
    acc = max(0.0, min(100.0, float(entry.get("accuracy", 50.0))))
    incorrect = int(entry.get("incorrect", 0))

    appearance_prob = appearance_pct / 100.0
    potential_gain = round(avg_marks * appearance_prob * max(0.25, 1.0 - acc / 100.0), 2)
    roi_score = round(potential_gain + 0.35 * min(incorrect, 4), 3)

    return {
        **entry,
        "topic": t_name,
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
    Human-Paced, Max-Marks Score-Optimizing Spaced-Repetition Planner:
    - Ranks candidates strictly by Expected Recoverable Marks (5Y Avg Marks x Appearance Prob x Weakness Gap).
    - Strictly enforces daily_minutes budget AND max_tasks_per_day (<= 2 topics/day for <=120m, <= 3 for 150m+)
      so an average human never gets overloaded with 6-10 topics or excess hours in a single day.
    """
    days = max(7, min(30, int(days)))
    daily_minutes = max(30, min(360, int(daily_minutes)))
    catalog = high_yield_catalog if high_yield_catalog else DEFAULT_PRIORITY_TOPICS

    weight_lookup: dict[str, dict[str, Any]] = {}
    subject_best_lookup: dict[str, dict[str, Any]] = {}

    def _register(subj: str, topic_name: str, group_name: str, avg_m: float, app_pct: float) -> None:
        item = {
            "subject": subj,
            "topic": topic_name,
            "avg_marks": float(avg_m),
            "appearance_pct": float(app_pct),
        }
        weight_lookup[_normalize_key(topic_name)] = item
        for grp in (_normalize_key(subj), _normalize_key(group_name)):
            if not grp:
                continue
            prev = subject_best_lookup.get(grp)
            cur_val = item["avg_marks"] * item["appearance_pct"]
            if not prev or cur_val > prev["avg_marks"] * prev["appearance_pct"]:
                subject_best_lookup[grp] = item

    for d in DEFAULT_PRIORITY_TOPICS:
        _register(d["subject"], d["topic"], "", d["avg_marks"], d["appearance_pct"])
    for d in catalog:
        t_name = d.get("subtopic") or d.get("topic") or ""
        if t_name:
            _register(
                d.get("subject", "General"),
                t_name,
                d.get("group_topic", ""),
                float(d.get("avg_marks", 1.5)),
                float(d.get("appearance_pct", 60.0)),
            )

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
    candidate_map: dict[str, dict[str, Any]] = {}

    for c in cleaned:
        if c["accuracy"] < 75.0 or c["incorrect"] >= 2:
            enriched = _compute_roi_fields(c, weight_lookup, subject_best_lookup)
            ek = _normalize_key(enriched["topic"])
            if ek not in strong_topics:
                prev = candidate_map.get(ek)
                if not prev or enriched["roi_score"] > prev["roi_score"]:
                    candidate_map[ek] = enriched

    for d in catalog:
        t_name = d.get("subtopic") or d.get("topic") or ""
        nk = _normalize_key(t_name)
        if not nk or nk in strong_topics or nk in candidate_map:
            continue
        candidate_map[nk] = _compute_roi_fields(
            {
                "subject": d.get("subject", "General"),
                "topic": t_name,
                "accuracy": float(d.get("accuracy", 50.0)),
                "incorrect": 0,
                "avg_marks": d.get("avg_marks"),
                "appearance_pct": d.get("appearance_pct"),
            },
            weight_lookup,
            subject_best_lookup,
        )

    # Compute realistic block durations and topic count from daily_minutes
    if daily_minutes <= 60:
        max_tasks_per_day = 2
        concept_mins, drill_mins, rev_mins = min(daily_minutes, 35), min(daily_minutes, 25), min(daily_minutes, 25)
    elif daily_minutes <= 120:
        max_tasks_per_day = 2
        concept_mins, drill_mins, rev_mins = 45, 35, 35
    else:
        max_tasks_per_day = 3
        concept_mins, drill_mins, rev_mins = 60, 45, 45

    mock_mins = min(daily_minutes, 90 if daily_minutes >= 90 else daily_minutes)
    mock_days = {d for d in range(1, days + 1) if d % 7 == 0}
    total_available_mins = days * daily_minutes - len(mock_days) * mock_mins
    cycle_cost = concept_mins + drill_mins + rev_mins

    target_focus_count = max(3, min(10, int((total_available_mins * 0.85) // max(60, cycle_cost))))
    all_ranked = sorted(
        candidate_map.values(),
        key=lambda x: (x["roi_score"], x["avg_marks"], -x["accuracy"]),
        reverse=True,
    )
    focus_topics = all_ranked[: min(target_focus_count, len(all_ranked))]

    start_date = datetime.now(timezone.utc).date()
    day_buckets: dict[int, list[dict[str, Any]]] = {d: [] for d in range(1, days + 1)}
    day_mins: dict[int, int] = {d: 0 for d in range(1, days + 1)}
    day_topics: dict[int, set[str]] = {d: set() for d in range(1, days + 1)}
    pyq_cache: dict[str, list[dict[str, Any]]] = {}

    def _can_place(d: int, topic_name: str, dur: int) -> bool:
        if d < 1 or d > days:
            return False
        if len(day_buckets[d]) >= max_tasks_per_day:
            return False
        if day_mins[d] + dur > daily_minutes:
            return False
        if _normalize_key(topic_name) in day_topics[d]:
            return False
        return True

    def _find_slot(
        self_min_d: int, preferred_d: int, topic_name: str, dur: int, prefer_fewer_tasks: bool = False, allow_backward: bool = True
    ) -> int | None:
        forward = [d for d in range(max(1, self_min_d), days + 1) if _can_place(d, topic_name, dur)]
        if forward:
            if prefer_fewer_tasks:
                forward.sort(key=lambda d: (len(day_buckets[d]), day_mins[d], abs(d - preferred_d)))
            else:
                forward.sort(key=lambda d: (abs(d - preferred_d), len(day_buckets[d]), day_mins[d]))
            return forward[0]
        if not allow_backward:
            return None
        backward = [d for d in range(max(1, self_min_d) - 1, 0, -1) if _can_place(d, topic_name, dur)]
        if not backward:
            return None
        backward.sort(key=lambda d: (-d, len(day_buckets[d]), day_mins[d]))
        return backward[0]

    # Pre-schedule weekly checkpoint mocks on Days 7, 14, 21, 28 within budget
    avg_focus_acc = round(sum(c["accuracy"] for c in focus_topics) / max(1, len(focus_topics)), 1)
    total_marks_covered = round(sum(c["avg_marks"] for c in focus_topics), 1)
    expected_score_boost = round(sum(c["potential_gain"] for c in focus_topics), 1)

    for md in sorted(mock_days):
        day_buckets[md].append(
            {
                "task_id": f"day{md}_mock",
                "day": md,
                "scheduled_date": (start_date + timedelta(days=md - 1)).isoformat(),
                "subject": "All Subjects",
                "topic": "Cumulative Mock & Mistake Audit",
                "current_accuracy": avg_focus_acc,
                "avg_marks": total_marks_covered,
                "appearance_pct": 100.0,
                "potential_gain": expected_score_boost,
                "activity_type": "MOCK_CHECKPOINT",
                "title": f"Day {md} Checkpoint: Timed Mock & Error-Log Audit",
                "target_difficulty": "Medium",
                "estimated_minutes": mock_mins,
                "recommended_questions": [],
                "completed": False,
            }
        )
        day_mins[md] += mock_mins
        day_topics[md].add("__mock__")

    # Fetch RAG PYQs for each focus subtopic
    for t in focus_topics:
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

    # Step 1: Spread Concept Reviews evenly across Days 1..(days-2) (preferring 1 new concept per day!)
    non_mock_days = [d for d in range(1, max(2, days - 1)) if d not in mock_days]
    concept_days: dict[int, int] = {}
    for idx, t in enumerate(focus_topics):
        pref = non_mock_days[idx % len(non_mock_days)] if non_mock_days else ((idx % days) + 1)
        slot = _find_slot(1, pref, t["topic"], concept_mins, prefer_fewer_tasks=True)
        if slot is None:
            continue
        concept_days[idx] = slot
        t_key = f"{t['subject']}::{t['topic']}"
        day_buckets[slot].append(
            {
                "task_id": f"day{slot}_{idx}_concept_review",
                "day": slot,
                "scheduled_date": (start_date + timedelta(days=slot - 1)).isoformat(),
                "subject": t["subject"],
                "topic": t["topic"],
                "current_accuracy": round(t["accuracy"], 1),
                "avg_marks": t["avg_marks"],
                "appearance_pct": t["appearance_pct"],
                "potential_gain": t["potential_gain"],
                "activity_type": "CONCEPT_REVIEW",
                "title": f"{t['topic']}: Concept Mastery & Formula Sheet + Guided PYQs",
                "target_difficulty": "Easy",
                "estimated_minutes": concept_mins,
                "recommended_questions": pyq_cache[t_key][:3],
                "completed": False,
            }
        )
        day_mins[slot] += concept_mins
        day_topics[slot].add(_normalize_key(t["topic"]))

    # Step 2: Schedule Spaced Recall #1 (~2 days after Concept Review) within daily budget
    drill_days: dict[int, int] = {}
    for idx, t in enumerate(focus_topics):
        c_day = concept_days.get(idx)
        if c_day is None:
            continue
        pref = min(days, c_day + 2)
        slot = _find_slot(min(days, c_day + 1), pref, t["topic"], drill_mins, prefer_fewer_tasks=False)
        if slot is None:
            continue
        drill_days[idx] = slot
        t_key = f"{t['subject']}::{t['topic']}"
        day_buckets[slot].append(
            {
                "task_id": f"day{slot}_{idx}_timed_drill",
                "day": slot,
                "scheduled_date": (start_date + timedelta(days=slot - 1)).isoformat(),
                "subject": t["subject"],
                "topic": t["topic"],
                "current_accuracy": round(t["accuracy"], 1),
                "avg_marks": t["avg_marks"],
                "appearance_pct": t["appearance_pct"],
                "potential_gain": t["potential_gain"],
                "activity_type": "TIMED_DRILL",
                "title": f"{t['topic']}: Spaced Recall #1 (Timed 2-Mark Drill)",
                "target_difficulty": "Medium",
                "estimated_minutes": drill_mins,
                "recommended_questions": pyq_cache[t_key][:3],
                "completed": False,
            }
        )
        day_mins[slot] += drill_mins
        day_topics[slot].add(_normalize_key(t["topic"]))

    # Step 3: Schedule Spaced Recall #2 (~5-6 days after Concept Review) within daily budget
    for idx, t in enumerate(focus_topics):
        c_day = concept_days.get(idx)
        if c_day is None:
            continue
        d_day = drill_days.get(idx, c_day + 2)
        pref = min(days, max(c_day + 5, d_day + 2))
        slot = _find_slot(min(days, d_day + 1), pref, t["topic"], rev_mins, prefer_fewer_tasks=False, allow_backward=False)
        if slot is None:
            continue
        t_key = f"{t['subject']}::{t['topic']}"
        day_buckets[slot].append(
            {
                "task_id": f"day{slot}_{idx}_spaced_revision",
                "day": slot,
                "scheduled_date": (start_date + timedelta(days=slot - 1)).isoformat(),
                "subject": t["subject"],
                "topic": t["topic"],
                "current_accuracy": round(t["accuracy"], 1),
                "avg_marks": t["avg_marks"],
                "appearance_pct": t["appearance_pct"],
                "potential_gain": t["potential_gain"],
                "activity_type": "SPACED_REVISION",
                "title": f"{t['topic']}: Spaced Recall #2 (Mixed Hard PYQ Revision)",
                "target_difficulty": "Hard",
                "estimated_minutes": rev_mins,
                "recommended_questions": pyq_cache[t_key][:3],
                "completed": False,
            }
        )
        day_mins[slot] += rev_mins
        day_topics[slot].add(_normalize_key(t["topic"]))

    # Step 4: Fill any completely empty day with 1 light Mixed Practice block within budget
    mixed_mins = min(daily_minutes, 45 if daily_minutes >= 90 else daily_minutes)
    tasks: list[dict[str, Any]] = []
    for day_num in range(1, days + 1):
        items = day_buckets[day_num]
        if not items and focus_topics:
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
                    "title": f"{pick['topic']}: Mixed PYQ Practice & Speed Check",
                    "target_difficulty": "Medium",
                    "estimated_minutes": mixed_mins,
                    "recommended_questions": pyq_cache.get(f"{pick['subject']}::{pick['topic']}", [])[:3],
                    "completed": False,
                }
            )
            day_mins[day_num] += mixed_mins
        tasks.extend(items)

    return {
        "duration_days": days,
        "daily_minutes": daily_minutes,
        "weak_topics": focus_topics,
        "estimated_marks_coverage": total_marks_covered,
        "expected_score_boost": expected_score_boost,
        "max_daily_minutes_scheduled": max(day_mins.values()) if day_mins else 0,
        "max_topics_per_day": max(len(v) for v in day_buckets.values()) if day_buckets else 0,
        "total_tasks": len(tasks),
        "tasks": tasks,
    }
