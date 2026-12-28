/**
 * Verified concise GATE CSE reference notes used for hybrid RAG retrieval
 * (shared concept store alongside MongoDB PYQs when Python ML service is offline or grounding LLMs).
 */
export const GATE_CS_STUDY_NOTES = [
  {
    uid: "NOTE|EM|LU",
    kind: "study_note",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "LU Decomposition",
    keywords: ["lu", "lu decomposition", "lu factorization", "doolittle", "crout", "lower triangular", "upper triangular", "forward substitution", "back substitution", "principal minor", "gaussian elimination"],
    concept:
      "LU Decomposition factors a square matrix $A$ into $A = LU$, where $L$ is a lower triangular matrix and $U$ is an upper triangular matrix. It is essentially Gaussian elimination recorded in matrix form so systems $Ax = b$ can be solved rapidly for multiple right-hand vectors $b$.",
    steps:
      "1. Write $A = LU$ with $L_{ij}=0$ ($j>i$) and $U_{ij}=0$ ($i>j$). Under **Doolittle's method**, set $L_{ii} = 1$; under **Crout's method**, set $U_{ii} = 1$.\n2. Equate entries of $LU$ with $A$ row-by-row (or column-by-column) to solve for $L$ and $U$ in $O(n^3)$ time.\n3. Example ($2\\times 2$): For $A = \\begin{bmatrix}2 & 2\\\\ 4 & 9\\end{bmatrix}$ using Crout ($U_{11}=U_{22}=1$): $l_{11}=2$, $l_{11}u_{12}=2 \\implies u_{12}=1$, $l_{21}=4$, and $l_{21}u_{12}+l_{22}=9 \\implies l_{22}=5$. Thus $L=\\begin{bmatrix}2&0\\\\4&5\\end{bmatrix}$, $U=\\begin{bmatrix}1&1\\\\0&1\\end{bmatrix}$.\n4. To solve $Ax = b$: rewrite as $L(Ux) = b$, solve $Ly = b$ by **forward substitution** in $O(n^2)$, then solve $Ux = y$ by **backward substitution** in $O(n^2)$.",
    variants:
      "- **Doolittle Form:** Unit lower triangular ($L_{ii} = 1$); multipliers from Gaussian elimination sit in $L$, and the row-echelon matrix is $U$.\n- **Crout Form:** Unit upper triangular ($U_{ii} = 1$).\n- **Pivoting ($PA = LU$):** Without row swaps, $A=LU$ exists iff all leading principal minors of $A$ are non-zero. With a permutation matrix $P$, every invertible (or general square) matrix has a $PA = LU$ factorization.\n- **Determinant Identity:** $\\det(A) = \\det(L)\\det(U) = \\left(\\prod L_{ii}\\right)\\left(\\prod U_{ii}\\right)$.",
    trap:
      "Always verify whether the problem fixes $L_{ii}=1$ (Doolittle) or $U_{ii}=1$ (Crout) before equating entries of $LU = A$; swapping them flips the diagonal values of $L$ and $U$.",
    text:
      "LU Decomposition factors square matrix A = LU (L lower triangular, U upper triangular). Doolittle fixes L_ii = 1; Crout fixes U_ii = 1. Existence without row swaps requires non-zero leading principal minors; with partial pivoting, PA = LU always exists. Solving Ax = b uses forward substitution Ly = b then back substitution Ux = y in O(n^2) after O(n^3) factorization; det(A) = prod(L_ii)*prod(U_ii).",
  },
  {
    uid: "NOTE|EM|LA",
    kind: "study_note",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "Rank, Eigenvalues, Subspaces & Systems",
    keywords: ["rank", "nullity", "eigenvalue", "eigenvector", "diagonalizable", "subspace", "span", "basis", "dimension", "determinant", "trace", "symmetric", "cayley"],
    concept:
      "Rank-Nullity relates matrix column dimension to solution space: $\\mathrm{rank}(A) + \\mathrm{nullity}(A) = n$. Eigenvalues $\\lambda$ satisfy $\\det(A - \\lambda I) = 0$, encoding matrix trace, determinant, and diagonalizability.",
    steps:
      "1. System $Ax = b$ is consistent iff $\\mathrm{rank}(A) = \\mathrm{rank}([A\\mid b])$; unique solution iff $\\mathrm{rank}(A) = n$.\n2. Subspace test: $W \\subseteq V$ is a subspace iff $\\mathbf{0} \\in W$ and $W$ is closed under addition and scalar multiplication. Grassmann's formula: $\\dim(U+V) = \\dim(U) + \\dim(V) - \\dim(U \\cap V)$.\n3. Eigenvalues: $\\sum \\lambda_i = \\mathrm{tr}(A)$ and $\\prod \\lambda_i = \\det(A)$.",
    variants:
      "- **Diagonalizability:** $A$ is diagonalizable iff algebraic multiplicity equals geometric multiplicity for every eigenvalue (guaranteed if all eigenvalues are distinct, or if $A$ is real symmetric).\n- **Real Symmetric Matrices:** All eigenvalues are real, and eigenvectors corresponding to distinct eigenvalues are orthogonal.",
    trap:
      "Zero in the set ($\\mathbf{0} \\in W$) is necessary but not sufficient for a subspace—also verify $u+v \\in W$ (e.g., union of two lines fails).",
    text:
      "Linear Algebra Quick Reference: Rank-Nullity rank(A) + nullity(A) = n. Ax = b consistent iff rank(A) = rank([A|b]). Eigenvalues: det(A - lambda I) = 0, sum = trace(A), product = det(A). Real symmetric matrices have real eigenvalues and orthogonal eigenvectors; diagonalizable iff AM = GM for every eigenvalue. Grassmann: dim(U+V) = dim(U)+dim(V)-dim(U intersect V).",
  },
  {
    uid: "NOTE|EM|DM",
    kind: "study_note",
    subject: "Engineering Mathematics",
    topic: "Discrete Mathematics",
    subtopic: "Logic, Graphs, Lattices & Combinatorics",
    keywords: ["logic", "tautology", "quantifier", "graph", "euler", "planar", "lattice", "poset", "hasse", "group", "recurrence", "combinatorics", "pigeonhole", "onto"],
    concept:
      "Discrete Mathematics in GATE CSE covers propositional/first-order logic equivalence, posets/lattices, groups, graph invariants ($\\sum \\deg(v) = 2|E|$), combinatorics, and linear recurrences.",
    steps:
      "1. Logic: Translate 'Every A is B' using $\\forall x (A(x) \\implies B(x))$ and 'Some A is B' using $\\exists x (A(x) \\land B(x))$.\n2. Graphs: Eulerian circuit exists iff connected & all vertices have even degree; planar connected graph satisfies $v - e + f = 2$ and $e \\le 3v - 6$.\n3. Poset & Lattice: A lattice requires unique GLB (meet) and LUB (join) for every pair; Boolean algebra requires distributive + complemented lattice ($2^k$ elements).",
    variants:
      "- **Onto Functions ($A$ of size $n$ to $B$ of size $m$):** $\\sum_{k=0}^{m} (-1)^k \\binom{m}{k}(m-k)^n$.\n- **Groups:** Lagrange's theorem says subgroup order $|H|$ divides $|G|$.",
    trap:
      "Never use conjunction inside $\\forall x (A(x) \\land B(x))$ unless claiming EVERY object in the universe has property $A$—universal statements restrict domain with $\\implies$.",
    text:
      "Discrete Mathematics Quick Reference: Handshaking sum(deg(v)) = 2|E|. Eulerian circuit iff connected + even degrees. Planar v - e + f = 2, e <= 3v - 6. Poset is Lattice iff every pair has GLB & LUB. Onto functions count via inclusion-exclusion sum (-1)^k C(m,k)(m-k)^n.",
  },
  {
    uid: "NOTE|EM|PROB",
    kind: "study_note",
    subject: "Engineering Mathematics",
    topic: "Probability and Statistics",
    subtopic: "Bayes Theorem, Random Variables & Distributions",
    keywords: ["probability", "bayes", "conditional", "variance", "expectation", "binomial", "poisson", "exponential", "normal", "uniform", "random variable"],
    concept:
      "Probability questions in GATE hinge on Bayes' theorem, linearity of expectation $E[aX+bY] = aE[X]+bE[Y]$ (holds without independence!), and standard distributions.",
    steps:
      "1. Conditional & Bayes: $P(A\\mid B) = P(A \\cap B)/P(B)$; $P(H_i\\mid E) = \\frac{P(E\\mid H_i)P(H_i)}{\\sum_j P(E\\mid H_j)P(H_j)}$.\n2. Moments: $\\mathrm{Var}(X) = E[X^2] - (E[X])^2$; for independent $X,Y$, $\\mathrm{Var}(aX+bY) = a^2\\mathrm{Var}(X) + b^2\\mathrm{Var}(Y)$.\n3. Standard Distributions: Binomial $B(n,p)$ ($\\mu=np, \\sigma^2=npq$); Poisson($\\lambda$) ($\\mu=\\sigma^2=\\lambda$); Exponential($\\lambda$) ($\\mu=1/\\lambda$, memoryless).",
    variants:
      "- **Indicator Random Variables:** Break complex counts into $X = \\sum I_i$ and apply linearity of expectation.\n- **Total Probability:** Partition sample space before computing conditional denominators.",
    trap:
      "While $E[X+Y] = E[X] + E[Y]$ always holds, $\\mathrm{Var}(X+Y) = \\mathrm{Var}(X)+\\mathrm{Var}(Y)$ holds ONLY when $\\mathrm{Cov}(X,Y) = 0$ (e.g., independent RVs).",
    text:
      "Probability Quick Reference: P(A|B) = P(A intersect B)/P(B). Bayes P(Hi|E) = P(E|Hi)P(Hi)/sum P(E|Hj)P(Hj). E[aX+bY] = aE[X]+bE[Y] always; Var(X) = E[X^2] - E[X]^2. Poisson mean=var=lambda; Exponential mean=1/lambda (memoryless).",
  },
  {
    uid: "NOTE|EM|CALC",
    kind: "study_note",
    subject: "Engineering Mathematics",
    topic: "Calculus",
    subtopic: "Limits, Continuity, Maxima/Minima & Integration",
    keywords: ["limit", "continuity", "differentiability", "maxima", "minima", "derivative", "integral", "mean value", "lagrange", "lhopital"],
    concept:
      "GATE Calculus focuses on indeterminate limits (L'Hopital / Taylor expansion), Rolle's & Mean Value Theorems, single-variable extrema, and definite integrals.",
    steps:
      "1. Limits: Simplify $0/0$ or $\\infty/\\infty$ with Taylor expansions or L'Hopital's rule; rewrite $1^\\infty$ as $\\exp(\\lim (f-1)g)$.\n2. Extrema on $[a,b]$: Test critical points ($f'(x)=0$ or undefined) AND endpoints $a, b$.\n3. Leibniz Rule: $\\frac{d}{dx}\\int_{a(x)}^{b(x)} f(t)\\,dt = f(b(x))b'(x) - f(a(x))a'(x)$.",
    variants:
      "- **Mean Value Theorem:** $f'(c) = \\frac{f(b)-f(a)}{b-a}$ for continuous $[a,b]$, differentiable $(a,b)$.",
    trap:
      "Differentiability implies continuity, NOT vice versa (check left/right derivatives at piecewise joints).",
    text:
      "Calculus Quick Reference: L'Hopital for 0/0, inf/inf; 1^inf -> exp(lim (f-1)g). Check endpoints + critical points for global extrema. Leibniz rule: d/dx int_{a(x)}^{b(x)} f(t)dt = f(b(x))b'(x) - f(a(x))a'(x).",
  },
  {
    uid: "NOTE|DL|COMB",
    kind: "study_note",
    subject: "Digital Logic",
    topic: "Combinational & Sequential Circuits",
    subtopic: "Boolean Algebra, K-Maps, Flip-Flops & IEEE-754",
    keywords: ["boolean", "k-map", "karnaugh", "minterm", "implicant", "mux", "multiplexer", "flip-flop", "jk", "counter", "ieee", "754", "2s complement", "arithmetic"],
    concept:
      "Digital Logic simplifies Boolean functions via K-maps/Quine-McCluskey, designs circuits with MUX/gates, analyzes flip-flop state transitions, and performs 2's complement / IEEE-754 arithmetic.",
    steps:
      "1. Boolean & K-Maps: Group $2^k$ adjacent minterms; Essential Prime Implicants (EPIs) cover at least one minterm uncovered by any other prime implicant.\n2. Flip-Flop Equations: $D: Q^+=D$; $T: Q^+=T\\oplus Q$; $JK: Q^+=J\\overline{Q}+\\overline{K}Q$; $SR: Q^+=S+\\overline{R}Q$ ($SR=0$).\n3. IEEE-754 Single Precision (32-bit): $1$ sign + $8$ biased exponent (bias $127$) + $23$ mantissa: $(-1)^s (1.M)\\times 2^{E-127}$.",
    variants:
      "- **2's Complement Range ($n$-bit):** $[-2^{n-1}, 2^{n-1}-1]$.\n- **Counters:** $n$-FF ripple counter max frequency depends on $n\\cdot t_{pd}$; synchronous counter delay is single FF + combinational gate delay.",
    trap:
      "Number of Boolean functions of $n$ variables is $2^{2^n}$, while self-dual functions number $2^{2^{n-1}}$.",
    text:
      "Digital Logic Quick Reference: n-var Boolean functions = 2^(2^n). Flip-flops: D Q+=D, T Q+=T xor Q, JK Q+=JQ'+K'Q, SR Q+=S+R'Q. IEEE 754 single: 1 sign + 8 exp (bias 127) + 23 mantissa. 2's complement range: [-2^(n-1), 2^(n-1)-1].",
  },
  {
    uid: "NOTE|COA|PIPE",
    kind: "study_note",
    subject: "Computer Organization and Architecture",
    topic: "Pipelining & Memory Hierarchy",
    subtopic: "Pipeline Hazards, Speedup, Cache Mapping & Virtual Memory",
    keywords: ["pipeline", "pipelining", "hazard", "raw", "war", "waw", "forwarding", "stall", "speedup", "cpi", "cache", "set associative", "tag", "offset", "hit", "miss", "emat", "dma", "interrupt"],
    concept:
      "Pipelining overlaps instruction execution with clock cycle $T_p = \\max(\\text{stage delays}) + \\text{latch overhead}$, while Cache/Memory hierarchy maps physical addresses into `[Tag | Index | Block Offset]`.",
    steps:
      "1. Pipeline Speedup: $S = \\frac{T_{\\text{non-pipe}}}{T_{\\text{pipe}}}$, and actual $\\mathrm{CPI} = 1 + \\text{stall cycles per instruction}$.\n2. Hazards: **RAW** (true data dependence), **WAR** (anti), **WAW** (output — eliminated by register renaming). Data forwarding removes load-use stalls down to $1$ cycle (or $0$ for ALU-ALU).\n3. Cache Address Split: $\\text{Offset} = \\log_2(\\text{block size})$, $\\text{Index} = \\log_2(\\text{sets})$, $\\text{Tag} = \\text{Addr bits} - \\text{Index} - \\text{Offset}$.",
    variants:
      "- **Set Associativity:** Direct-mapped ($1$-way), $k$-way set associative ($S = C/(k\\cdot B)$ sets), Fully associative ($1$ set, no Index bits).\n- **Write Policies:** Write-through vs Write-back (needs dirty bit per cache line).",
    trap:
      "Check whether cache size is data-only or total SRAM (which includes Tag + Valid + Dirty metadata bits) when calculating tag overhead!",
    text:
      "COA Quick Reference: Pipeline clock = max(stage)+latch; CPI = 1 + stalls/instr. Hazards: RAW (true), WAR/WAW (solved by renaming). Cache split [Tag|Index|Offset]: Offset=log2(block), Index=log2(sets). EMAT = T_hit + miss_rate * miss_penalty.",
  },
  {
    uid: "NOTE|PDS|DS",
    kind: "study_note",
    subject: "Programming and Data Structures",
    topic: "C, Trees, Heaps & Hashing",
    subtopic: "Pointers, Recursion, BST, AVL & Heaps",
    keywords: ["pointer", "c programming", "recursion", "static", "linked list", "stack", "queue", "tree", "bst", "avl", "heap", "heapify", "hash", "hashing", "collision", "traversal"],
    concept:
      "PDS tests C pointer arithmetic/static scoping, recurrence tracing in recursion, and tight structural & time bounds on BSTs, AVL trees, binary heaps, and hash tables.",
    steps:
      "1. C & Pointers: `static` variables have internal/block scope visibility but static storage duration; `*(a + i)` equals `a[i]` scaled by `sizeof(*a)`.\n2. Trees & Heaps: Full binary tree with $L$ leaves has $L-1$ internal nodes; $n$-node binary tree has $n+1$ NULL pointers. `Build-Heap` runs in $O(n)$ bottom-up.\n3. AVL Trees: Height-balanced ($|BF| \\le 1$); minimum nodes for height $h$ follows $N(h) = 1 + N(h-1) + N(h-2)$ (Fibonacci growth, $h \\le 1.44\\log_2 n$).",
    variants:
      "- **Hashing:** Separate chaining expected lookup $O(1 + \\alpha)$; linear probing suffers primary clustering when load factor $\\alpha \\to 1$.",
    trap:
      "In C, `sizeof(arr)` returns total byte size in the declaring scope, whereas inside a function parameter `int arr[]`, it decays to `sizeof(int*)`.",
    text:
      "PDS Quick Reference: C static keeps value across calls; array parameter decays to pointer. Binary tree n nodes -> n+1 NULL pointers; L leaves -> L-1 internal nodes. Build-Heap O(n), insert/extract O(log n). AVL min nodes N(h)=1+N(h-1)+N(h-2).",
  },
  {
    uid: "NOTE|ALGO|CORE",
    kind: "study_note",
    subject: "Algorithms",
    topic: "Asymptotics, Graph Algorithms & DP",
    subtopic: "Master Theorem, Shortest Paths, MST & NP-Completeness",
    keywords: ["asymptotic", "complexity", "master theorem", "quicksort", "mergesort", "binary search", "dynamic programming", "dp", "greedy", "dijkstra", "bellman", "floyd", "kruskal", "prim", "mst", "bfs", "dfs", "np-complete", "topological"],
    concept:
      "Algorithms centers on recurrence complexity (Master Theorem / Akra-Bazzi), greedy/DP optimality (MST, Dijkstra, LCS/Knapsack), graph traversals (DFS edge types), and NP-completeness reductions.",
    steps:
      "1. Master Theorem for $T(n) = aT(n/b) + f(n)$: Compare $f(n)$ against watershed $n^{\\log_b a}$.\n2. Shortest Paths: **Dijkstra** $O((V+E)\\log V)$ requires non-negative edge weights; **Bellman-Ford** $O(VE)$ handles negative weights and detects reachable negative cycles; **Floyd-Warshall** $O(V^3)$ computes all-pairs.\n3. MST: Cut & Cycle properties guarantee **Kruskal** & **Prim** optimality in $O(E\\log V)$; unique edge weights imply a unique MST.",
    variants:
      "- **DFS Edge Classification:** Undirected graphs have only Tree & Back edges (no Forward/Cross); DAG iff DFS has zero Back edges.\n- **NP-Completeness:** Problem $X \\in \\text{NPC}$ iff $X \\in \\text{NP}$ and some known $\\text{NPC}$ reduces to $X$ in poly-time ($L \\le_p X$).",
    trap:
      "Dijkstra can fail even WITHOUT a negative cycle if negative edges exist; only Bellman-Ford or DP on DAGs is safe with negative edge weights.",
    text:
      "Algorithms Quick Reference: Master Theorem compares f(n) vs n^(log_b a). Dijkstra O((V+E)log V) needs weights >= 0; Bellman-Ford O(VE) handles negative weights; Floyd-Warshall O(V^3). Kruskal/Prim MST O(E log V); distinct weights -> unique MST. NPC = in NP and NP-hard.",
  },
  {
    uid: "NOTE|TOC|AUTO",
    kind: "study_note",
    subject: "Theory of Computation",
    topic: "Automata, Grammars & Undecidability",
    subtopic: "Regular, CFL, Decidable & RE Languages",
    keywords: ["dfa", "nfa", "regular", "pumping lemma", "cfl", "cfg", "pda", "turing", "decidable", "undecidable", "rice", "halting", "closure", "myhill"],
    concept:
      "TOC classifies languages along the Chomsky Hierarchy (Regular $\\subset$ DCFL $\\subset$ CFL $\\subset$ CSL $\\subset$ Decidable $\\subset$ RE) and tests closure properties and Rice's Theorem for undecidability.",
    steps:
      "1. Closure Properties: **Regular** languages are closed under all Boolean ops + concatenation/star/reversal. **CFLs** are closed under union, concatenation, Kleene star, reversal, and intersection with Regular—NOT intersection or complement.\n2. Decidability: Emptiness & Equivalence are decidable for DFA and Regular grammars; for CFG, membership & emptiness are decidable, while equivalence/universality/ambiguity are UNDECIDABLE.\n3. Turing Machines & Rice's Theorem: Any non-trivial semantic property of the language recognized by a TM is undecidable.",
    variants:
      "- **RE vs co-RE:** $L$ is decidable iff both $L \\in \\text{RE}$ and $\\overline{L} \\in \\text{RE}$. $A_{TM}, HALT_{TM} \\in \\text{RE} \\setminus \\text{Decidable}$, so their complements are non-RE.",
    trap:
      "Wait before saying 'finite = decidable': EVERY finite language is Regular (and hence CFL and Decidable), even if defined via an undecidable trigger!",
    text:
      "TOC Quick Reference: Regular closed under union, intersect, complement, concat, star. CFL NOT closed under intersection or complement (only union, concat, star, reversal, intersect-with-Regular). CFG equivalence/ambiguity undecidable. Rice's Theorem: non-trivial semantic TM property undecidable. Decidable iff RE and co-RE.",
  },
  {
    uid: "NOTE|CD|PARSE",
    kind: "study_note",
    subject: "Compiler Design",
    topic: "Parsing, SDT & Optimization",
    subtopic: "LL(1), LR(0), SLR(1), LALR(1), CLR(1) & SDT",
    keywords: ["lexer", "lexical", "parser", "parsing", "ll(1)", "lr(0)", "slr", "lalr", "clr", "first", "follow", "sdt", "synthesized", "inherited", "three address", "ssa", "dead code"],
    concept:
      "Compiler Design focuses on top-down `LL(1)` vs bottom-up `LR` parser power hierarchy, `FIRST`/`FOLLOW` construction, Syntax-Directed Translation (S-attributed vs L-attributed), and SSA/TAC optimization.",
    steps:
      "1. `LL(1)`: Eliminate left recursion and apply left factoring; no FIRST/FIRST or FIRST/FOLLOW conflicts allowed.\n2. Bottom-Up Hierarchy: $\\text{LR}(0) \\subset \\text{SLR}(1) \\subset \\text{LALR}(1) \\subset \\text{CLR}(1)$.\n3. SDT: **S-attributed** uses only synthesized attributes (bottom-up LR); **L-attributed** allows synthesized + inherited attributes from left siblings/parent (top-down DFS).",
    variants:
      "- **LALR vs CLR:** Merging CLR(1) states with identical LR(0) cores can introduce **Reduce-Reduce** conflicts, never new Shift-Reduce conflicts.",
    trap:
      "Ambiguous grammars are NEVER `LL(k)` or `LR(k)` for any $k$, though operator-precedence disambiguation rules can parse them.",
    text:
      "Compiler Design Quick Reference: Left-recursive/unfactored grammar cannot be LL(1). Hierarchy: LR(0) subset SLR(1) subset LALR(1) subset CLR(1). LALR state merge can cause RR conflicts, never new SR conflicts. S-attributed = synthesized only; L-attributed = single left-to-right DFS.",
  },
  {
    uid: "NOTE|OS|CORE",
    kind: "study_note",
    subject: "Operating System",
    topic: "Scheduling, Synchronization & Virtual Memory",
    subtopic: "CPU Scheduling, Semaphores, Deadlocks & Paging",
    keywords: ["process", "thread", "fork", "scheduling", "sjf", "srtf", "round robin", "semaphore", "mutex", "deadlock", "banker", "paging", "tlb", "emat", "page fault", "belady", "lru", "thrashing", "disk"],
    concept:
      "Operating Systems in GATE combines CPU scheduling turnaround/waiting times, semaphore mutual exclusion, Banker's / Coffman deadlock bounds, and multi-level page-table TLB Effective Memory Access Time (EMAT).",
    steps:
      "1. Deadlock Minimum Resources: For $k$ processes each needing at most $m$ units of a resource, deadlock-free minimum is $k(m-1) + 1$.\n2. Multi-Level Paging & TLB EMAT: With $k$-level paging, a TLB miss needs $k$ page-table accesses + $1$ data access = $(k+1)$ memory accesses:\n$$\\mathrm{EMAT} = h(T_{\\text{TLB}} + T_{\\text{mem}}) + (1-h)(T_{\\text{TLB}} + (k+1)T_{\\text{mem}})$$\n3. Page Replacement: Optimal & LRU are stack algorithms (immune to Belady's anomaly); FIFO can suffer more page faults when given more frames.",
    variants:
      "- **Fork Tree:** $n$ sequential `fork()` calls yield $2^n$ total processes ($2^n - 1$ new children).\n- **Semaphores:** Binary mutex guards mutual exclusion; counting semaphore tracks $S$ available units.",
    trap:
      "For a 2-level page table miss when TLB lookup runs BEFORE memory lookup, memory accesses on miss = $2 + 1 = 3$ (not $2$!).",
    text:
      "OS Quick Reference: Min resources for no deadlock = k*(m-1)+1. k-level paging TLB EMAT = h*(TLB+mem) + (1-h)*(TLB+(k+1)*mem). Optimal & LRU never exhibit Belady's anomaly (FIFO does). n forks -> 2^n processes.",
  },
  {
    uid: "NOTE|DB|CORE",
    kind: "study_note",
    subject: "Databases",
    topic: "Normalization, SQL & Transactions",
    subtopic: "BCNF, 3NF, Relational Algebra, Serializability & B+ Trees",
    keywords: ["er", "relational algebra", "sql", "join", "functional dependency", "normalization", "1nf", "2nf", "3nf", "bcnf", "lossless", "dependency preserving", "transaction", "acid", "conflict serializable", "view serializable", "2pl", "b+ tree", "indexing"],
    concept:
      "DBMS in GATE tests lossless & dependency-preserving decompositions (3NF vs BCNF), SQL aggregation/`NULL` three-valued logic, precedence-graph conflict serializability, and B+ tree node fanout.",
    steps:
      "1. Normalization: A binary split $(R_1, R_2)$ is lossless iff $(R_1 \\cap R_2)^+$ contains a superkey of $R_1$ or $R_2$.\n2. 3NF vs BCNF: **3NF** always guarantees BOTH lossless join and dependency preservation; **BCNF** guarantees lossless join and eliminates all FD redundancy, but may lose dependency preservation.\n3. Concurrency Control: Schedule $S$ is **conflict serializable** iff its precedence graph is acyclic. Strict 2PL guarantees conflict serializability AND cascadelessness (no dirty reads).",
    variants:
      "- **B+ Trees:** Non-leaf order $p$: $p\\cdot P_{\\text{block}} + (p-1)\\cdot K \\le B$; Leaf stores record pointers + sibling pointer.\n- **SQL NULL:** `NULL = NULL` evaluates to `UNKNOWN`; `COUNT(*)` counts `NULL` rows whereas `COUNT(col)` skips `NULL`s.",
    trap:
      "SQL `NOT IN (subquery)` returns empty/zero rows if ANY row in the subquery returns `NULL` (prefer `NOT EXISTS`).",
    text:
      "DBMS Quick Reference: Lossless split (R1,R2) iff (R1 intersect R2) -> R1 or R2. BCNF always lossless but not always dep-preserving; 3NF always both. Conflict serializable iff precedence graph acyclic; Strict 2PL -> conflict serializable + cascadeless. SQL NOT IN fails if NULL inside subquery.",
  },
  {
    uid: "NOTE|CN|CORE",
    kind: "study_note",
    subject: "Computer Networks",
    topic: "Data Link, IPv4/CIDR & TCP Congestion",
    subtopic: "Sliding Window, CSMA/CD, CIDR Subnetting & TCP",
    keywords: ["osi", "tcp", "udp", "crc", "hamming", "stop and wait", "go back n", "selective repeat", "csma", "aloha", "ip", "cidr", "subnet", "routing", "distance vector", "link state", "congestion", "cwnd", "dns", "http", "rsa"],
    concept:
      "Computer Networks focuses on Data Link utilization ($a = T_p/T_t$), CSMA/CD collision detection condition ($T_t \\ge 2T_p$), CIDR IPv4 subnetting, and TCP slow-start/congestion-avoidance window dynamics.",
    steps:
      "1. Link Utilization: Stop-and-Wait $\\eta = \\frac{1}{1+2a}$; $k$-bit sequence numbers allow Go-Back-N max window $2^k - 1$ and Selective Repeat max window $2^{k-1}$.\n2. CIDR `/n`: Subnet has $2^{32-n}$ addresses ($2^{32-n} - 2$ usable host IPs). Aggregate contiguous subnets by matching common prefix bits.\n3. TCP Congestion Control: Slow Start doubles `cwnd` every RTT up to `ssthresh`, then linear $+1\\text{ MSS}$ per RTT. Timeout resets `cwnd = 1 MSS` (`ssthresh = cwnd/2`); 3 duplicate ACKs halves `cwnd` (Fast Recovery).",
    variants:
      "- **CSMA/CD:** Minimum frame size $L_{\\min} = \\text{Bandwidth} \\times 2 T_{\\text{prop}}$.",
    trap:
      "Never confuse Go-Back-N ($2^k - 1$) with Selective Repeat ($2^{k-1}$): Selective Repeat uses half the sequence space so receiver windows don't overlap!",
    text:
      "CN Quick Reference: Stop-and-Wait eff = 1/(1+2a). GBN max window = 2^k - 1; SR max window = 2^(k-1). CSMA/CD needs T_trans >= 2*T_prop. CIDR /n -> 2^(32-n) total, -2 usable hosts. TCP Slow Start exponential until ssthresh, then +1 MSS/RTT.",
  },
];
