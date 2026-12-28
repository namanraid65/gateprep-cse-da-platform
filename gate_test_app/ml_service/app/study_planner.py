from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from .rag_engine import GateRagEngine

# Out-of-syllabus GATE 2027 CS Linear Algebra topics (never recommended in standard plans)
_OOS_LA_SUBTOPICS = {
    "subspaces",
    "span",
    "basis and dimension",
    "vector spaces",
    "vector spaces and subspaces",
    "basis",
    "dimension",
}


def _is_cs2027_plan_eligible(subject: str, topic_name: str) -> bool:
    s_low = (subject or "").strip().lower()
    t_low = (topic_name or "").strip().lower()
    if not s_low or not t_low:
        return False
    if "legacy" in s_low or "out of gate" in s_low or "removed from gate" in s_low:
        return False
    if s_low == "engineering mathematics" and t_low in _OOS_LA_SUBTOPICS:
        return False
    return True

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

CONFIDENCE_ACCURACY_MAP = {
    "beginner": 30.0,
    "weak": 30.0,
    "moderate": 55.0,
    "medium": 55.0,
    "strong": 82.0,
    "confident": 82.0,
}


def _normalize_key(text: str) -> str:
    return " ".join((text or "").lower().split())


def _compute_roi_fields(
    entry: dict[str, Any],
    weight_lookup: dict[str, dict[str, Any]],
    subject_best_lookup: dict[str, dict[str, Any]],
    priority_set: set[str],
    confidence_map: dict[str, str],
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

    conf_level = confidence_map.get(sk, "moderate")
    acc = max(0.0, min(100.0, float(entry.get("accuracy", CONFIDENCE_ACCURACY_MAP.get(conf_level, 55.0)))))
    incorrect = int(entry.get("incorrect", 0))
    is_priority = sk in priority_set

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
        "is_priority": is_priority,
        "confidence": conf_level,
        "sample_questions": entry.get("sample_questions") or (w.get("sample_questions") if w else []) or [],
    }


def _build_reason(
    topic_name: str,
    acc: float,
    mistakes: int,
    syl_stat: str,
    avg_marks: float,
    app_pct: float,
    stage_label: str = "Initial Learning",
) -> str:
    parts = [stage_label]
    if mistakes > 0:
        parts.append(f"{mistakes} unresolved mistake{'s' if mistakes > 1 else ''} in Mistake Notebook")
    if syl_stat == "Revision Required":
        parts.append("Syllabus status: Revision Required")
    elif syl_stat == "Learning":
        parts.append("Syllabus in progress (Learning)")
    if acc < 65.0:
        parts.append(f"Low accuracy ({round(acc, 1)}%)")
    if avg_marks >= 2.0:
        parts.append(f"High-yield (~{avg_marks}M avg, {round(app_pct)}% GATE papers)")
    return " · ".join(parts)


def generate_spaced_repetition_plan(
    topic_performance: list[dict[str, Any]],
    rag_engine: GateRagEngine | None = None,
    days: int = 14,
    daily_minutes: int = 90,
    study_days_per_week: int = 7,
    high_yield_catalog: list[dict[str, Any]] | None = None,
    priority_subjects: list[str] | None = None,
    subject_confidence: dict[str, str] | None = None,
    strategy: str = "auto",
    syllabus_status: dict[str, str] | None = None,
    mistake_counts: dict[str, int] | None = None,
) -> dict[str, Any]:
    """
    Personalized, Human-Paced, Max-Marks GATE Study Planner:
    - Adapts directly to each student's favorite/priority subjects (`priority_subjects`),
      self-reported confidence per subject (`beginner` / `moderate` / `strong`),
      and attempt accuracy history.
    - Strategies:
      * `interest_first` (auto-selected when priority_subjects given): Starts Phase 1 with
        the student's preferred subjects ordered by 5Y Marks ROI so they build momentum first.
      * `weakest_first`: Targets Beginner / lowest-accuracy subjects first.
      * `max_marks`: Targets highest 5Y Expected Recoverable Marks across all subjects.
    - Subjects marked `strong` skip basic Concept Reviews (only light drills if needed).
    - Strictly obeys daily_minutes, study_days_per_week (5/6/7), & <= 2-4 topics/day.
    """
    days = max(7, min(365, int(days)))
    daily_minutes = max(30, min(600, int(daily_minutes)))
    study_days_per_week = max(5, min(7, int(study_days_per_week)))
    catalog = high_yield_catalog if high_yield_catalog else DEFAULT_PRIORITY_TOPICS

    priority_list = [s for s in (priority_subjects or []) if s]
    priority_set = {_normalize_key(s) for s in priority_list}
    conf_map = {_normalize_key(k): _normalize_key(v) for k, v in (subject_confidence or {}).items() if v}
    syl_map = {_normalize_key(k): v for k, v in (syllabus_status or {}).items() if k and v}
    mistake_map = {_normalize_key(k): int(v) for k, v in (mistake_counts or {}).items() if k and int(v) > 0}

    resolved_strategy = (strategy or "auto").lower().strip()
    if resolved_strategy == "auto":
        resolved_strategy = "interest_first" if priority_set else "max_marks"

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
        if t.get("topic") and _is_cs2027_plan_eligible(t.get("subject", ""), t.get("topic", ""))
    ]

    strong_topics = {_normalize_key(c["topic"]) for c in cleaned if c["accuracy"] >= 75.0 and c["incorrect"] < 2}
    candidate_map: dict[str, dict[str, Any]] = {}

    def _enrich_with_student_signals(item: dict[str, Any]) -> dict[str, Any]:
        tk = _normalize_key(item["topic"])
        sk = _normalize_key(item["subject"])
        m_cnt = mistake_map.get(tk, 0) or mistake_map.get(f"{sk}::{tk}", 0)
        s_stat = syl_map.get(tk) or syl_map.get(f"{sk}::{tk}") or "Not Started"
        bonus = (0.9 * min(m_cnt, 4)) + (1.2 if s_stat == "Revision Required" else 0.4 if s_stat == "Learning" else 0.0)
        return {
            **item,
            "mistake_count": m_cnt,
            "syllabus_status": s_stat,
            "roi_score": round(float(item.get("roi_score", 0.0)) + bonus, 3),
        }

    for c in cleaned:
        ek_raw = _normalize_key(c["topic"])
        sk_raw = _normalize_key(c["subject"])
        s_stat = syl_map.get(ek_raw) or syl_map.get(f"{sk_raw}::{ek_raw}") or "Not Started"
        has_mistakes = (mistake_map.get(ek_raw, 0) > 0) or (mistake_map.get(f"{sk_raw}::{ek_raw}", 0) > 0)
        if s_stat == "Completed" and not has_mistakes:
            continue
        if c["accuracy"] < 75.0 or c["incorrect"] >= 2 or has_mistakes or s_stat == "Revision Required":
            enriched = _enrich_with_student_signals(_compute_roi_fields(c, weight_lookup, subject_best_lookup, priority_set, conf_map))
            ek = _normalize_key(enriched["topic"])
            if ek not in strong_topics or has_mistakes or s_stat == "Revision Required":
                prev = candidate_map.get(ek)
                if not prev or enriched["roi_score"] > prev["roi_score"]:
                    candidate_map[ek] = enriched

    for d in catalog:
        t_name = d.get("subtopic") or d.get("topic") or ""
        subj = d.get("subject", "General")
        if not _is_cs2027_plan_eligible(subj, t_name):
            continue
        nk = _normalize_key(t_name)
        sk = _normalize_key(subj)
        s_stat = syl_map.get(nk) or syl_map.get(f"{sk}::{nk}") or "Not Started"
        has_mistakes = (mistake_map.get(nk, 0) > 0) or (mistake_map.get(f"{sk}::{nk}", 0) > 0)
        # Respect syllabus completion: skip Completed topics unless unresolved mistakes exist
        if s_stat == "Completed" and not has_mistakes:
            continue
        if not nk or (nk in strong_topics and not has_mistakes and s_stat != "Revision Required") or nk in candidate_map:
            continue

        conf_lvl = conf_map.get(sk, "moderate")
        if conf_lvl in ("strong", "confident") and sk not in priority_set and not has_mistakes and s_stat != "Revision Required":
            continue

        baseline_acc = CONFIDENCE_ACCURACY_MAP.get(conf_lvl, 54.0)
        if conf_lvl in ("strong", "confident") and sk in priority_set:
            baseline_acc = 72.0

        candidate_map[nk] = _enrich_with_student_signals(
            _compute_roi_fields(
                {
                    "subject": subj,
                    "topic": t_name,
                    "accuracy": baseline_acc,
                    "incorrect": 0,
                    "avg_marks": d.get("avg_marks"),
                    "appearance_pct": d.get("appearance_pct"),
                    "sample_questions": d.get("sample_questions") or [],
                },
                weight_lookup,
                subject_best_lookup,
                priority_set,
                conf_map,
            )
        )

    if daily_minutes <= 60:
        max_tasks_per_day = 2
        concept_mins, drill_mins, rev_mins = min(daily_minutes, 35), min(daily_minutes, 25), min(daily_minutes, 25)
    elif daily_minutes <= 120:
        max_tasks_per_day = 2
        concept_mins, drill_mins, rev_mins = 45, 35, 35
    elif daily_minutes < 240:
        max_tasks_per_day = 3
        concept_mins, drill_mins, rev_mins = 60, 45, 45
    else:
        max_tasks_per_day = 4
        concept_mins, drill_mins, rev_mins = 75, 55, 55

    def _is_rest_day(d: int) -> bool:
        return ((d - 1) % 7) >= study_days_per_week

    mock_mins = min(daily_minutes, 90 if daily_minutes >= 90 else daily_minutes)
    mock_days = {
        d for d in range(1, days + 1) if not _is_rest_day(d) and ((d - 1) % 7) == (study_days_per_week - 1)
    }

    is_long_horizon = days >= 60
    phase1_end = max(14, int(days * 0.68)) if is_long_horizon else max(2, days - 1)
    phase2_end = max(phase1_end + 7, int(days * 0.88)) if is_long_horizon else days

    phase1_available = sum(
        0 if _is_rest_day(d) else (daily_minutes - (mock_mins if d in mock_days else 0))
        for d in range(1, phase1_end + 1)
    )
    cycle_cost = concept_mins + drill_mins + rev_mins

    def _sort_key(x: dict[str, Any]) -> tuple:
        if resolved_strategy == "interest_first":
            return (1 if x["is_priority"] else 0, x["roi_score"], x["avg_marks"], -x["accuracy"])
        if resolved_strategy == "weakest_first":
            is_beg = 1 if x["confidence"] in ("beginner", "weak") or x["accuracy"] < 45.0 else 0
            return (is_beg, -x["accuracy"], x["roi_score"], x["avg_marks"])
        # max_marks
        return (x["roi_score"], 1 if x["is_priority"] else 0, x["avg_marks"], -x["accuracy"])

    all_ranked = sorted(candidate_map.values(), key=_sort_key, reverse=True)

    # Guarantee at least some representation from each chosen priority subject when multiple priorities selected
    if priority_set and len(priority_set) > 1:
        interleaved: list[dict[str, Any]] = []
        used_topics: set[str] = set()
        # First take top 2 subtopics from each favorite subject in round-robin so user sees all favorite subjects in Week 1!
        by_prio: dict[str, list[dict[str, Any]]] = {ps: [] for ps in priority_set}
        others: list[dict[str, Any]] = []
        for item in all_ranked:
            sk = _normalize_key(item["subject"])
            if sk in by_prio:
                by_prio[sk].append(item)
            else:
                others.append(item)
        # Round-robin across priority_list order
        max_len = max((len(v) for v in by_prio.values()), default=0)
        for i in range(max_len):
            for s in priority_list:
                arr = by_prio.get(_normalize_key(s), [])
                if i < len(arr):
                    tk = _normalize_key(arr[i]["topic"])
                    if tk not in used_topics:
                        interleaved.append(arr[i])
                        used_topics.add(tk)
        for item in others:
            tk = _normalize_key(item["topic"])
            if tk not in used_topics:
                interleaved.append(item)
                used_topics.add(tk)
        all_ranked = interleaved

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
        if _is_rest_day(d):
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
                "revision_stage": "MOCK",
                "title": f"Day {md} ({phase_tag}): Timed Test & Error-Log Audit",
                "reason": "Scheduled mock checkpoint to benchmark speed, accuracy, and negative-marking control.",
                "mistake_count": 0,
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

    p1_non_mock = [d for d in range(1, max(2, phase1_end + 1)) if d not in mock_days and not _is_rest_day(d)]
    concept_days: dict[int, int] = {}
    for idx, t in enumerate(focus_topics):
        pref = p1_non_mock[int((idx * len(p1_non_mock)) / max(1, len(focus_topics)))] if p1_non_mock else ((idx % phase1_end) + 1)
        is_strong_pref = t["confidence"] in ("strong", "confident") and t["accuracy"] >= 70.0
        dur = drill_mins if is_strong_pref else concept_mins
        slot = _find_slot(1, pref, t["topic"], dur, prefer_fewer_tasks=True, max_d=phase1_end + 7)
        if slot is None:
            continue
        concept_days[idx] = slot
        t_key = f"{t['subject']}::{t['topic']}"
        act = "TIMED_DRILL" if is_strong_pref else "CONCEPT_REVIEW"
        stage_txt = (
            "Fast Mastery Refresher & Mixed 2M PYQs"
            if is_strong_pref
            else ("Foundational Basics + Step-by-Step Guided PYQs" if t["confidence"] in ("beginner", "weak") else "Concept Mastery & Formula Sheet + Guided PYQs")
        )
        day_buckets[slot].append(
            {
                "task_id": f"day{slot}_{idx}_{act.lower()}",
                "day": slot,
                "scheduled_date": (start_date + timedelta(days=slot - 1)).isoformat(),
                "subject": t["subject"],
                "topic": t["topic"],
                "current_accuracy": round(t["accuracy"], 1),
                "avg_marks": t["avg_marks"],
                "appearance_pct": t["appearance_pct"],
                "potential_gain": t["potential_gain"],
                "activity_type": act,
                "revision_stage": "INITIAL",
                "title": f"{t['topic']}: Initial Learning — {stage_txt}",
                "reason": _build_reason(
                    t["topic"], t["accuracy"], t.get("mistake_count", 0), t.get("syllabus_status", "Not Started"),
                    t["avg_marks"], t["appearance_pct"], "Initial Learning"
                ),
                "mistake_count": t.get("mistake_count", 0),
                "target_difficulty": "Medium" if is_strong_pref else "Easy",
                "estimated_minutes": dur,
                "recommended_questions": pyq_cache[t_key][:3],
                "completed": False,
            }
        )
        day_mins[slot] += dur
        day_topics[slot].add(_normalize_key(t["topic"]))

    # Schedule canonical spaced-repetition intervals: Day +1, Day +3, Day +7, Day +15, Day +30
    revision_schedule_spec = [
        (1, "DAY_1", "TIMED_DRILL", "Day 1 Revision (10-15 min active recall + PYQs)", "Easy", min(drill_mins, 30)),
        (3, "DAY_3", "TIMED_DRILL", "Day 3 Revision (Timed PYQ verification)", "Medium", drill_mins),
        (7, "DAY_7", "SPACED_REVISION", "Day 7 Revision (Mixed hard PYQs & error check)", "Medium", rev_mins),
        (15, "DAY_15", "SPACED_REVISION", "Day 15 Revision (Formula retention & trap drill)", "Hard", rev_mins),
        (30, "DAY_30", "SPACED_REVISION", "Day 30 Revision (Long-term mastery checkpoint)", "Hard", rev_mins),
    ]
    for offset_days, stg_code, act_type, desc_label, diff_lbl, dur_need in revision_schedule_spec:
        for idx, t in enumerate(focus_topics):
            c_day = concept_days.get(idx)
            if c_day is None:
                continue
            target_d = c_day + offset_days
            if target_d > days:
                continue
            slot = _find_slot(
                target_d,
                min(days, target_d),
                t["topic"],
                min(dur_need, daily_minutes),
                prefer_fewer_tasks=False,
                allow_backward=False,
                max_d=min(days, target_d + 2),
            )
            if slot is None:
                continue
            t_key = f"{t['subject']}::{t['topic']}"
            dur_actual = min(dur_need, daily_minutes)
            day_buckets[slot].append(
                {
                    "task_id": f"day{slot}_{idx}_{stg_code.lower()}",
                    "day": slot,
                    "scheduled_date": (start_date + timedelta(days=slot - 1)).isoformat(),
                    "subject": t["subject"],
                    "topic": t["topic"],
                    "current_accuracy": round(t["accuracy"], 1),
                    "avg_marks": t["avg_marks"],
                    "appearance_pct": t["appearance_pct"],
                    "potential_gain": t["potential_gain"],
                    "activity_type": act_type,
                    "revision_stage": stg_code,
                    "title": f"{t['topic']}: {desc_label}",
                    "reason": _build_reason(
                        t["topic"], t["accuracy"], t.get("mistake_count", 0), t.get("syllabus_status", "Not Started"),
                        t["avg_marks"], t["appearance_pct"], desc_label.split(" (")[0]
                    ),
                    "mistake_count": t.get("mistake_count", 0),
                    "target_difficulty": diff_lbl,
                    "estimated_minutes": dur_actual,
                    "recommended_questions": pyq_cache[t_key][:3],
                    "completed": False,
                }
            )
            day_mins[slot] += dur_actual
            day_topics[slot].add(_normalize_key(t["topic"]))

    top_tier = [t for t in focus_topics if t["appearance_pct"] >= 75.0] or focus_topics[: min(15, len(focus_topics))]
    mixed_dur = min(daily_minutes, 45 if daily_minutes >= 90 else daily_minutes)
    tasks: list[dict[str, Any]] = []
    tier_cursor = 0

    for day_num in range(1, days + 1):
        if _is_rest_day(day_num):
            continue
        items = day_buckets[day_num]
        if not items and focus_topics:
            if is_long_horizon and day_num > phase2_end:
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
                        "revision_stage": "SPACED_REVISION",
                        "title": f"{pick['topic']}: Phase 3 Peak Formula Recall & Speed Drill",
                        "reason": _build_reason(
                            pick["topic"], pick["accuracy"], pick.get("mistake_count", 0), pick.get("syllabus_status", "Learning"),
                            pick["avg_marks"], pick["appearance_pct"], "Phase 3 Consolidation"
                        ),
                        "mistake_count": pick.get("mistake_count", 0),
                        "target_difficulty": "Hard",
                        "estimated_minutes": mixed_dur,
                        "recommended_questions": pyq_cache.get(f"{pick['subject']}::{pick['topic']}", [])[:3],
                        "completed": False,
                    }
                )
                day_mins[day_num] += mixed_dur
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
                            "revision_stage": "TIMED_DRILL",
                            "title": f"{pick2['topic']}: Exam-Pattern Mixed Timing Set",
                            "reason": _build_reason(
                                pick2["topic"], pick2["accuracy"], pick2.get("mistake_count", 0), pick2.get("syllabus_status", "Learning"),
                                pick2["avg_marks"], pick2["appearance_pct"], "Timed Recall"
                            ),
                            "mistake_count": pick2.get("mistake_count", 0),
                            "target_difficulty": "Medium",
                            "estimated_minutes": second_dur,
                            "recommended_questions": pyq_cache.get(f"{pick2['subject']}::{pick2['topic']}", [])[:3],
                            "completed": False,
                        }
                    )
                    day_mins[day_num] += second_dur
            else:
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
                        "revision_stage": "MIXED_PRACTICE",
                        "title": f"{pick['topic']}: High-Yield Multi-Concept PYQ Consolidation",
                        "reason": _build_reason(
                            pick["topic"], pick["accuracy"], pick.get("mistake_count", 0), pick.get("syllabus_status", "Learning"),
                            pick["avg_marks"], pick["appearance_pct"], "High-Yield Consolidation"
                        ),
                        "mistake_count": pick.get("mistake_count", 0),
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
                            "revision_stage": "TIMED_DRILL",
                            "title": f"{pick2['topic']}: Subject-Wise Timed Practice",
                            "reason": _build_reason(
                                pick2["topic"], pick2["accuracy"], pick2.get("mistake_count", 0), pick2.get("syllabus_status", "Learning"),
                                pick2["avg_marks"], pick2["appearance_pct"], "Subject-Wise Timed Drill"
                            ),
                            "mistake_count": pick2.get("mistake_count", 0),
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
                "label": "Phase 1: Interest-First & Syllabus Mastery" if priority_list else "Phase 1: Full Syllabus Mastery (ROI-First)",
                "start_day": 1,
                "end_day": phase1_end,
                "goal": (
                    f"Start with your chosen subjects ({', '.join(priority_list[:3])}) first, then master all {len(focus_topics)} active subtopics."
                    if priority_list
                    else f"Complete all {len(focus_topics)} syllabus subtopics using spaced repetition (highest 5Y weightage topics first)."
                ),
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
        "strategy_used": resolved_strategy,
        "priority_subjects": priority_list,
        "subject_confidence": subject_confidence or {},
        "weak_topics": focus_topics,
        "estimated_marks_coverage": total_marks_covered,
        "expected_score_boost": expected_score_boost,
        "max_daily_minutes_scheduled": max(day_mins.values()) if day_mins else 0,
        "max_topics_per_day": max(len(v) for v in day_buckets.values()) if day_buckets else 0,
        "roadmap_phases": roadmap_phases,
        "total_tasks": len(tasks),
        "tasks": tasks,
    }
