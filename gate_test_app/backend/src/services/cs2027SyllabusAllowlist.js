/**
 * Explicit, independently defined official GATE 2027 Computer Science (CS) syllabus allowlist.
 *
 * Source of truth: Official GATE 2027 CS syllabus (CS-only; no DA).
 * Any subject, topic, or subtopic NOT explicitly listed here MUST default to disabled / ineligible
 * and MUST NOT automatically enter standard GATE 2027 CS practice, adaptive, or mock tests.
 */

export const OUT_OF_SYLLABUS_LA_SUBTOPICS = new Set([
  "Subspaces",
  "Span",
  "Basis and Dimension",
  "Vector Spaces",
  "Vector Spaces and Subspaces",
  "Basis",
  "Dimension",
]);

/**
 * Historical PYQs whose stem/options directly test Vector Spaces, Subspaces, Span, Basis, or Dimension
 * even though their original subject-bank subtopic tag was broader ("Matrices" / "System of linear equations").
 * Preserved in DB for historical/reference purposes; excluded from standard GATE 2027 CS tests.
 */
export const OUT_OF_SYLLABUS_LA_PYQ_UIDS = new Set([
  "2014_CS3|15", // 4-D subspaces of a 6-D vector space V; smallest dimension of intersection
  "2007_CS|27",  // Subspace X in R^3; spanning set / basis test
]);

/**
 * Historical PYQs whose stem tests Numerical Integration (Trapezoidal rule / Simpson's rule),
 * which is NOT part of the official GATE 2027 CS Calculus syllabus.
 * Preserved in DB for historical/reference purposes; excluded from standard GATE 2027 CS tests.
 */
export const OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS = new Set([
  "2008_CS|21",  // Numerical integration using trapezoidal rule
  "2013_CS|23",  // Integral computed using trapezoidal rule
  "2014_CS3|56", // Error property of trapezoidal rule approximation
  "2015_CS3|36", // Distance computed using Simpson's 1/3rd rule
]);

export const OFFICIAL_CS_2027_SYLLABUS = {
  "General Aptitude": {
    "General Aptitude": [
      "Verbal Ability",
      "English Grammar",
      "Reading Comprehension",
      "Quantitative Aptitude",
      "Numerical Ability",
      "Analytical Reasoning",
      "Logical Reasoning",
      "Spatial Aptitude",
    ],
  },
  "Engineering Mathematics": {
    "Discrete Mathematics": [
      "Propositional and first order logic",
      "Sets, relations, functions, partial orders and lattices",
      "Monoids, Groups",
      "Graphs: connectivity, matching, colouring",
      "Combinatorics: counting, recurrence relations, generating functions",
    ],
    "Linear Algebra": [
      "Matrices",
      "Determinants",
      "System of linear equations",
      "Eigenvalues and eigenvectors",
      "LU Decomposition",
    ],
    "Calculus": [
      "Limits, continuity and differentiability",
      "Maxima and minima",
      "Mean value theorem",
      "Integration",
    ],
    "Probability and Statistics": [
      "Random variables",
      "Uniform, normal, exponential, Poisson and binomial distributions",
      "Mean, median, mode and standard deviation",
      "Conditional probability and Bayes theorem",
    ],
  },
  "Digital Logic": {
    "Digital Logic": [
      "Boolean algebra and minimization (algebraic technique, Karnaugh map, tabular method)",
      "Design of combinational and sequential circuits",
      "Number representation and arithmetic (fixed and floating point)",
    ],
  },
  "Computer Organization and Architecture": {
    "Computer Organization and Architecture": [
      "Instruction set and addressing modes",
      "Design of arithmetic and logic unit (ALU)",
      "Design of control unit – hardwired and microprogrammed",
      "Instruction pipelining, pipeline hazards",
      "Memory interfacing and hierarchy: performance, cache memory mapping",
      "I/O interface (interrupt and DMA)",
    ],
  },
  "Programming and Data Structures": {
    "Programming and Data Structures": [
      "Programming in C",
      "Recursion",
      "Arrays, stacks, queues, linked lists",
      "Trees, binary search trees, binary heaps",
      "Graphs",
    ],
  },
  "Algorithms": {
    "Algorithms": [
      "Searching, sorting, hashing",
      "Asymptotic worst case time and space complexity",
      "Algorithm design techniques: greedy, dynamic programming and divide-and-conquer",
      "Graph traversals, minimum spanning trees, shortest paths",
    ],
  },
  "Theory of Computation": {
    "Theory of Computation": [
      "Regular expressions and finite automata",
      "Context-free grammars and push-down automata",
      "Regular and context-free languages, pumping lemma",
      "Turing machines and undecidability",
    ],
  },
  "Compiler Design": {
    "Compiler Design": [
      "Lexical analysis, parsing, syntax-directed translation",
      "Runtime environments",
      "Intermediate code generation",
      "Local optimisation",
      "Data flow analyses: constant propagation, liveness analysis, common sub expression elimination",
    ],
  },
  "Operating System": {
    "Operating System": [
      "System calls, processes, threads, inter-process communication",
      "Concurrency and synchronization",
      "Deadlock",
      "CPU and I/O scheduling",
      "Memory management and virtual memory",
      "File systems",
    ],
  },
  "Databases": {
    "Databases": [
      "ER-model",
      "Relational model: relational algebra, tuple calculus, SQL",
      "Integrity constraints, normal forms",
      "File organization, indexing (e.g., B and B+ trees)",
      "Transactions and concurrency control",
    ],
  },
  "Computer Networks": {
    "Computer Networks": [
      "Principles of Layering; Basics of switching (circuit, packet and virtual circuit) and performance metrics",
      "Data link layer: error detection, Medium Access Control, Ethernet",
      "Distance vector and link state routing",
      "IPv4 - Fragmentation, CIDR Notation, Network Address Translation",
      "TCP- flow control and congestion control, socket API",
      "DNS and HTTP",
    ],
  },
};

export function getOfficialCs2027SubjectNames() {
  return Object.keys(OFFICIAL_CS_2027_SYLLABUS);
}

export function isOfficialCs2027Subject(subject = "") {
  return Object.prototype.hasOwnProperty.call(OFFICIAL_CS_2027_SYLLABUS, String(subject || "").trim());
}

export function isOfficialCs2027Entry(subject = "", topic = "", subtopic = "") {
  const s = String(subject || "").trim();
  const t = String(topic || "").trim();
  const sb = String(subtopic || "").trim();
  if (!s || !t || !sb) return false;
  if (s === "Engineering Mathematics" && t === "Linear Algebra" && OUT_OF_SYLLABUS_LA_SUBTOPICS.has(sb)) {
    return false;
  }
  const topicsObj = OFFICIAL_CS_2027_SYLLABUS[s];
  if (!topicsObj) return false;
  const subtopicsList = topicsObj[t];
  if (!Array.isArray(subtopicsList)) return false;
  return subtopicsList.includes(sb);
}

export function isQuestionEligibleForCs2027(q) {
  if (!q) return false;
  if (q.uid && OUT_OF_SYLLABUS_LA_PYQ_UIDS.has(q.uid)) return false;
  if (q.uid && OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS.has(q.uid)) return false;
  return isOfficialCs2027Entry(q.subject, q.topic, q.subtopic);
}

export function getAllowlistedSubtopicTuples() {
  const tuples = [];
  for (const [subject, topicsObj] of Object.entries(OFFICIAL_CS_2027_SYLLABUS)) {
    for (const [topic, subtopics] of Object.entries(topicsObj)) {
      for (const subtopic of subtopics) {
        tuples.push({ subject, topic, subtopic });
      }
    }
  }
  return tuples;
}

/**
 * Returns explicit MongoDB allowlist clauses for enabled official CS 2027 (subject, topic, subtopic) tuples.
 * Unknown or newly discovered topics are excluded automatically.
 */
export function buildOfficialAllowlistQuery(config = null) {
  if (config?.subjects && Array.isArray(config.subjects) && config.subjects.length > 0) {
    const allowed = [];
    for (const s of config.subjects) {
      if (!s.enabled) continue;
      for (const t of s.topics || []) {
        if (!t.enabled) continue;
        for (const sb of t.subtopics || []) {
          if (!sb.enabled) continue;
          allowed.push({ subject: s.name, topic: t.name, subtopic: sb.name });
        }
      }
    }
    if (allowed.length === 0) {
      return { _id: { $exists: false } };
    }
    return { $or: allowed };
  }
  return { $or: getAllowlistedSubtopicTuples() };
}
