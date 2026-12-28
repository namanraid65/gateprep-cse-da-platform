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
    SKIP_HF_MODEL,
)

RAG_VECTORS_PATH = ARTIFACTS_DIR / "rag_vectors.npz"
RAG_META_PATH = ARTIFACTS_DIR / "rag_meta.json"
TFIDF_INDEX_PATH = ARTIFACTS_DIR / "tfidf_index.joblib"

# Concise high-yield GATE CSE study material notes indexed alongside the 1,985+ PYQs for RAG
STUDY_NOTES = [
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
]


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
        if last_dollar > limit // 2:
            cut = cut[:last_dollar]
    cut = re.sub(r"\\[a-zA-Z]*$", "", cut).rstrip()
    space_idx = cut.rfind(" ")
    if space_idx > limit // 2:
        cut = cut[:space_idx]
    return cut.strip() + "..."


def load_questions_corpus(questions_json: Path | None = None) -> list[dict[str, Any]]:
    """Load verified GATE CSE questions from MongoDB (if configured) or local questions_web.json."""
    docs: list[dict[str, Any]] = []
    if MONGODB_URI:
        try:
            from pymongo import MongoClient

            client = MongoClient(MONGODB_URI, serverSelectionTimeoutMS=3000)
            db = client["gateprep"]
            cursor = db["questions"].find(
                {"isValidated": True},
                {
                    "uid": 1,
                    "subject": 1,
                    "topic": 1,
                    "subtopic": 1,
                    "year": 1,
                    "qtype": 1,
                    "marks": 1,
                    "difficulty": 1,
                    "stemHtml": 1,
                    "answerKey": 1,
                    "explanationHtml": 1,
                },
            )
            for row in cursor:
                docs.append(
                    {
                        "uid": row.get("uid", ""),
                        "kind": "question",
                        "subject": row.get("subject", ""),
                        "topic": row.get("topic", ""),
                        "subtopic": row.get("subtopic", ""),
                        "year": row.get("year"),
                        "qtype": row.get("qtype", "MCQ"),
                        "marks": row.get("marks", 1),
                        "difficulty": row.get("difficulty", "Medium"),
                        "stem_text": _strip_html(row.get("stemHtml", "")),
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
                marks = 2 if row.get("marks") == 2 else 1
                qtype = row.get("qtype", "MCQ")
                diff = "Easy" if marks == 1 and qtype == "MCQ" else "Medium" if marks == 1 else "Hard"
                docs.append(
                    {
                        "uid": row.get("uid", ""),
                        "kind": "question",
                        "subject": row.get("subject", ""),
                        "topic": row.get("topic", ""),
                        "subtopic": row.get("subtopic", ""),
                        "year": row.get("year"),
                        "qtype": qtype,
                        "marks": marks,
                        "difficulty": diff,
                        "stem_text": _strip_html(row.get("stem_html", "")),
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
            "subject": q["subject"],
            "topic": q["topic"],
            "subtopic": q["subtopic"],
            "year": q.get("year"),
            "qtype": q.get("qtype"),
            "marks": q.get("marks"),
            "difficulty": q.get("difficulty"),
            "stem_text": snippet,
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
        "total_documents": len(all_records),
        "question_count": len(corpus_docs),
        "study_note_count": len(STUDY_NOTES),
        "records": all_records,
    }
    RAG_META_PATH.write_text(json.dumps(meta_payload, ensure_ascii=False), encoding="utf-8")
    return {
        "backend": backend_used,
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
        if not RAG_META_PATH.exists():
            build_rag_index()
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
    ) -> list[dict[str, Any]]:
        if not query.strip() or not self.records:
            return []

        if self.st_model is not None and self.vectors is not None:
            q_vec = self.st_model.encode(
                [query], normalize_embeddings=True, convert_to_numpy=True
            ).astype(np.float32)[0]
            scores = self.vectors @ q_vec
        else:
            vec = self.tfidf_bundle["vectorizer"].transform([query])
            scores = (self.tfidf_bundle["matrix"] @ vec.T).toarray().ravel()

        ranked_indices = np.argsort(-scores)
        results: list[dict[str, Any]] = []
        subj_filter = (subject or "").strip().lower()

        for idx in ranked_indices:
            rec = self.records[int(idx)]
            if only_questions and rec.get("kind") != "question":
                continue
            if subj_filter and rec.get("subject", "").lower() != subj_filter:
                continue
            sim = float(scores[int(idx)])
            results.append({**rec, "similarity": round(max(0.0, sim), 4)})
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

    def _synthesize_grounded_response(
        self, question: str, subject: str | None, retrieved: list[dict[str, Any]]
    ) -> str:
        notes = [r for r in retrieved if r.get("kind") == "study_note"]
        if not notes and subject:
            notes = [n for n in STUDY_NOTES if n["subject"].lower() == subject.lower()][:1]
        pyqs = [r for r in retrieved if r.get("kind") == "question"]

        lines = ["### Step-by-Step GATE CSE Guidance\n"]
        if subject:
            lines.append(f"**Focus Subject:** {subject}\n")

        sec = 1
        if notes:
            lines.append(f"#### {sec}. Core Concept & Formula Review")
            for n in notes[:2]:
                lines.append(f"- **{n['topic']} ({n['subtopic']}):** {n['text']}")
            lines.append("")
            sec += 1

        if pyqs:
            lines.append(f"#### {sec}. Relevant Official GATE PYQ Insights")
            for idx, q in enumerate(pyqs[:3], start=1):
                yr = f"GATE {q['year']}" if q.get("year") else "PYQ"
                lines.append(
                    f"**Reference {idx} (`{q['uid']}` · {yr} · {q['topic']} / {q['subtopic']}):**\n"
                    f"- *Problem:* {_smart_truncate(q['stem_text'], 280)}\n"
                    f"- *Official Answer:* `{q.get('answer_key', 'N/A')}`\n"
                    f"- *Key Explanation:* {_smart_truncate(q['explanation_text'], 380)}\n"
                )
            sec += 1
        else:
            lines.append(f"#### {sec}. Retrieval Notes\nNo direct PYQ match exceeded threshold; try including specific GATE topic keywords.\n")
            sec += 1

        lines.append(
            f"#### {sec}. Exam Tip\n"
            "Verify edge cases, units, and negative-marking risk (`-1/3` for 1M MCQ, `-2/3` for 2M MCQ, `0` for MSQ/NAT) "
            "using the cited PYQs on the right panel."
        )
        return "\n".join(lines)

    def answer_doubt(
        self,
        question: str,
        subject: str | None = None,
        topic: str | None = None,
        top_k: int = 5,
    ) -> dict[str, Any]:
        search_query = " ".join(x for x in [subject or "", topic or "", question] if x).strip()
        retrieved_notes = self.search(search_query, top_k=2, subject=subject, only_questions=False)
        retrieved_pyqs = self.search(search_query, top_k=top_k, subject=subject, only_questions=True)

        # Out-of-scope / non-GATE relevance guard: avoid forcing unrelated PYQs when cosine similarity is very low
        max_sim = max([r.get("similarity", 0.0) for r in (retrieved_notes + retrieved_pyqs)], default=0.0)
        min_threshold = 0.34 if self.backend.startswith("sentence-transformers:") else 0.08
        if not subject and max_sim < min_threshold:
            return {
                "answer": (
                    "### Out of GATE CSE Scope\n\n"
                    "Your query does not closely match any **GATE Computer Science & Engineering (CSE)** syllabus concept or PYQ "
                    f"(highest semantic match: `{round(max_sim * 100)}%`).\n\n"
                    "Please ask a GATE CSE topic question across **Algorithms, Data Structures, Operating Systems, DBMS, "
                    "Computer Networks, Digital Logic, COA, TOC, Compiler Design, Engineering Mathematics, or General Aptitude**."
                ),
                "provider": "relevance_guard",
                "model": "domain-scope-check",
                "embedding_backend": self.backend,
                "retrieved_context": [],
            }

        # Merge unique items preserving best similarity
        seen = set()
        merged: list[dict[str, Any]] = []
        for item in retrieved_notes + retrieved_pyqs:
            if item["uid"] not in seen:
                seen.add(item["uid"])
                merged.append(item)

        context_blocks = []
        for i, item in enumerate(merged[:6], start=1):
            if item["kind"] == "study_note":
                context_blocks.append(
                    f"[Study Note {i} | {item['subject']} / {item['topic']}]: {item['text']}"
                )
            else:
                context_blocks.append(
                    f"[PYQ {item['uid']} | GATE {item.get('year') or ''} | {item['subject']} -> {item['subtopic']}]\n"
                    f"Question: {item['stem_text']}\nAnswer: {item.get('answer_key')}\nSolution: {item['explanation_text']}"
                )
        context_str = "\n\n".join(context_blocks)

        provider = self._active_llm_provider()
        llm_model = "grounded-rag-synthesizer"
        answer_text = ""

        system_prompt = (
            "You are GATEPrep AI Tutor, an expert GATE Computer Science & Engineering mentor. "
            "Answer the student's question accurately, clearly, and step-by-step using LaTeX ($...$ / $$...$$) where helpful, "
            "grounding your reasoning in the retrieved official GATE CSE PYQs and syllabus notes provided. "
            "Cite retrieved PYQ UIDs when referencing them."
        )
        user_prompt = (
            f"Student Doubt: {question}\n"
            f"Preferred Subject/Topic: {subject or 'Any'} / {topic or 'Any'}\n\n"
            f"Retrieved Context:\n{context_str}"
        )
        messages = [
            {"role": "system", "content": system_prompt},
            {"role": "user", "content": user_prompt},
        ]

        if provider == "groq":
            try:
                answer_text = self._call_openai_compatible(
                    "https://api.groq.com/openai/v1/chat/completions",
                    GROQ_API_KEY,
                    GROQ_MODEL,
                    messages,
                )
                llm_model = f"groq/{GROQ_MODEL}"
            except Exception:
                provider = "local_rag"
        elif provider == "openai":
            try:
                answer_text = self._call_openai_compatible(
                    "https://api.openai.com/v1/chat/completions",
                    OPENAI_API_KEY,
                    OPENAI_MODEL,
                    messages,
                )
                llm_model = f"openai/{OPENAI_MODEL}"
            except Exception:
                provider = "local_rag"
        elif provider == "ollama":
            try:
                answer_text = self._call_openai_compatible(
                    f"{OLLAMA_BASE_URL.rstrip('/')}/chat/completions",
                    "",
                    OLLAMA_MODEL,
                    messages,
                )
                llm_model = f"ollama/{OLLAMA_MODEL}"
            except Exception:
                provider = "local_rag"

        if not answer_text:
            answer_text = self._synthesize_grounded_response(question, subject, merged)

        return {
            "answer": answer_text,
            "provider": provider,
            "model": llm_model,
            "embedding_backend": self.backend,
            "retrieved_context": merged[:top_k],
        }
