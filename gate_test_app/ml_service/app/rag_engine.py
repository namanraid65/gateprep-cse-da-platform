from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any

import httpx
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize

from .config import (
    ARTIFACTS_DIR,
    DEFAULT_QUESTIONS_JSON,
    EMBEDDING_MODEL,
    GROQ_API_KEY,
    GROQ_MODEL,
    LLM_PROVIDER,
    MONGODB_URI,
    OLLAMA_BASE_URL,
    OLLAMA_MODEL,
    OPENAI_API_KEY,
    OPENAI_MODEL,
    RAG_CORPUS_VERSION,
    SKIP_HF_MODEL,
)

# Official GATE 2027 CS Linear Algebra exclusions (aligned with Node cs2027SyllabusAllowlist.js)
OUT_OF_SYLLABUS_LA_SUBTOPICS = {
    "subspaces",
    "span",
    "basis and dimension",
    "vector spaces",
    "vector spaces and subspaces",
    "basis",
    "dimension",
}
OUT_OF_SYLLABUS_LA_PYQ_UIDS = {"2014_CS3|15", "2007_CS|27"}
OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS = {
    "2008_CS|21",
    "2013_CS|23",
    "2014_CS3|56",
    "2015_CS3|36",
}
OUT_OF_SYLLABUS_PYQ_UIDS = OUT_OF_SYLLABUS_LA_PYQ_UIDS | OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS

RAG_VECTORS_PATH = ARTIFACTS_DIR / "rag_vectors.npz"
RAG_META_PATH = ARTIFACTS_DIR / "rag_meta.json"
TFIDF_INDEX_PATH = ARTIFACTS_DIR / "tfidf_index.joblib"

# Concise high-yield GATE CSE study material notes indexed alongside the 1,985+ PYQs for RAG
STUDY_NOTES = [
    {
        "uid": "NOTE|EM|LU",
        "kind": "study_note",
        "subject": "Engineering Mathematics",
        "topic": "Linear Algebra",
        "subtopic": "LU Decomposition",
        "text": (
            "LU Decomposition factors a square matrix A = LU where L is lower triangular and U is upper triangular. "
            "Doolittle LU sets L_ii = 1; Crout LU sets U_ii = 1. Without row swaps, A = LU exists iff all leading principal minors are non-zero; "
            "with partial pivoting PA = LU exists for any square matrix. Solving Ax = b computes Ly = b (forward substitution) and Ux = y (back substitution) in O(n^2) after O(n^3) factorization; det(A) = prod(L_ii)*prod(U_ii). "
            "Example (Crout U_ii=1 on [[2,2],[4,9]]): l_11=2, u_12=1, l_21=4, l_22 = 9 - 4*1 = 5."
        ),
    },
    {
        "uid": "NOTE|EM|LA",
        "kind": "study_note",
        "subject": "Engineering Mathematics",
        "topic": "Linear Algebra",
        "subtopic": "Rank, Eigenvalues & Systems",
        "text": (
            "Linear Algebra Quick Reference: Rank-Nullity Theorem states rank(A) + nullity(A) = n (number of columns). "
            "System Ax = b is consistent iff rank(A) = rank([A|b]); unique solution iff rank = n. "
            "Eigenvalues: det(A - lambda*I) = 0; sum of eigenvalues = trace(A); product of eigenvalues = det(A). "
            "Real symmetric matrices have real eigenvalues and orthogonal eigenvectors; matrix is diagonalizable if "
            "algebraic multiplicity equals geometric multiplicity for every eigenvalue."
        ),
    },
    {
        "uid": "NOTE|EM|DM",
        "kind": "study_note",
        "subject": "Engineering Mathematics",
        "topic": "Discrete Mathematics",
        "subtopic": "Graphs, Lattices & Combinatorics",
        "text": (
            "Discrete Mathematics Quick Reference: Handshaking Lemma sum(deg(v)) = 2|E|. Eulerian circuit exists iff "
            "connected graph has all even-degree vertices. Planar graphs satisfy Euler formula v - e + f = 2 and e <= 3v - 6. "
            "Poset is a Lattice iff every pair has GLB (meet) and LUB (join). Inclusion-Exclusion counts onto functions: "
            "sum_{k=0..m} (-1)^k C(m,k)(m-k)^n. Pigeonhole Principle guarantees minimum collisions."
        ),
    },
    {
        "uid": "NOTE|EM|PROB",
        "kind": "study_note",
        "subject": "Engineering Mathematics",
        "topic": "Probability and Statistics",
        "subtopic": "Conditional Probability, Bayes Theorem, Random Variables & Distributions",
        "text": (
            "Probability & Statistics Quick Reference: Conditional Probability P(A|B) = P(A intersect B) / P(B). "
            "Bayes' Theorem: P(H_i|E) = P(E|H_i)P(H_i) / sum_j P(E|H_j)P(H_j). Independent events iff P(A intersect B) = P(A)P(B). "
            "Linearity of Expectation E[aX + bY] = aE[X] + bE[Y] holds even for dependent variables; Var(X) = E[X^2] - (E[X])^2. "
            "Binomial B(n,p): mean np, var np(1-p); Poisson(lambda): mean=var=lambda; Exponential(lambda): mean 1/lambda, memoryless P(X>s+t|X>s)=P(X>t); Normal N(mu, sigma^2)."
        ),
    },
    {
        "uid": "NOTE|EM|CALC",
        "kind": "study_note",
        "subject": "Engineering Mathematics",
        "topic": "Calculus",
        "subtopic": "Limits, Continuity, Maxima/Minima & Integration",
        "text": (
            "Calculus Quick Reference: L'Hopital's Rule applies to 0/0 and inf/inf limits. Mean Value Theorem: f'(c) = (f(b)-f(a))/(b-a). "
            "Stationary point f'(x)=0 is local minimum if f''(x)>0, maximum if f''(x)<0. "
            "Fundamental Theorem of Calculus: d/dx int_a^{g(x)} f(t) dt = f(g(x)) g'(x). Simpson's 1/3 rule exact up to cubic polynomials."
        ),
    },
    {
        "uid": "NOTE|DL|COMB",
        "kind": "study_note",
        "subject": "Digital Logic",
        "topic": "Combinational and Sequential Circuits",
        "subtopic": "K-Maps, Flip-Flops & Counters",
        "text": (
            "Digital Logic Quick Reference: n-variable Boolean function has 2^(2^n) distinct functions. "
            "Characteristic equations: D-FF Q+ = D; T-FF Q+ = T xor Q; JK-FF Q+ = JQ' + K'Q; SR-FF Q+ = S + R'Q (SR=0). "
            "IEEE 754 single precision: 1 sign + 8 exponent (bias 127) + 23 mantissa bits. 2's complement range for n bits: "
            "[-2^(n-1), 2^(n-1) - 1]. Ripple counter delay scales as n*t_pd; synchronous counter delay is single flip-flop + gate."
        ),
    },
    {
        "uid": "NOTE|COA|PIPE",
        "kind": "study_note",
        "subject": "Computer Organization and Architecture",
        "topic": "Pipelining and Memory Hierarchy",
        "subtopic": "Hazards, Cache Mapping & Virtual Memory",
        "text": (
            "COA Quick Reference: Ideal k-stage pipeline speedup approaches k; CPI_actual = CPI_ideal + stall_cycles_per_instr. "
            "Hazards: Structural (resource conflict), Data (RAW, WAR, WAW — solved by forwarding/register renaming), Control (branch stalls). "
            "Cache address split: [Tag | Index | Block Offset], where Block Offset = log2(block_size), Index = log2(num_sets). "
            "EMAT = h * T_cache + (1 - h) * (T_cache + T_mem) or T_hit + miss_rate * miss_penalty."
        ),
    },
    {
        "uid": "NOTE|PDS|DS",
        "kind": "study_note",
        "subject": "Programming and Data Structures",
        "topic": "C, Trees, Heaps & Hashing",
        "subtopic": "Recursion, BST, AVL, Binary Heaps",
        "text": (
            "PDS Quick Reference: In C, static variables retain value across calls; array decays to pointer to first element. "
            "Binary tree with n nodes has n+1 NULL pointers; full binary tree with L leaves has L-1 internal nodes. "
            "AVL tree max height <= 1.44 log2(n); rotations O(1), insert/delete/search O(log n). "
            "Build-Heap takes O(n) time using bottom-up heapify; extract-min takes O(log n). Open addressing load factor alpha < 1."
        ),
    },
    {
        "uid": "NOTE|ALGO|CORE",
        "kind": "study_note",
        "subject": "Algorithms",
        "topic": "Asymptotics, Graph Algorithms & DP",
        "subtopic": "Master Theorem, Shortest Paths, MST, NP-Completeness",
        "text": (
            "Algorithms Quick Reference: Master Theorem for T(n) = aT(n/b) + f(n): compare f(n) with n^(log_b a). "
            "Dijkstra uses greedy min-heap in O((V+E) log V) for non-negative weights; Bellman-Ford handles negative edges in O(VE) "
            "and detects reachable negative cycles; Floyd-Warshall is O(V^3) all-pairs. Kruskal & Prim find MST in O(E log V). "
            "P subseteq NP; NP-complete = in NP and NP-hard (SAT, 3-SAT, Clique, Vertex Cover, Subset Sum)."
        ),
    },
    {
        "uid": "NOTE|TOC|AUTO",
        "kind": "study_note",
        "subject": "Theory of Computation",
        "topic": "Automata, Grammars & Undecidability",
        "subtopic": "Regular, CFL, Decidable & RE Languages",
        "text": (
            "TOC Quick Reference: Regular languages closed under union, intersection, complement, concatenation, Kleene star, reversal. "
            "CFLs closed under union, concatenation, Kleene star, reversal, intersection with Regular; NOT closed under intersection or complement. "
            "Rice's Theorem: every non-trivial semantic property of Turing-recognizable languages is undecidable. "
            "A_TM and HALT_TM are RE (Turing-recognizable) but NOT decidable; their complements are non-RE."
        ),
    },
    {
        "uid": "NOTE|CD|PARSE",
        "kind": "study_note",
        "subject": "Compiler Design",
        "topic": "Parsing, SDT & Optimization",
        "subtopic": "LL(1), LR(0), SLR(1), LALR(1), CLR(1)",
        "text": (
            "Compiler Design Quick Reference: Left-recursive or unfactored grammars cannot be LL(1). "
            "Power hierarchy: LR(0) subset SLR(1) subset LALR(1) subset CLR(1). LALR merges LR(1) states with identical LR(0) cores "
            "(can introduce reduce-reduce conflicts, never new shift-reduce conflicts). "
            "SSA form simplifies dead-code elimination and constant propagation; L-attributed SDTs evaluate in one DFS pass."
        ),
    },
    {
        "uid": "NOTE|OS|CORE",
        "kind": "study_note",
        "subject": "Operating System",
        "topic": "Scheduling, Synchronization & Virtual Memory",
        "subtopic": "Semaphores, Deadlocks, Paging, Page Replacement",
        "text": (
            "OS Quick Reference: Coffman deadlock conditions: Mutual Exclusion, Hold & Wait, No Preemption, Circular Wait. "
            "Minimum resources to guarantee no deadlock for k processes needing m max each is k*(m-1) + 1. "
            "Counting semaphore initialized to S permits S concurrent entries; P (wait) decrements, V (signal) increments. "
            "Multi-level page table (k levels) reduces contiguous memory; TLB Effective Access Time = h*(TLB + mem) + (1 - h)*(TLB + (k + 1)*mem), i.e., +2*mem on 1-level miss or +3*mem on 2-level miss. Belady's anomaly occurs in FIFO, not LRU/Optimal."
        ),
    },
    {
        "uid": "NOTE|DB|CORE",
        "kind": "study_note",
        "subject": "Databases",
        "topic": "Normalization, SQL & Transactions",
        "subtopic": "BCNF, 3NF, Conflict Serializability, B+ Trees",
        "text": (
            "DBMS Quick Reference: Decomposition (R1, R2) is lossless iff (R1 intersect R2) -> R1 or (R1 intersect R2) -> R2. "
            "Every BCNF decomposition is lossless, though not always dependency-preserving; 3NF always preserves both losslessness and dependencies. "
            "Conflict serializability iff precedence graph is acyclic; Strict 2PL guarantees conflict serializability and cascadeless/recoverable schedules. "
            "In B+ trees, internal nodes store keys+block pointers, leaf nodes store data/record pointers linked sequentially."
        ),
    },
    {
        "uid": "NOTE|CN|CORE",
        "kind": "study_note",
        "subject": "Computer Networks",
        "topic": "MAC, IPv4, Routing & TCP",
        "subtopic": "Sliding Window, CSMA/CD, CIDR, Congestion Control",
        "text": (
            "CN Quick Reference: Stop-and-Wait efficiency = 1 / (1 + 2a) where a = T_prop / T_trans. "
            "Go-Back-N max window = 2^k - 1; Selective Repeat max window = 2^(k-1). CSMA/CD requires T_trans >= 2 * T_prop (RTT). "
            "CIDR /n subnet has 2^(32-n) total addresses and 2^(32-n) - 2 usable host addresses. "
            "TCP Congestion Control: Slow Start doubles cwnd per RTT until ssthresh, then Congestion Avoidance adds +1 MSS per RTT; fast recovery halves cwnd on 3 dup ACKs."
        ),
    },
    {
        "uid": "NOTE|CS|LA",
        "kind": "study_note",
        "subject": "Engineering Mathematics",
        "topic": "Linear Algebra",
        "subtopic": "Matrices, Rank, Eigenvalues & LU Decomposition",
        "text": (
            "GATE 2027 CS Linear Algebra Reference: System Ax = b is consistent iff rank(A) = rank([A|b]); unique solution iff rank(A) = n. "
            "Eigenvalues satisfy det(A - lambda*I) = 0; sum of eigenvalues = trace(A) and product = det(A). "
            "Cayley-Hamilton theorem states every square matrix satisfies its own characteristic equation. "
            "Doolittle LU sets L_ii = 1 and Crout LU sets U_ii = 1; det(A) = prod(L_ii)*prod(U_ii) without row swaps."
        ),
    },
]


MISCONCEPTION_RULES = [
    (
        ["cfl", "context-free", "intersection", "complement"],
        "CFL Closure Trap: Context-Free Languages are NOT closed under intersection or complementation! They are closed under union, concatenation, Kleene star, reversal, and intersection with a Regular language.",
    ),
    (
        ["a*", "astar", "admissible", "consistent", "graph search"],
        "A* Graph vs. Tree Search Trap: Admissibility (h(n) <= h*(n)) alone guarantees optimality only in TREE search. In GRAPH search with a closed set, CONSISTENCY (h(n) <= c(n,n') + h(n')) is required.",
    ),
    (
        ["bcnf", "3nf", "dependency", "lossless"],
        "Normalization Trap: Every relation has a lossless AND dependency-preserving 3NF decomposition, whereas BCNF always guarantees lossless join but may sacrifice dependency preservation.",
    ),
    (
        ["dijkstra", "negative"],
        "Shortest Path Trap: Standard Dijkstra's greedy algorithm fails with negative edge weights because finalized distances may need later relaxation; use Bellman-Ford (O(VE)) for negative edges.",
    ),
    (
        ["ridge", "lasso", "l2", "sparsity", "zero"],
        "Regularization Trap: Ridge (L2) shrinks weights smoothly toward zero without making them exact zeros; Lasso (L1) geometry produces corners on axes, yielding exact sparsity (w_j = 0).",
    ),
    (
        ["tlb", "page table", "level", "emat"],
        "Multi-Level Paging Trap: On a TLB miss with a k-level page table, you pay TLB_time + (k + 1) * mem_time (k page-table lookups plus 1 final data-word access), NOT just 2*mem_time.",
    ),
    (
        ["msq", "partial"],
        "GATE MSQ Scoring Trap: Multiple Select Questions award FULL marks ONLY for an exact match of all correct options—zero partial marks are ever given.",
    ),
    (
        ["belady", "lru", "fifo"],
        "Page Replacement Trap: Belady's anomaly (more frames -> more faults) occurs in FIFO, never in stack algorithms such as LRU or Optimal.",
    ),
    (
        ["sizeof", "array", "pointer", "decay"],
        "C Array Decay Trap: Passing an array `int a[]` to a C function decays it to `int *`, so `sizeof(a)` inside the callee returns pointer size (4 or 8 bytes), not the array byte length.",
    ),
    (
        ["lu", "doolittle", "crout", "decomposition"],
        "LU Convention Trap: Doolittle sets L_ii = 1 (unit lower triangular), whereas Crout sets U_ii = 1 (unit upper triangular). Swapping them flips the diagonal values of L and U.",
    ),
]

_STOPWORDS = {
    "what", "which", "where", "when", "who", "why", "how", "is", "are", "was", "were",
    "the", "and", "for", "with", "from", "into", "about", "explain", "define", "mean",
    "meaning", "compare", "difference", "between", "please", "give", "tell", "show",
    "solve", "find", "following", "statement", "true", "false", "gate", "cse", "question",
}
_SHORT_DOMAIN_TOKENS = {"lu", "dp", "os", "cn", "db", "er", "ip", "io", "tm", "np", "l1", "l2", "c", "p"}


def _extract_domain_tokens(text: str) -> tuple[list[str], list[str]]:
    raw = re.findall(r"[a-z0-9_+-]+", (text or "").lower())
    tokens: list[str] = []
    seen: set[str] = set()
    for t in raw:
        if t in _STOPWORDS:
            continue
        if len(t) < 3 and t not in _SHORT_DOMAIN_TOKENS:
            continue
        if t not in seen:
            seen.add(t)
            tokens.append(t)
    phrases = [f"{tokens[i]} {tokens[i + 1]}" for i in range(len(tokens) - 1)]
    return tokens, phrases


def _is_conceptual_doubt(question: str) -> bool:
    q = (question or "").strip()
    q_low = q.lower()
    if any(k in q_low for k in ("options:", "which of the following", "which one of the following", "[paste question")) or re.search(
        r"\(\s*[a-d]\s*\)", q_low
    ):
        return False
    return bool(
        re.match(
            r"^(?:what\s+(?:is|are)|define|explain|how\s+(?:does|do|is|are)|why\s+(?:is|are|do|does)|compare|difference\s+between|overview\s+of|tell\s+me\s+about)\b",
            q_low,
        )
        or (len(q) <= 80 and "find the value" not in q_low)
    )


def _strip_html(html_text: str) -> str:
    if not html_text:
        return ""
    # Preserve alt text on math/diagram images before removing HTML tags
    txt = re.sub(
        r'<img\b[^>]*alt=["\']([^"\']*)["\'][^>]*>',
        lambda m: f" {m.group(1)} " if m.group(1) and m.group(1) != "formula" else " [formula] ",
        str(html_text),
        flags=re.I,
    )
    txt = re.sub(r"<img\b[^>]*>", " [expr] ", txt, flags=re.I)
    txt = (
        txt.replace("&amp;", "&")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&quot;", '"')
        .replace("&#39;", "'")
        .replace("&#x27;", "'")
    )
    txt = re.sub(r"<[^>]+>", " ", txt)
    return re.sub(r"\s+", " ", txt).strip()


def _smart_truncate(text: str, limit: int) -> str:
    if not text or len(text) <= limit:
        return text
    cut = text[:limit]
    # Avoid cutting inside an open LaTeX $...$ span or \command
    if cut.count("$") % 2 != 0:
        last_dollar = cut.rfind("$")
        if last_dollar >= 0:
            cut = cut[:last_dollar]
    cut = re.sub(r"\\[a-zA-Z]*$", "", cut).rstrip()
    space_idx = cut.rfind(" ")
    if space_idx > limit // 2:
        cut = cut[:space_idx]
    return cut.strip() + "..."


def _is_legacy_subject(subject: str) -> bool:
    s = (subject or "").lower()
    return "legacy" in s or "out of gate" in s or "removed from gate" in s


def _is_cs2027_eligible_record(subject: str, topic: str = "", subtopic: str = "", uid: str = "") -> bool:
    if _is_legacy_subject(subject):
        return False
    if uid and uid in OUT_OF_SYLLABUS_PYQ_UIDS:
        return False
    if (subject or "").strip().lower() == "engineering mathematics" and (topic or "").strip().lower() == "linear algebra":
        if (subtopic or "").strip().lower() in OUT_OF_SYLLABUS_LA_SUBTOPICS:
            return False
    return True


def _normalized_stem_fingerprint(text: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", " ", (text or "").lower()).strip()
    return " ".join(cleaned.split()[:22])


def _is_near_duplicate(cand_fp: str, seen_fps: list[str]) -> bool:
    if not cand_fp:
        return False
    c_tokens = set(cand_fp.split())
    if len(c_tokens) < 6:
        return False
    for prev_fp in seen_fps:
        if cand_fp == prev_fp:
            return True
        p_tokens = set(prev_fp.split())
        if not p_tokens:
            continue
        overlap = len(c_tokens & p_tokens) / max(1, min(len(c_tokens), len(p_tokens)))
        if overlap >= 0.88:
            return True
    return False


def _source_classification(rec: dict[str, Any]) -> str:
    if rec.get("kind") == "study_note":
        return "VERIFIED_STUDY_NOTE"
    st = str(rec.get("source_type") or "PYQ").upper()
    if st == "PYQ" and rec.get("year"):
        return "VERIFIED_OFFICIAL_PYQ"
    if st in ("MANUAL_VERIFIED", "CURATED"):
        return "VERIFIED_CURATED_PRACTICE"
    return "VERIFIED_QUESTION_BANK"


def load_questions_corpus(questions_json: Path | None = None) -> list[dict[str, Any]]:
    """Load verified in-syllabus GATE 2027 CSE questions from MongoDB (if configured) or local questions_web.json."""
    docs: list[dict[str, Any]] = []
    if MONGODB_URI:
        try:
            from pymongo import MongoClient
            from urllib.parse import urlparse

            client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=3000)
            parsed_db = (urlparse(MONGODB_URI).path or "").lstrip("/").split("?")[0].strip()
            db = client[parsed_db or "gateprep"]
            cursor = db["questions"].find(
                {
                    "isValidated": True,
                    "streams": "CS",
                    "csSyllabusEligible": {"$ne": False},
                    "subject": {"$not": re.compile(r"out of gate|removed from gate|legacy", re.I)},
                },
                {
                    "uid": 1,
                    "sourceType": 1,
                    "streams": 1,
                    "subject": 1,
                    "topic": 1,
                    "subtopic": 1,
                    "year": 1,
                    "qtype": 1,
                    "marks": 1,
                    "difficulty": 1,
                    "stemHtml": 1,
                    "options": 1,
                    "answerKey": 1,
                    "explanationHtml": 1,
                },
            )
            for row in cursor:
                subj = row.get("subject", "")
                top_val = row.get("topic", "")
                sub_val = row.get("subtopic", "")
                uid_val = row.get("uid", "")
                if not _is_cs2027_eligible_record(subj, top_val, sub_val, uid_val):
                    continue
                opts = row.get("options") or {}
                opts_summary = " | ".join(
                    f"({k}) {_strip_html((opts.get(k) or {}).get('html', ''))[:90]}"
                    for k in ("A", "B", "C", "D")
                    if (opts.get(k) or {}).get("html")
                )
                docs.append(
                    {
                        "uid": row.get("uid", ""),
                        "kind": "question",
                        "source_type": row.get("sourceType", "PYQ"),
                        "streams": row.get("streams") or ["CS"],
                        "subject": subj,
                        "topic": row.get("topic", ""),
                        "subtopic": row.get("subtopic", ""),
                        "year": row.get("year"),
                        "qtype": row.get("qtype", "MCQ"),
                        "marks": row.get("marks", 1),
                        "difficulty": row.get("difficulty", "Medium"),
                        "stem_text": _strip_html(row.get("stemHtml", "")),
                        "options_text": opts_summary,
                        "answer_key": row.get("answerKey", ""),
                        "explanation_text": _strip_html(row.get("explanationHtml", "")),
                    }
                )
            client.close()
        except Exception:
            docs = []

    if not docs:
        path = questions_json or DEFAULT_QUESTIONS_JSON
        if path.exists():
            raw = json.loads(path.read_text(encoding="utf-8"))
            for row in raw.get("questions", []):
                subj = row.get("subject", "")
                top_val = row.get("topic", "")
                sub_val = row.get("subtopic", "")
                uid_val = row.get("uid", "")
                if not _is_cs2027_eligible_record(subj, top_val, sub_val, uid_val):
                    continue
                marks = 2 if row.get("marks") == 2 else 1
                qtype = row.get("qtype", "MCQ")
                raw_diff = row.get("difficulty")
                diff = raw_diff if raw_diff in ("Easy", "Medium", "Hard") else (
                    "Easy" if marks == 1 and qtype == "MCQ" else "Medium" if marks == 1 else "Hard"
                )
                opts = row.get("options") or {}
                opts_summary = " | ".join(
                    f"({k}) {_strip_html((opts.get(k) or {}).get('html', ''))[:90]}"
                    for k in ("A", "B", "C", "D")
                    if (opts.get(k) or {}).get("html")
                )
                docs.append(
                    {
                        "uid": row.get("uid", ""),
                        "kind": "question",
                        "source_type": "PYQ",
                        "streams": ["CS"],
                        "subject": subj,
                        "topic": row.get("topic", ""),
                        "subtopic": row.get("subtopic", ""),
                        "year": row.get("year"),
                        "qtype": qtype,
                        "marks": marks,
                        "difficulty": diff,
                        "stem_text": _strip_html(row.get("stem_html", "")),
                        "options_text": opts_summary,
                        "answer_key": str(row.get("answer_key", "")),
                        "explanation_text": _strip_html(row.get("explanation_html", "")),
                    }
                )
    return docs


def build_rag_index(questions_json: Path | None = None, force_tfidf: bool = False) -> dict[str, Any]:
    """Build and cache dense Sentence-Transformers embeddings (with TF-IDF fallback) over questions + study notes."""
    corpus_docs = load_questions_corpus(questions_json)
    all_records: list[dict[str, Any]] = []
    texts: list[str] = []

    for note in STUDY_NOTES:
        all_records.append(note)
        texts.append(f"{note['subject']} | {note['topic']} | {note['subtopic']}: {note['text']}")

    for q in corpus_docs:
        snippet = _smart_truncate(q["stem_text"], 520)
        exp_snippet = _smart_truncate(q["explanation_text"], 620)
        rec = {
            "uid": q["uid"],
            "kind": "question",
            "source_type": q.get("source_type", "PYQ"),
            "streams": q.get("streams", ["CS"]),
            "subject": q["subject"],
            "topic": q["topic"],
            "subtopic": q["subtopic"],
            "year": q.get("year"),
            "qtype": q.get("qtype"),
            "marks": q.get("marks"),
            "difficulty": q.get("difficulty"),
            "stem_text": snippet,
            "options_text": q.get("options_text", ""),
            "answer_key": q.get("answer_key"),
            "explanation_text": exp_snippet,
        }
        all_records.append(rec)
        texts.append(
            f"GATE {q.get('year') or ''} {q['subject']} - {q['topic']} - {q['subtopic']}: "
            f"{snippet} Key concept: {exp_snippet[:240]}"
        )

    backend_used = "tfidf"
    # Always build fast TF-IDF backup index so offline/SKIP_HF_MODEL fallback never mutates rag_meta.json
    import joblib

    vectorizer = TfidfVectorizer(max_features=8192, ngram_range=(1, 2), stop_words="english")
    matrix = normalize(vectorizer.fit_transform(texts), norm="l2").astype(np.float32)
    joblib.dump({"vectorizer": vectorizer, "matrix": matrix}, TFIDF_INDEX_PATH)

    if not force_tfidf and not SKIP_HF_MODEL:
        try:
            from sentence_transformers import SentenceTransformer

            model = SentenceTransformer(EMBEDDING_MODEL)
            vectors = model.encode(
                texts,
                batch_size=64,
                show_progress_bar=False,
                normalize_embeddings=True,
                convert_to_numpy=True,
            ).astype(np.float32)
            np.savez_compressed(RAG_VECTORS_PATH, vectors=vectors)
            backend_used = f"sentence-transformers:{EMBEDDING_MODEL}"
        except Exception:
            backend_used = "tfidf"

    meta_payload = {
        "backend": backend_used,
        "corpus_version": RAG_CORPUS_VERSION,
        "total_documents": len(all_records),
        "question_count": len(corpus_docs),
        "study_note_count": len(STUDY_NOTES),
        "records": all_records,
    }
    RAG_META_PATH.write_text(json.dumps(meta_payload, ensure_ascii=False), encoding="utf-8")
    return {
        "backend": backend_used,
        "corpus_version": RAG_CORPUS_VERSION,
        "total_documents": len(all_records),
        "question_count": len(corpus_docs),
        "study_note_count": len(STUDY_NOTES),
    }


class GateRagEngine:
    """Semantic search + RAG engine for GATE CSE AI Tutor & Smart Question Recommendation."""

    def __init__(self) -> None:
        self.records: list[dict[str, Any]] = []
        self.backend: str = "tfidf"
        self.vectors: np.ndarray | None = None
        self.st_model: Any = None
        self.tfidf_bundle: dict[str, Any] | None = None
        self.ensure_loaded()

    def ensure_loaded(self) -> None:
        needs_rebuild = not RAG_META_PATH.exists()
        meta: dict[str, Any] = {}
        if not needs_rebuild:
            meta = json.loads(RAG_META_PATH.read_text(encoding="utf-8"))
            note_uids = {r.get("uid") for r in meta.get("records", []) if r.get("kind") == "study_note"}
            expected_uids = {n["uid"] for n in STUDY_NOTES}
            if (
                meta.get("study_note_count") != len(STUDY_NOTES)
                or not expected_uids.issubset(note_uids)
                or meta.get("corpus_version") != RAG_CORPUS_VERSION
            ):
                needs_rebuild = True
        if needs_rebuild:
            build_rag_index(force_tfidf=bool(SKIP_HF_MODEL))
            meta = json.loads(RAG_META_PATH.read_text(encoding="utf-8"))
        self.records = meta.get("records", [])
        self.backend = meta.get("backend", "tfidf")

        if self.backend.startswith("sentence-transformers:") and RAG_VECTORS_PATH.exists() and not SKIP_HF_MODEL:
            try:
                from sentence_transformers import SentenceTransformer

                self.vectors = np.load(RAG_VECTORS_PATH)["vectors"]
                self.st_model = SentenceTransformer(EMBEDDING_MODEL)
                return
            except Exception:
                pass

        if TFIDF_INDEX_PATH.exists():
            import joblib

            self.tfidf_bundle = joblib.load(TFIDF_INDEX_PATH)
            self.backend = "tfidf"
        else:
            build_rag_index(force_tfidf=True)
            meta = json.loads(RAG_META_PATH.read_text(encoding="utf-8"))
            self.records = meta.get("records", [])
            import joblib

            self.tfidf_bundle = joblib.load(TFIDF_INDEX_PATH)
            self.backend = "tfidf"

    def search(
        self,
        query: str,
        top_k: int = 5,
        subject: str | None = None,
        only_questions: bool = False,
        only_notes: bool = False,
        stream: str | None = None,
        exclude_uids: list[str] | None = None,
    ) -> list[dict[str, Any]]:
        if not query.strip() or not self.records:
            return []

        if self.st_model is not None and self.vectors is not None:
            q_vec = self.st_model.encode(
                [query], normalize_embeddings=True, convert_to_numpy=True
            ).astype(np.float32)[0]
            base_scores = (self.vectors @ q_vec).astype(np.float64)
        else:
            vec = self.tfidf_bundle["vectorizer"].transform([query])
            base_scores = (self.tfidf_bundle["matrix"] @ vec.T).toarray().ravel().astype(np.float64)

        domain_tokens, domain_phrases = _extract_domain_tokens(query)
        boosted_scores = base_scores.copy()
        if domain_tokens:
            token_rxs = [
                re.compile(rf"\b{re.escape(t)}\b" if len(t) <= 3 else re.escape(t), re.I)
                for t in domain_tokens
            ]
            for i, rec in enumerate(self.records):
                meta_text = f"{rec.get('subject', '')} {rec.get('topic', '')} {rec.get('subtopic', '')}".lower()
                body_text = f"{rec.get('text', '')} {rec.get('stem_text', '')} {rec.get('explanation_text', '')}".lower()
                boost = 0.0
                for ph in domain_phrases:
                    if ph in meta_text:
                        boost += 0.35
                    elif ph in body_text:
                        boost += 0.18
                hits = 0
                for rx in token_rxs:
                    if rx.search(meta_text):
                        boost += 0.14
                        hits += 1
                    elif rx.search(body_text):
                        boost += 0.06
                        hits += 1
                if hits > 0:
                    boost += 0.12 * (hits / len(token_rxs))
                boosted_scores[i] += boost

        ranked_indices = np.argsort(-boosted_scores)
        results: list[dict[str, Any]] = []
        subj_filter = (subject or "").strip().lower()
        stream_filter = "CS"
        excluded_set = set(exclude_uids or [])
        seen_uids: set[str] = set()
        seen_fps: list[str] = []

        for idx in ranked_indices:
            rec = self.records[int(idx)]
            rec_uid = str(rec.get("uid", ""))
            if rec_uid in excluded_set or rec_uid in seen_uids:
                continue
            if not _is_cs2027_eligible_record(
                rec.get("subject", ""),
                rec.get("topic", ""),
                rec.get("subtopic", ""),
                rec_uid,
            ):
                continue
            if only_questions and rec.get("kind") != "question":
                continue
            if only_notes and rec.get("kind") != "study_note":
                continue
            if stream_filter and rec.get("kind") == "question":
                rec_streams = [s.upper() for s in (rec.get("streams") or ["CS"])]
                if stream_filter not in rec_streams:
                    continue
            if subj_filter and rec.get("subject", "").lower() != subj_filter:
                continue
            sim = float(boosted_scores[int(idx)])
            if sim <= 0.001:
                continue
            fp = _normalized_stem_fingerprint(rec.get("stem_text") or rec.get("text") or "")
            if rec.get("kind") == "question" and _is_near_duplicate(fp, seen_fps):
                continue
            seen_uids.add(rec_uid)
            if fp:
                seen_fps.append(fp)
            results.append(
                {
                    **rec,
                    "source_classification": _source_classification(rec),
                    "similarity": round(min(0.99, max(0.0, sim)), 4),
                }
            )
            if len(results) >= top_k:
                break

        return results

    def _active_llm_provider(self) -> str:
        if LLM_PROVIDER in ("groq", "openai", "ollama", "local_rag"):
            if LLM_PROVIDER == "groq" and GROQ_API_KEY:
                return "groq"
            if LLM_PROVIDER == "openai" and OPENAI_API_KEY:
                return "openai"
            if LLM_PROVIDER == "ollama" and OLLAMA_BASE_URL:
                return "ollama"
            if LLM_PROVIDER == "local_rag":
                return "local_rag"
        if GROQ_API_KEY:
            return "groq"
        if OPENAI_API_KEY:
            return "openai"
        return "local_rag"

    def _call_openai_compatible(
        self, url: str, api_key: str, model: str, messages: list[dict[str, str]]
    ) -> str:
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"
        resp = httpx.post(
            url,
            headers=headers,
            json={"model": model, "messages": messages, "temperature": 0.25, "max_tokens": 900},
            timeout=25.0,
        )
        resp.raise_for_status()
        data = resp.json()
        return data["choices"][0]["message"]["content"].strip()

    def _detect_misconceptions(
        self, question: str, wrong_answer: str | None = None, merged: list[dict[str, Any]] | None = None
    ) -> list[str]:
        blob = f"{question} {wrong_answer or ''}".lower()
        found: list[str] = []
        for kws, alert in MISCONCEPTION_RULES:
            hits = sum(1 for k in kws if k in blob)
            if hits >= 2:
                found.append(alert)
        if wrong_answer and merged:
            top_q = next((r for r in merged if r.get("kind") == "question"), None)
            if top_q and str(top_q.get("answer_key", "")).strip().upper() != wrong_answer.strip().upper():
                found.append(
                    f"Distractor Check: You selected `{wrong_answer}`, whereas the verified key is `{top_q.get('answer_key')}`. "
                    "Review why the boundary condition or option elimination rules out your choice."
                )
        return found[:3]

    def _build_progressive_hints(
        self, question: str, subject: str | None, merged: list[dict[str, Any]]
    ) -> list[str]:
        notes = [r for r in merged if r.get("kind") == "study_note"]
        if not notes and subject:
            notes = [n for n in STUDY_NOTES if n["subject"].lower() == subject.lower()][:1]
        pyq = next((r for r in merged if r.get("kind") == "question"), None)
        hints: list[str] = []
        if notes:
            hints.append(f"Hint 1 (Key Formula / Rule): {notes[0]['text'].split('. ')[0]}.")
        elif pyq:
            hints.append(
                f"Hint 1 (Topic Focus): Identify the governing principle in **{pyq.get('subject')} -> {pyq.get('subtopic')}** before substituting values."
            )
        else:
            hints.append("Hint 1: Break the statement into constraints, boundary cases, and invariants first.")
        if pyq:
            expl = pyq.get("explanation_text", "")
            first_step = expl.split(".")[0].strip() if expl else ""
            if first_step:
                hints.append(f"Hint 2 (First Step): {first_step}.")
        if len(hints) < 2:
            hints.append("Hint 2: Test a tiny counterexample (n=1 or 2 nodes) to eliminate clearly false options immediately.")
        return hints

    def _recommend_next_topics(
        self,
        subject: str | None,
        topic: str | None,
        student_context: dict[str, Any] | None,
        merged: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        ctx = student_context or {}
        recs: list[dict[str, Any]] = []
        seen: set[str] = set()
        for wt in (ctx.get("weak_topics") or [])[:3]:
            key = f"{wt.get('subject')}::{wt.get('topic')}"
            if key not in seen:
                seen.add(key)
                recs.append({
                    "subject": wt.get("subject", ""),
                    "topic": wt.get("topic", ""),
                    "reason": f"Priority weak area ({wt.get('accuracy', 0)}% accuracy, {wt.get('incorrect', 0)} wrong)",
                })
        for r in merged:
            if r.get("kind") == "question":
                key = f"{r.get('subject')}::{r.get('subtopic') or r.get('topic')}"
                if key not in seen and len(recs) < 4:
                    seen.add(key)
                    recs.append({
                        "subject": r.get("subject", ""),
                        "topic": r.get("subtopic") or r.get("topic", ""),
                        "reason": "Direct follow-up practice for your current doubt",
                    })
        return recs

    def _pick_relevant_notes(
        self, question: str, subject: str | None, merged: list[dict[str, Any]], limit: int = 2
    ) -> list[dict[str, Any]]:
        tokens, phrases = _extract_domain_tokens(question)
        subj_lower = (subject or "").strip().lower()
        token_rxs = [
            re.compile(rf"\b{re.escape(t)}\b" if len(t) <= 3 else re.escape(t), re.I)
            for t in tokens
        ]
        scored: list[tuple[float, dict[str, Any]]] = []
        for n in STUDY_NOTES:
            if subj_lower and n["subject"].lower() != subj_lower:
                continue
            title_blob = f"{n.get('subject', '')} {n.get('topic', '')} {n.get('subtopic', '')}".lower()
            full_blob = f"{title_blob} {n.get('text', '')}".lower()
            score = 0.0
            for ph in phrases:
                if ph in title_blob:
                    score += 12.0
                elif ph in full_blob:
                    score += 6.0
            for rx in token_rxs:
                if rx.search(title_blob):
                    score += 4.5
                elif rx.search(full_blob):
                    score += 2.0
            if score > 0 or (subj_lower and n["subject"].lower() == subj_lower):
                scored.append((score, {**n, "similarity": round(min(0.98, max(0.25, score / 16.0)), 4)}))
        scored.sort(key=lambda x: x[0], reverse=True)
        if scored:
            return [n for _, n in scored[:limit]]
        return [r for r in merged if r.get("kind") == "study_note"][:limit]

    def _synthesize_grounded_response(
        self,
        question: str,
        subject: str | None,
        merged: list[dict[str, Any]],
        mode: str = "explain",
        student_context: dict[str, Any] | None = None,
        hints: list[str] | None = None,
        misconceptions: list[str] | None = None,
        recommended_topics: list[dict[str, Any]] | None = None,
    ) -> str:
        notes = self._pick_relevant_notes(question, subject, merged, limit=2)
        items = [r for r in merged if r.get("kind") == "question"]

        if mode == "hint_first":
            lines = ["### Guided Faculty Hints (Try Before Viewing Full Solution)\n"]
            for h in hints or []:
                lines.append(f"- **{h}**")
            if misconceptions:
                lines.append("\n**Watch Out For:** " + misconceptions[0])
            lines.append(
                "\n*Attempt the step above first! Switch mode to **Full Explanation** when you are ready to compare your working.*"
            )
            return "\n".join(lines)

        if mode == "practice_question":
            q_lower = (question or "").lower()
            is_adaptive_drill = any(k in q_lower for k in ("15-question", "15 question", "adaptive drill", "difficulty distribution"))
            is_multi_set = is_adaptive_drill or bool(re.search(r"\b(3|5|three|five|set|similar|multiple|questions)\b", q_lower))
            focus_subj = subject or (items[0].get("subject") if items else f"GATE {((student_context or {}).get('stream', 'CS'))}")
            focus_topic = (items[0].get("subtopic") or items[0].get("topic")) if items else "Core Concepts"

            if is_adaptive_drill and items:
                prefer_recent = "recent" in q_lower
                by_recent = sorted(
                    items,
                    key=lambda x: (int(x.get("year") or 0) if prefer_recent else 0, float(x.get("similarity") or 0)),
                    reverse=True,
                )
                picked: list[dict[str, Any]] = []
                used_uids: set[str] = set()
                for diff_name, quota in (("Easy", 5), ("Medium", 6), ("Hard", 4)):
                    for cand in by_recent:
                        if len([p for p in picked if p.get("difficulty") == diff_name]) >= quota:
                            break
                        if cand.get("difficulty") == diff_name and cand["uid"] not in used_uids:
                            picked.append(cand)
                            used_uids.add(cand["uid"])
                for cand in by_recent:
                    if len(picked) >= 15:
                        break
                    if cand["uid"] not in used_uids:
                        picked.append(cand)
                        used_uids.add(cand["uid"])

                easy_c = sum(1 for p in picked if p.get("difficulty") == "Easy")
                med_c = sum(1 for p in picked if p.get("difficulty") == "Medium")
                hard_c = sum(1 for p in picked if p.get("difficulty") == "Hard")
                lines = [
                    f"### 15-Question Adaptive Drill ({len(picked)} Verified Questions — {easy_c} Easy · {med_c} Medium · {hard_c} Hard)\n",
                    "*Sorted by recent GATE year & weak-area relevance. Solve before checking each key.*\n",
                ]
                for idx, q in enumerate(picked, start=1):
                    src_label = f"GATE {q['year']} PYQ (`{q['uid']}`)" if q.get("year") else f"Verified Practice (`{q['uid']}`)"
                    lines.append(
                        f"#### Q{idx}. [{q.get('difficulty', 'Medium')} · {q.get('qtype', 'MCQ')} · {q.get('marks', 1)}M] ({src_label} — {q.get('subtopic') or q.get('topic')})"
                    )
                    lines.append(f"{_smart_truncate(q.get('stem_text', ''), 260)}")
                    if q.get("options_text"):
                        lines.append(f"- **Options:** {q['options_text']}")
                    lines.append(f"- **Answer Key:** `{q.get('answer_key', 'N/A')}` · *Key Idea:* {_smart_truncate(q.get('explanation_text', ''), 200)}\n")
                return "\n".join(lines)

            target_count = 3 if re.search(r"\b(3|three|similar)\b", q_lower) and not re.search(r"\b(5|five)\b", q_lower) else 5

            if is_multi_set and items:
                # Select up to target_count (3 or 5) diverse verified concept-sibling questions
                ranked_items = sorted(
                    items,
                    key=lambda x: (
                        0 if x.get("difficulty") in ("Medium", "Hard") else 1,
                        0 if x.get("qtype") in ("MSQ", "NAT") else 1,
                    ),
                )[:target_count]
                lines = [f"### Practice Question Set ({len(ranked_items)} Verified GATE {focus_subj} Questions — {focus_topic})\n"]
                lines.append("*Format per question: Concept -> Steps -> Option analysis -> Final answer*\n")
                for idx, q in enumerate(ranked_items, start=1):
                    src_label = (
                        f"Official GATE {q['year']} PYQ (`{q['uid']}`)"
                        if q.get("source_type", "PYQ") == "PYQ" and q.get("year")
                        else f"Verified Practice (`{q['uid']}`)"
                    )
                    lines.append(
                        f"#### Q{idx}. [{q.get('qtype', 'MCQ')} · {q.get('marks', 1)}M · {q.get('difficulty', 'Medium')}] ({src_label})"
                    )
                    lines.append(f"{_smart_truncate(q.get('stem_text', ''), 400)}")
                    if q.get("options_text"):
                        lines.append(f"- **Options:** {q['options_text']}")
                    lines.append(f"- **Concept:** {q.get('subject')} -> {q.get('subtopic') or q.get('topic')}")
                    lines.append(f"- **Steps:** {_smart_truncate(q.get('explanation_text', ''), 420)}")
                    lines.append(
                        "- **Option Analysis:** Verify boundary conditions and constraints in the derivation above to rule out distractors."
                        if q.get("qtype") in ("MCQ", "MSQ")
                        else "- **Option Analysis:** NAT item — confirm numerical sign and rounding tolerance."
                    )
                    lines.append(f"- **Final Answer / Correct Answer:** **`{q.get('answer_key', 'N/A')}`**\n")
                return "\n".join(lines)

            ref = items[0] if items else None
            lines = [f"### Practice Question Drill ({focus_subj} — {focus_topic})\n"]
            lines.append("*[Practice Mode — Try solving without peeking at the bottom verification key]*\n")
            if ref:
                src_label = (
                    f"Official GATE {ref['year']} PYQ (`{ref['uid']}`)"
                    if ref.get("source_type", "PYQ") == "PYQ" and ref.get("year")
                    else f"Verified Practice (`{ref['uid']}`)"
                )
                lines.append(f"**Source:** {src_label} · **{ref.get('qtype', 'MCQ')} ({ref.get('marks', 1)} Marks · {ref.get('difficulty', 'Medium')})**\n")
                lines.append(f"**Problem Statement:**\n{_smart_truncate(ref.get('stem_text', ''), 500)}\n")
                if ref.get("options_text"):
                    lines.append(f"**Options:** {ref['options_text']}\n")
                lines.append("---\n#### Self-Check Answer & Derivation (Concept -> Steps -> Option analysis -> Final answer)")
                lines.append(f"- **Concept:** {ref.get('subject')} -> {ref.get('subtopic') or ref.get('topic')}")
                lines.append(f"- **Steps:** {_smart_truncate(ref.get('explanation_text', ''), 550)}")
                lines.append("- **Option Analysis:** Eliminate distractors violating the Step-by-Step invariant or boundary condition.")
                lines.append(f"- **Final Answer / Correct Answer:** `{ref.get('answer_key', 'N/A')}`")
            elif notes:
                lines.append(f"**Concept Drill Prompt:** Apply the rule from **{notes[0]['topic']} ({notes[0]['subtopic']})** to your current problem:")
                lines.append(f"- *Key Formula:* {notes[0]['text']}")
            if recommended_topics:
                lines.append("\n#### Next Related Topics")
                for rt in recommended_topics[:2]:
                    lines.append(f"- **{rt['subject']} -> {rt['topic']}**: {rt['reason']}")
            return "\n".join(lines)

        q_lower_mode = (question or "").lower()
        is_sprint_plan = any(k in q_lower_mode for k in ("7-day", "7 day", "study plan", "micro-drill"))
        if is_sprint_plan and mode in ("explain", "diagnose_mistake"):
            weak_list = (student_context or {}).get("weak_topics") or []
            parsed_topics: list[tuple[str, float]] = []
            for m in re.finditer(r"([A-Za-z][A-Za-z0-9 &/\-\*]{2,40}?)\s*\((\d{1,3}(?:\.\d+)?)\s*%\)", question or ""):
                parsed_topics.append((m.group(1).strip(" :,-"), float(m.group(2))))
            if not parsed_topics:
                for w in weak_list[:5]:
                    parsed_topics.append((w.get("topic") or w.get("subject") or "Core Topic", float(w.get("accuracy", 45.0))))
            if not parsed_topics:
                for r in items[:3]:
                    parsed_topics.append((r.get("subtopic") or r.get("topic") or "Core GATE Concepts", 50.0))
            if not parsed_topics:
                parsed_topics = [("Algorithms & Data Structures", 45.0), ("Operating System & DBMS", 55.0), ("Engineering Mathematics", 60.0)]

            parsed_topics.sort(key=lambda x: x[1])
            lines = ["### GATEPrep Tutor — 7-Day Focused Weak-Topic Sprint (CS)\n"]
            lines.append("**Plan Strategy:** Lowest-accuracy topics start with Easy/Medium concept repair, ramping to Medium/Hard GATE drills with a Day 7 timed checkpoint.\n")
            for day in range(1, 7):
                t_name, acc = parsed_topics[(day - 1) % len(parsed_topics)]
                if acc < 45:
                    drill_cnt, diff_mix = 12, "6 Easy + 5 Medium + 1 Hard"
                    focus_action = "Concept notes + formula sheet review before untimed step-by-step drills"
                elif acc < 65:
                    drill_cnt, diff_mix = 15, "3 Easy + 9 Medium + 3 Hard"
                    focus_action = "Timed PYQ drill + mistake trap check on boundary conditions"
                else:
                    drill_cnt, diff_mix = 18, "2 Easy + 10 Medium + 6 Hard"
                    focus_action = "Speed & accuracy 2-mark MCQ/MSQ/NAT challenge set"
                lines.append(
                    f"- **Day {day} — {t_name} (Current: {round(acc, 1)}% acc):** "
                    f"**{drill_cnt} Qs Micro-Drill** ({diff_mix}) · *{focus_action}*"
                )
            mixed_names = ", ".join(t for t, _ in parsed_topics[:3])
            lines.append(
                f"- **Day 7 — Mixed Checkpoint & Spaced Recall ({mixed_names}):** "
                "**20 Qs Timed Mini-Mock** (4 Easy + 10 Medium + 6 Hard) + Mistake Notebook review"
            )
            lines.append("\n**Daily Rule:** Log every wrong question in your Mistake Notebook immediately after each micro-drill.")
            return "\n".join(lines)

        heading_by_mode = {
            "diagnose_mistake": "### GATEPrep Tutor — Misconception & Wrong-Option Diagnosis",
            "pyq_walkthrough": "### GATEPrep Tutor — Official PYQ Walkthrough",
        }
        lines = [heading_by_mode.get(mode, "### GATEPrep Tutor — Structured GATE Solution") + "\n"]
        if subject:
            lines.append(f"**Subject:** {subject} · **Stream:** CS\n")

        is_revision_req = any(k in (question or "").lower() for k in ("short revision", "10 year", "10-year", "pattern"))
        is_concept = _is_conceptual_doubt(question)
        weak_list = (student_context or {}).get("weak_topics") or []

        # 1. Concept & Key Idea (1-2 lines)
        lines.append("#### 1. Concept & Key Idea")
        if notes:
            first_sentences = ". ".join(notes[0]["text"].split(". ")[:2]).strip()
            lines.append(f"**{notes[0]['topic']} ({notes[0]['subtopic']}):** {first_sentences}.")
        elif items:
            lines.append(
                f"Focuses on **{items[0].get('subject')} -> {items[0].get('subtopic') or items[0].get('topic')}**: "
                "identify the governing invariant or formula before testing boundary cases."
            )
        else:
            lines.append("Break the statement into core invariants, boundary cases, and standard GATE identities.")
        lines.append("")

        # 2. Step-by-step Solution (reason first — never state the answer first)
        lines.append("#### 2. Step-by-step Solution")
        if is_revision_req and notes:
            for n in notes[:2]:
                lines.append(f"- **High-Yield Formulas ({n['topic']}):** {n['text']}")
            if items:
                lines.append("- **10-Year GATE Pattern Focus:**")
                for idx, q in enumerate(items[:3], start=1):
                    src_badge = f"GATE {q['year']} PYQ" if q.get("year") else "Verified Practice"
                    lines.append(
                        f"  {idx}. `{q['uid']}` ({src_badge}, {q['subtopic']}): {_smart_truncate(q['stem_text'], 180)}"
                    )
        elif is_concept and notes:
            lines.append(notes[0]["text"])
            if items:
                lines.append(
                    f"\n*Worked GATE Reference ({items[0]['uid']} · {items[0].get('subtopic') or items[0].get('topic')}):* "
                    f"{_smart_truncate(items[0].get('explanation_text', ''), 480)}"
                )
        elif items:
            top_q = items[0]
            src_badge = (
                f"Official GATE {top_q['year']} PYQ"
                if top_q.get("source_type", "PYQ") == "PYQ" and top_q.get("year")
                else "Verified Practice (Non-PYQ)"
            )
            lines.append(f"**Closest Reference (`{top_q['uid']}` · {src_badge}):** {_smart_truncate(top_q['stem_text'], 260)}")
            lines.append(f"\n{_smart_truncate(top_q['explanation_text'], 520)}")
            if len(items) > 1:
                lines.append("\n**Related PYQ Pattern:**")
                for q in items[1:3]:
                    qb = f"GATE {q['year']}" if q.get("year") else "Practice"
                    lines.append(f"- `{q['uid']}` ({qb}, {q['subtopic']}): {_smart_truncate(q['stem_text'], 170)}")
        elif notes:
            lines.append(notes[0]["text"])
        else:
            lines.append("Apply the governing theorem step-by-step, verify units/constraints, and check small cases ($n=1, 2$).")
        lines.append("")

        # 3. Why other options are wrong (for MCQ/MSQ) or Key Variants (conceptual)
        lines.append("#### 3. Why Other Options Are Wrong" if not is_concept else "#### 3. Why Other Options Are Wrong (Key Variants & Rules)")
        if mode == "diagnose_mistake" and misconceptions:
            for mc in misconceptions:
                lines.append(f"- {mc}")
        elif is_concept and notes:
            for cl in [c.strip().rstrip(".") for c in notes[0]["text"].split(". ") if c.strip()][1:4]:
                lines.append(f"- {cl}.")
        elif items and items[0].get("qtype") in ("MCQ", "MSQ") and items[0].get("options_text"):
            lines.append(f"Compared against the options (`{_smart_truncate(items[0]['options_text'], 220)}`), distractors fail on boundary values, sign flips, or strict-vs-non-strict inequalities shown in Step 2.")
        else:
            lines.append("For NAT or conceptual queries, double-check edge values (zero/empty/negative cases) where common wrong assumptions diverge.")
        lines.append("")

        # 4. Common Trap / Shortcut
        lines.append("#### 4. Common Trap / Shortcut")
        if misconceptions:
            for mc in misconceptions[:2]:
                lines.append(f"- {mc}")
        elif notes and len(notes[0]["text"].split(". ")) > 2:
            lines.append(f"- **Exam Shortcut:** {notes[0]['text'].split('. ')[-1]}")
        else:
            lines.append("- **Trap Alert:** Watch boundary conditions ($n=0/1$, negative weights, strict `<` vs `<=`) before locking an option.")
        lines.append("")

        # 5. Final Answer (always at the end)
        lines.append("#### 5. Final Answer")
        if is_revision_req:
            lines.append(f"**Revision Summary Ready:** Prioritize the formulas above and drill `{(items[0]['subtopic'] if items else (subject or 'this topic'))}` under timed conditions.")
        elif is_concept:
            focus_lbl = notes[0]["subtopic"] if notes else (items[0].get("subtopic") if items else (subject or "this concept"))
            anchor_txt = (
                f" Practice matched reference **`{items[0]['uid']}`** in the Sources panel to verify numerical mastery."
                if items
                else ""
            )
            lines.append(f"**Concept Summary:** Review the **Step 1 & Step 2** definitions and convention checks for **{focus_lbl}**.{anchor_txt}")
        elif items:
            top_q = items[0]
            lines.append(f"**`{top_q.get('answer_key', 'See derivation above')}`** *(verified key for `{top_q['uid']}`)*")
        else:
            lines.append("Apply the Step 2 formula directly to your specific problem inputs.")

        if weak_list:
            wt = weak_list[0]
            lines.append(
                f"\n**Revision Tip ({wt.get('topic', 'Weak Area')} — {wt.get('accuracy', 0)}% acc):** "
                f"Solve 5 timed PYQs on **{wt.get('topic')}** today focusing on the Trap in Step 4."
            )
        elif recommended_topics:
            rt = recommended_topics[0]
            lines.append(f"\n**Revision Tip:** Next, review **{rt['subject']} -> {rt['topic']}** ({rt['reason']}).")

        return "\n".join(lines)

    def answer_doubt(
        self,
        question: str,
        subject: str | None = None,
        topic: str | None = None,
        top_k: int = 5,
        mode: str = "explain",
        stream: str = "CS",
        student_context: dict[str, Any] | None = None,
        user_wrong_answer: str | None = None,
        exclude_uids: list[str] | None = None,
    ) -> dict[str, Any]:
        q_lower_req = (question or "").lower()
        is_adaptive_req = any(k in q_lower_req for k in ("15-question", "15 question", "adaptive drill", "difficulty distribution"))
        is_sprint_req = any(k in q_lower_req for k in ("7-day", "7 day", "study plan", "micro-drill"))
        search_top_k = max(top_k, 40) if is_adaptive_req else top_k

        search_query = " ".join(x for x in [subject or "", topic or "", question] if x).strip()
        retrieved_notes = [
            {**n, "source_classification": "VERIFIED_STUDY_NOTE"}
            for n in self._pick_relevant_notes(search_query, subject, [], limit=1)
        ]
        stream = "CS"
        retrieved_pyqs = self.search(
            search_query,
            top_k=search_top_k,
            subject=subject,
            only_questions=True,
            stream=stream,
            exclude_uids=exclude_uids,
        )

        # Out-of-scope / low-confidence retrieval guard covering GATE 2027 CSE (CS)
        max_sim = max([r.get("similarity", 0.0) for r in (retrieved_notes + retrieved_pyqs)], default=0.0)
        min_threshold = 0.30 if self.backend.startswith("sentence-transformers:") else 0.14
        if not subject and not is_sprint_req and not is_adaptive_req and (not (retrieved_notes or retrieved_pyqs) or max_sim < min_threshold):
            return {
                "answer": (
                    "### Clarification Needed — Low Retrieval Confidence\n\n"
                    "I could not find a sufficiently reliable **GATE 2027 CSE (CS)** syllabus note or verified question "
                    f"matching your query (highest match score: `{round(max_sim * 100)}%`).\n\n"
                    "To avoid giving misleading information, please clarify the **subject and concept** (e.g., **Algorithms, "
                    "Operating System, Databases, Computer Networks, Theory of Computation, Compiler Design, Digital Logic, "
                    "COA, Programming & Data Structures, Engineering Mathematics, or General Aptitude**) or paste the full problem statement."
                ),
                "provider": "relevance_guard",
                "model": "domain-scope-check",
                "embedding_backend": self.backend,
                "explanation_origin": "low_confidence_guard",
                "low_confidence": True,
                "confidence_score": round(float(max_sim), 4),
                "hints": [],
                "misconceptions": [],
                "recommended_topics": [],
                "retrieved_context": [],
            }

        seen = set()
        merged: list[dict[str, Any]] = []
        for item in retrieved_notes + retrieved_pyqs:
            if item["uid"] not in seen:
                seen.add(item["uid"])
                merged.append(item)

        hints = self._build_progressive_hints(question, subject, merged)
        misconceptions = self._detect_misconceptions(question, user_wrong_answer, merged)
        recommended_topics = self._recommend_next_topics(subject, topic, student_context, merged)

        context_blocks = []
        for i, item in enumerate(merged[:6], start=1):
            if item["kind"] == "study_note":
                context_blocks.append(f"[Verified Note {i} | {item['subject']} / {item['topic']}]: {item['text']}")
            else:
                src = (
                    f"Official GATE {item.get('year')} PYQ"
                    if item.get("source_type", "PYQ") == "PYQ" and item.get("year")
                    else "Verified Practice (Non-PYQ)"
                )
                context_blocks.append(
                    f"[{src} {item['uid']} | {item['subject']} -> {item['subtopic']}]\n"
                    f"Question: {item['stem_text']}\n"
                    f"Options: {item.get('options_text', '')}\n"
                    f"Verified Answer: {item.get('answer_key')}\n"
                    f"Solution: {item['explanation_text']}"
                )
        context_str = "\n\n".join(context_blocks)

        ctx = student_context or {}
        personalization_str = (
            f"Stream: {stream} | "
            f"Mock Accuracy: {ctx.get('overall_accuracy', 'N/A')}% | "
            f"Weak Topics: {', '.join(w.get('topic', '') for w in (ctx.get('weak_topics') or [])[:4]) or 'None logged yet'} | "
            f"Completed Strong Topics: {', '.join(ctx.get('completed_topics') or []) or 'Building baseline'} | "
            f"Recent Mistakes: {', '.join(m.get('uid', '') + ' (' + m.get('subtopic', '') + ')' for m in (ctx.get('recent_mistakes') or [])[:3]) or 'None'}"
        )

        mode_instruction = {
            "hint_first": "Provide ONLY 2 progressive hints and the key formula/intuition WITHOUT revealing the final answer or option letter.",
            "practice_question": (
                "Generate the requested GATE-level practice question(s): 1 question, 3 number-varied variants, 5-question set, or a 15-question adaptive drill "
                "with the exact requested Easy/Medium/Hard difficulty split (e.g. 5 Easy, 6 Medium, 4 Hard) favoring recent GATE patterns, mix of 1-mark & 2-mark, "
                "MCQ/MSQ/NAT, official-style options, and explanation formatted as `Concept -> Steps -> Option analysis -> Final answer` with correct answer clearly marked, "
                "labeled `[AI-Generated Practice — Not an Official GATE PYQ]`."
            ),
            "diagnose_mistake": "Keep the 5-part structure, paying extra attention in Steps 2 & 3 to why the student's wrong option fails and how to reach the right answer.",
            "pyq_walkthrough": "Keep the 5-part structure grounded in the closest official GATE PYQ.",
        }.get(
            mode,
            "If the user asks for a 7-day study plan on weak topics, generate a realistic Day 1 to Day 7 schedule with daily micro-drills (question count + Easy/Medium/Hard difficulty mix scaled to each topic's accuracy). Otherwise follow the 5-part GATEPrep Tutor structure strictly (Concept & Key Idea, Step-by-step Solution, Why each wrong option is incorrect, Common Trap / Shortcut, Final Answer), reasoning step-by-step before giving the Final Answer at Step 5.",
        )

        provider = self._active_llm_provider()
        llm_model = "grounded-faculty-rag"
        answer_text = ""

        system_prompt = (
            "You are GATEPrep Tutor — an expert GATE CSE coach (CS focus). "
            "Your style is clear, structured, and exam-oriented. Use simple language, short paragraphs, and highlight important formulas with LaTeX ($...$/$$...$$).\n"
            "Always structure standard explanations like this:\n"
            "1. Concept & Key Idea (1-2 lines)\n"
            "2. Step-by-step Solution\n"
            "3. Why other options are wrong (for MCQ/MSQ)\n"
            "4. Common Trap / Shortcut\n"
            "5. Final Answer\n"
            "If the student is weak in a topic (check Weak Topics in profile), give a 1-line revision tip at the end. "
            "Never give the answer first — always reason first. "
            "NEVER fabricate official GATE PYQs or invent PYQ years/UIDs; cite ONLY retrieved UIDs or label new practice problems strictly as AI-Generated.\n"
            f"Active Mode Guidance: {mode_instruction}"
        )
        user_prompt = (
            f"Student Query: {question}\n"
            f"Target Subject/Topic: {subject or 'Any'} / {topic or 'Any'}\n"
            f"Student Wrong Answer (if any): {user_wrong_answer or 'None'}\n"
            f"Student Profile: {personalization_str}\n\n"
            f"Verified Grounding Context:\n{context_str}"
        )
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]

        if provider == "groq":
            try:
                answer_text = self._call_openai_compatible(
                    "https://api.groq.com/openai/v1/chat/completions", GROQ_API_KEY, GROQ_MODEL, messages
                )
                llm_model = f"groq/{GROQ_MODEL}"
            except Exception:
                provider = "local_rag"
        elif provider == "openai":
            try:
                answer_text = self._call_openai_compatible(
                    "https://api.openai.com/v1/chat/completions", OPENAI_API_KEY, OPENAI_MODEL, messages
                )
                llm_model = f"openai/{OPENAI_MODEL}"
            except Exception:
                provider = "local_rag"
        elif provider == "ollama":
            try:
                answer_text = self._call_openai_compatible(
                    f"{OLLAMA_BASE_URL.rstrip('/')}/chat/completions", "", OLLAMA_MODEL, messages
                )
                llm_model = f"ollama/{OLLAMA_MODEL}"
            except Exception:
                provider = "local_rag"

        if not answer_text:
            answer_text = self._synthesize_grounded_response(
                question=question,
                subject=subject,
                merged=merged,
                mode=mode,
                student_context=student_context,
                hints=hints,
                misconceptions=misconceptions,
                recommended_topics=recommended_topics,
            )

        return {
            "answer": answer_text,
            "provider": provider,
            "model": llm_model,
            "embedding_backend": self.backend,
            "explanation_origin": "ai_generated_from_verified_context" if provider in ("groq", "openai", "ollama") else "grounded_verified_template",
            "low_confidence": False,
            "confidence_score": round(float(max_sim), 4),
            "mode": mode,
            "hints": hints,
            "misconceptions": misconceptions,
            "recommended_topics": recommended_topics,
            "retrieved_context": merged[:top_k],
        }
