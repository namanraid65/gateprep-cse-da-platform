from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from .rag_engine import GateRagEngine

# Canonical 5-Year (2022–2026) High-ROI GATE CSE Subtopics ordered by avg marks x appearance probability
DEFAULT_PRIORITY_TOPICS = [
    {"subject": "General Aptitude", "topic": "Quantitative Aptitude", "avg_marks": 5.38, "appearance_pct": 100.0, "accuracy": 50.0},
    {"subject": "Compiler Design", "topic": "Lexical analysis, parsing, syntax-directed translation", "avg_marks": 4.12, "appearance_pct": 100.0, "accuracy": 48.0},
    {"subject": "Algorithms", "topic": "Graph traversals, minimum spanning trees, shortest paths", "avg_marks": 4.00, "appearance_pct": 100.0, "accuracy": 50.0},
    {"subject": "Programming and Data Structures", "topic": "Trees, binary search trees, binary heaps", "avg_marks": 3.38, "appearance_pct": 100.0, "accuracy": 52.0},
    {"subject": "Operating System", "topic": "Memory management and virtual memory", "avg_marks": 3.25, "appearance_pct": 100.0, "accuracy": 50.0},
    {"subject": "Programming and Data Structures", "topic": "Programming in C", "avg_marks": 3.12, "appearance_pct": 100.0, "accuracy": 54.0},
    {"subject": "Computer Organization and Architecture", "topic": "Memory interfacing and hierarchy: performance, cache memory mapping", "avg_marks": 3.50, "appearance_pct": 87.5, "accuracy": 48.0},
    {"subject": "Computer Networks", "topic": "IPv4 - Fragmentation, CIDR Notation, Network Address Translation", "avg_marks": 2.88, "appearance_pct": 100.0, "accuracy": 52.0},
    {"subject": "Theory of Computation", "topic": "Context-free grammars and push-down automata", "avg_marks": 2.75, "appearance_pct": 100.0, "accuracy": 50.0},
    {"subject": "Digital Logic", "topic": "Design of combinational and sequential circuits", "avg_marks": 2.75, "appearance_pct": 100.0, "accuracy": 52.0},
    {"subject": "General Aptitude", "topic": "Spatial Aptitude", "avg_marks": 2.75, "appearance_pct": 100.0, "accuracy": 54.0},
    {"subject": "Databases", "topic": "Relational model: relational algebra, tuple calculus, SQL", "avg_marks": 2.50, "appearance_pct": 100.0, "accuracy": 54.0},
    {"subject": "Theory of Computation", "topic": "Regular expressions and finite automata", "avg_marks": 2.38, "appearance_pct": 100.0, "accuracy": 55.0},
    {"subject": "Engineering Mathematics", "topic": "Conditional probability and Bayes theorem", "avg_marks": 2.38, "appearance_pct": 87.5, "accuracy": 50.0},
    {"subject": "Digital Logic", "topic": "Number representation and arithmetic (fixed and floating point)", "avg_marks": 2.25, "appearance_pct": 100.0, "accuracy": 56.0},
    {"subject": "Programming and Data Structures", "topic": "Arrays, stacks, queues, linked lists", "avg_marks": 2.50, "appearance_pct": 87.5, "accuracy": 54.0},
    {"subject": "Engineering Mathematics", "topic": "Graphs: connectivity, matching, colouring", "avg_marks": 2.62, "appearance_pct": 62.5, "accuracy": 50.0},
    {"subject": "Computer Organization and Architecture", "topic": "Instruction set and addressing modes", "avg_marks": 2.12, "appearance_pct": 87.5, "accuracy": 52.0},
    {"subject": "General Aptitude", "topic": "Analytical Reasoning", "avg_marks": 2.00, "appearance_pct": 87.5, "accuracy": 55.0},
    {"subject": "Operating System", "topic": "CPU and I/O scheduling", "avg_marks": 1.88, "appearance_pct": 87.5, "accuracy": 56.0},
    {"subject": "Databases", "topic": "Integrity constraints, normal forms", "avg_marks": 1.88, "appearance_pct": 87.5, "accuracy": 55.0},
    {"subject": "Computer Organization and Architecture", "topic": "Instruction pipelining, pipeline hazards", "avg_marks": 1.75, "appearance_pct": 87.5, "accuracy": 52.0},
    {"subject": "General Aptitude", "topic": "Verbal Ability", "avg_marks": 1.88, "appearance_pct": 100.0, "accuracy": 60.0},
    {"subject": "Digital Logic", "topic": "Boolean algebra and minimization (algebraic technique, Karnaugh map, tabular method)", "avg_marks": 2.00, "appearance_pct": 75.0, "accuracy": 58.0},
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

    avg_marks = float(entry.get("avg_marks") if entry.get("avg_marks") is not None else (w["avg_marks"] if w else 1.5))
    appearance_pct = float(
        entry.get("appearance_pct") if entry.get("appearance_pct") is not None else (w["appearance_pct"] if w else 60.0)
    )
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
        "sample_questions": entry.get("sample_questions") or (w.get("sample_questions") if w else []) or [],
    }


def generate_spaced_repetition_plan(
    topic_performance: list[dict[str, Any]],
    rag_engine: GateRagEngine | None = None,
    days: int = 14,
    daily_minutes: int = 90,
    high_yield_catalog: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """
    Human-Paced, Max-Marks Score-Optimizing Spaced-Repetition & Multi-Month GATE Roadmap:
    - Supports short sprints (7-30 days) through full 11-12 month (330-365 days) preparations.
    - Never exceeds daily_minutes or max_tasks_per_day (<= 2 topics/day for <=120m, <= 3 for 150m+).
    - Covers ALL active syllabus subtopics on multi-month horizons in highest-ROI-first order, then
      transitions into high-yield consolidation and full mock sprint phases.
    """
    days = max(7, min(365, int(days)))
    daily_minutes = max(30, min(360, int(daily_minutes)))
    catalog = high_yield_catalog if high_yield_catalog else DEFAULT_PRIORITY_TOPICS

    weight_lookup: dict[str, dict[str, Any]] = {}
    subject_best_lookup: dict[str, dict[str, Any]] = {}

    def _register(
        subj: str,
        topic_name: str,
        group_name: str,
        avg_m: float,
        app_pct: float,
        samples: list[dict[str, Any]] | None = None,
    ) -> None:
        item = {
            "subject": subj,
            "topic": topic_name,
            "avg_marks": float(avg_m),
            "appearance_pct": float(app_pct),
            "sample_questions": samples or [],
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
                d.get("sample_questions") or [],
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
                "sample_questions": d.get("sample_questions") or [],
            },
            weight_lookup,
            subject_best_lookup,
        )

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

    # For long horizons (e.g. 6-12 months), devote ~70% of timeline to full syllabus coverage + spaced recalls,
    # ~20% to high-yield consolidation drills, and final ~10% to full-mock & Tier-1 peak revision.
    is_long_horizon = days >= 60
    phase1_end = max(14, int(days * 0.68)) if is_long_horizon else max(2, days - 1)
    phase2_end = max(phase1_end + 7, int(days * 0.88)) if is_long_horizon else days

    phase1_available = sum(
        daily_minutes - (mock_mins if d in mock_days else 0) for d in range(1, phase1_end + 1)
    )
    cycle_cost = concept_mins + drill_mins + rev_mins

    all_ranked = sorted(
        candidate_map.values(),
        key=lambda x: (x["roi_score"], x["avg_marks"], -x["accuracy"]),
        reverse=True,
    )

    if is_long_horizon:
        max_by_budget = max(8, int((phase1_available * 0.90) // max(60, cycle_cost)))
        target_focus_count = min(len(all_ranked), max_by_budget)
    else:
        max_by_budget = max(3, min(10, int((phase1_available * 0.85) // max(60, cycle_cost))))
        target_focus_count = min(len(all_ranked), max_by_budget)

    focus_topics = all_ranked[:target_focus_count]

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
        min_d: int,
        preferred_d: int,
        topic_name: str,
        dur: int,
        prefer_fewer_tasks: bool = False,
        allow_backward: bool = True,
        max_d: int | None = None,
    ) -> int | None:
        upper = min(days, max_d) if max_d else days
        forward = [d for d in range(max(1, min_d), upper + 1) if _can_place(d, topic_name, dur)]
        if forward:
            if prefer_fewer_tasks:
                forward.sort(key=lambda d: (len(day_buckets[d]), day_mins[d], abs(d - preferred_d)))
            else:
                forward.sort(key=lambda d: (abs(d - preferred_d), len(day_buckets[d]), day_mins[d]))
            return forward[0]
        if not allow_backward:
            return None
        backward = [d for d in range(max(1, min_d) - 1, 0, -1) if _can_place(d, topic_name, dur)]
        if not backward:
            return None
        backward.sort(key=lambda d: (-d, len(day_buckets[d]), day_mins[d]))
        return backward[0]

    avg_focus_acc = round(sum(c["accuracy"] for c in focus_topics) / max(1, len(focus_topics)), 1)
    total_marks_covered = round(sum(c["avg_marks"] for c in focus_topics), 1)
    expected_score_boost = round(sum(c["potential_gain"] for c in focus_topics), 1)

    for md in sorted(mock_days):
        phase_tag = "Phase 3 Final Exam Mock" if (is_long_horizon and md > phase2_end) else "Weekly Mock Checkpoint"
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
                "title": f"Day {md} ({phase_tag}): Timed Test & Error-Log Audit",
                "target_difficulty": "Hard" if md > phase2_end else "Medium",
                "estimated_minutes": mock_mins,
                "recommended_questions": [],
                "completed": False,
            }
        )
        day_mins[md] += mock_mins
        day_topics[md].add("__mock__")

    for t in focus_topics:
        t_key = f"{t['subject']}::{t['topic']}"
        if t.get("sample_questions"):
            pyq_cache[t_key] = t["sample_questions"][:3]
        elif rag_engine is not None and len(focus_topics) <= 18:
            hits = rag_engine.search(
                f"{t['subject']} {t['topic']}", top_k=3, subject=t["subject"], only_questions=True
            )
            pyq_cache[t_key] = [
                {"uid": h["uid"], "year": h.get("year"), "qtype": h.get("qtype"), "marks": h.get("marks")}
                for h in hits
            ]
        else:
            pyq_cache[t_key] = []

    # Step 1: Spread Concept Mastery evenly across Phase 1 (max 1 new concept start per day wherever possible)
    p1_non_mock = [d for d in range(1, max(2, phase1_end + 1)) if d not in mock_days]
    concept_days: dict[int, int] = {}
    for idx, t in enumerate(focus_topics):
        # Pace concepts evenly across Phase 1 instead of bunching at the start
        pref = p1_non_mock[int((idx * len(p1_non_mock)) / max(1, len(focus_topics)))] if p1_non_mock else ((idx % phase1_end) + 1)
        slot = _find_slot(1, pref, t["topic"], concept_mins, prefer_fewer_tasks=True, max_d=phase1_end + 7)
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

    # Step 2: Spaced Recall #1 (~2-3 days after Concept Review)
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

    # Step 3: Spaced Recall #2 (~6-7 days after Concept Review, strictly chronological)
    for idx, t in enumerate(focus_topics):
        c_day = concept_days.get(idx)
        if c_day is None:
            continue
        d_day = drill_days.get(idx, c_day + 2)
        pref = min(days, max(c_day + 6, d_day + 3))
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

    # Step 4: Fill Phase 2 & Phase 3 days (and any empty Phase 1 day) with high-yield reinforcement
    # strictly staying within daily_minutes and max_tasks_per_day!
    top_tier = [t for t in focus_topics if t["appearance_pct"] >= 75.0] or focus_topics[: min(15, len(focus_topics))]
    mixed_dur = min(daily_minutes, 45 if daily_minutes >= 90 else daily_minutes)
    tasks: list[dict[str, Any]] = []
    tier_cursor = 0

    for day_num in range(1, days + 1):
        items = day_buckets[day_num]
        if not items and focus_topics:
            if is_long_horizon and day_num > phase2_end:
                # Phase 3 Peak Sprint: Tier-1 High-Chance PYQ Revision + Mock Simulation Review
                pick = top_tier[tier_cursor % len(top_tier)]
                tier_cursor += 1
                items.append(
                    {
                        "task_id": f"day{day_num}_peak_rev",
                        "day": day_num,
                        "scheduled_date": (start_date + timedelta(days=day_num - 1)).isoformat(),
                        "subject": pick["subject"],
                        "topic": pick["topic"],
                        "current_accuracy": round(pick["accuracy"], 1),
                        "avg_marks": pick["avg_marks"],
                        "appearance_pct": pick["appearance_pct"],
                        "potential_gain": pick["potential_gain"],
                        "activity_type": "SPACED_REVISION",
                        "title": f"{pick['topic']}: Phase 3 Peak Formula Recall & Speed Drill",
                        "target_difficulty": "Hard",
                        "estimated_minutes": mixed_dur,
                        "recommended_questions": pyq_cache.get(f"{pick['subject']}::{pick['topic']}", [])[:3],
                        "completed": False,
                    }
                )
                day_mins[day_num] += mixed_dur
                # Add a 2nd light block if budget allows without exceeding daily_minutes
                rem = daily_minutes - day_mins[day_num]
                if rem >= 30 and max_tasks_per_day >= 2 and len(top_tier) > 1:
                    pick2 = top_tier[tier_cursor % len(top_tier)]
                    tier_cursor += 1
                    second_dur = min(rem, 45)
                    items.append(
                        {
                            "task_id": f"day{day_num}_peak_drill",
                            "day": day_num,
                            "scheduled_date": (start_date + timedelta(days=day_num - 1)).isoformat(),
                            "subject": pick2["subject"],
                            "topic": pick2["topic"],
                            "current_accuracy": round(pick2["accuracy"], 1),
                            "avg_marks": pick2["avg_marks"],
                            "appearance_pct": pick2["appearance_pct"],
                            "potential_gain": pick2["potential_gain"],
                            "activity_type": "TIMED_DRILL",
                            "title": f"{pick2['topic']}: Exam-Pattern Mixed Timing Set",
                            "target_difficulty": "Medium",
                            "estimated_minutes": second_dur,
                            "recommended_questions": pyq_cache.get(f"{pick2['subject']}::{pick2['topic']}", [])[:3],
                            "completed": False,
                        }
                    )
                    day_mins[day_num] += second_dur
            else:
                # Phase 1 filler or Phase 2 Multi-Subject Reinforcement
                pool = top_tier if day_num > phase1_end else focus_topics
                pick = pool[tier_cursor % len(pool)]
                tier_cursor += 1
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
                        "title": f"{pick['topic']}: High-Yield Multi-Concept PYQ Consolidation",
                        "target_difficulty": "Medium",
                        "estimated_minutes": mixed_dur,
                        "recommended_questions": pyq_cache.get(f"{pick['subject']}::{pick['topic']}", [])[:3],
                        "completed": False,
                    }
                )
                day_mins[day_num] += mixed_dur
                rem = daily_minutes - day_mins[day_num]
                if day_num > phase1_end and rem >= 30 and max_tasks_per_day >= 2 and len(pool) > 1:
                    pick2 = pool[tier_cursor % len(pool)]
                    tier_cursor += 1
                    second_dur = min(rem, 45)
                    items.append(
                        {
                            "task_id": f"day{day_num}_mixed2",
                            "day": day_num,
                            "scheduled_date": (start_date + timedelta(days=day_num - 1)).isoformat(),
                            "subject": pick2["subject"],
                            "topic": pick2["topic"],
                            "current_accuracy": round(pick2["accuracy"], 1),
                            "avg_marks": pick2["avg_marks"],
                            "appearance_pct": pick2["appearance_pct"],
                            "potential_gain": pick2["potential_gain"],
                            "activity_type": "TIMED_DRILL",
                            "title": f"{pick2['topic']}: Subject-Wise Timed Practice",
                            "target_difficulty": "Medium",
                            "estimated_minutes": second_dur,
                            "recommended_questions": pyq_cache.get(f"{pick2['subject']}::{pick2['topic']}", [])[:3],
                            "completed": False,
                        }
                    )
                    day_mins[day_num] += second_dur
        tasks.extend(items)

    roadmap_phases = (
        [
            {
                "phase": 1,
                "label": "Phase 1: Full Syllabus Mastery (ROI-First)",
                "start_day": 1,
                "end_day": phase1_end,
                "goal": f"Complete all {len(focus_topics)} syllabus subtopics using spaced repetition (highest 5Y weightage topics first).",
            },
            {
                "phase": 2,
                "label": "Phase 2: High-Yield Consolidation & Speed Drills",
                "start_day": phase1_end + 1,
                "end_day": phase2_end,
                "goal": "Reinforce 75%-100% paper-appearance subtopics across mixed subjects & reduce solving time.",
            },
            {
                "phase": 3,
                "label": "Phase 3: Final Exam Peak & Full Mock Sprint",
                "start_day": phase2_end + 1,
                "end_day": days,
                "goal": "Weekly full mocks, negative-marking elimination, and Tier-1 formula recall.",
            },
        ]
        if is_long_horizon
        else []
    )

    return {
        "duration_days": days,
        "daily_minutes": daily_minutes,
        "weak_topics": focus_topics,
        "estimated_marks_coverage": total_marks_covered,
        "expected_score_boost": expected_score_boost,
        "max_daily_minutes_scheduled": max(day_mins.values()) if day_mins else 0,
        "max_topics_per_day": max(len(v) for v in day_buckets.values()) if day_buckets else 0,
        "roadmap_phases": roadmap_phases,
        "total_tasks": len(tasks),
        "tasks": tasks,
    }
