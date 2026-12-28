/**
 * Curated practice questions for Linear Algebra:
 * - LU Decomposition: ELIGIBLE for GATE 2027 CS (`csSyllabusEligible: true`, `streams: ["CS"]`).
 * - Subspaces, Span, Basis and Dimension: PRESERVED for historical/reference use ONLY;
 *   excluded from standard GATE 2027 CS syllabus (`csSyllabusEligible: false`, `streams: []`).
 * Tagged strictly as sourceType: "MANUAL_VERIFIED" (NEVER presented as GATE PYQs).
 */

const LA_OOS_NOTE =
  "Out of GATE 2027 CS syllabus (vector spaces, subspaces, span, basis, dimension). Preserved for historical/reference use only.";

export const CURATED_QUESTIONS = [
  {
    uid: "CURATED|LA|SUB|01",
    streams: [],
    csSyllabusEligible: false,
    eligibilityNote: LA_OOS_NOTE,
    sourceType: "MANUAL_VERIFIED",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "Subspaces",
    difficulty: "Easy",
    qtype: "MCQ",
    marks: 1,
    stemHtml: "<p>Which one of the following subsets of $$\\mathbb{R}^3$$ is <strong>NOT</strong> a subspace of $$\\mathbb{R}^3$$ over $$\\mathbb{R}$$?</p>",
    options: {
      A: { html: "$$W_1 = \\{(x, y, z) \\in \\mathbb{R}^3 : 2x - 3y + z = 0\\}$$", img: null },
      B: { html: "$$W_2 = \\{(x, y, z) \\in \\mathbb{R}^3 : x = 2t,\\ y = -t,\\ z = 5t,\\ t \\in \\mathbb{R}\\}$$", img: null },
      C: { html: "$$W_3 = \\{(x, y, z) \\in \\mathbb{R}^3 : x + y + z = 1\\}$$", img: null },
      D: { html: "$$W_4 = \\{(x, y, z) \\in \\mathbb{R}^3 : x = y \\text{ and } z = 0\\}$$", img: null },
    },
    answerKey: "C",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section">
    <div class="exp-label">Concept &amp; Key Idea</div>
    <p>A non-empty subset $W \\subseteq V$ is a subspace of $V$ over $\\mathbb{R}$ if and only if it is closed under vector addition and scalar multiplication. In particular, setting the scalar to $0$ requires the zero vector $\\mathbf{0} = (0, 0, 0)$ to belong to $W$.</p>
  </div>
  <div class="exp-section">
    <div class="exp-label">Step-by-Step Solution</div>
    <ol class="exp-steps">
      <li><strong>Step 1 — Apply the zero-vector test:</strong> Test whether $(0, 0, 0)$ satisfies the defining condition of each candidate set.</li>
      <li><strong>Step 2 — Check $W_3$:</strong> Substituting $(x, y, z) = (0, 0, 0)$ into $x + y + z = 1$ gives $0 + 0 + 0 = 0 \\neq 1$. Thus $(0, 0, 0) \\notin W_3$, immediately disqualifying $W_3$ from being a subspace (it is an affine hyperplane shifted away from the origin).</li>
      <li><strong>Step 3 — Verify closure of the remaining sets:</strong> $W_1$ and $W_4$ are solution spaces (null spaces) of homogeneous linear equations $A\\mathbf{x} = \\mathbf{0}$, and $W_2 = \\mathrm{span}\\{(2, -1, 5)\\}$ is the span of a single vector; all three automatically form subspaces of $\\mathbb{R}^3$.</li>
    </ol>
  </div>
  <div class="exp-section">
    <div class="exp-label">Option-by-Option Analysis</div>
    <ul class="exp-options">
      <li><strong>(A) Incorrect (it IS a subspace):</strong> $W_1 = \\ker\\begin{bmatrix}2 & -3 & 1\\end{bmatrix}$ is a plane passing through the origin, closed under addition and scaling.</li>
      <li><strong>(B) Incorrect (it IS a subspace):</strong> $W_2 = \\{t(2, -1, 5) : t \\in \\mathbb{R}\\}$ is a 1D line through the origin.</li>
      <li><strong>(C) Correct (NOT a subspace):</strong> $W_3$ does not contain $(0, 0, 0)$ and is not closed under addition or scalar multiplication.</li>
      <li><strong>(D) Incorrect (it IS a subspace):</strong> If $(x_1, y_1, 0), (x_2, y_2, 0) \\in W_4$, then $x_1 = y_1, x_2 = y_2 \\implies \\alpha(x_1, y_1, 0) + \\beta(x_2, y_2, 0)$ also has equal first two coordinates and third coordinate $0$.</li>
    </ul>
  </div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> Option (C). Always check $(0,0,0) \\in W$ first—it eliminates affine subspaces immediately.</div>
</div>`,
  },
  {
    uid: "CURATED|LA|SUB|02",
    streams: [],
    csSyllabusEligible: false,
    eligibilityNote: LA_OOS_NOTE,
    sourceType: "MANUAL_VERIFIED",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "Subspaces",
    difficulty: "Medium",
    qtype: "MSQ",
    marks: 2,
    stemHtml: "<p>Let $U$ and $V$ be two subspaces of a finite-dimensional vector space $W$. Which of the following statements is/are ALWAYS true?</p>",
    options: {
      A: { html: "$U \\cap V$ is a subspace of $W$.", img: null },
      B: { html: "$U \\cup V$ is always a subspace of $W$.", img: null },
      C: { html: "$U + V = \\{u + v : u \\in U, v \\in V\\}$ is a subspace of $W$.", img: null },
      D: { html: "$\\dim(U + V) = \\dim(U) + \\dim(V) - \\dim(U \\cap V)$.", img: null },
    },
    answerKey: "A; C; D",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section">
    <div class="exp-label">Concept &amp; Key Idea</div>
    <p>Operations on subspaces behave very differently for intersection/sum versus set union. For finite-dimensional subspaces $U$ and $V$, Grassmann's dimension formula relates $\\dim(U + V)$ and $\\dim(U \\cap V)$.</p>
  </div>
  <div class="exp-section">
    <div class="exp-label">Step-by-Step Solution</div>
    <ol class="exp-steps">
      <li><strong>Step 1 — Check $U \\cap V$:</strong> Since $\\mathbf{0} \\in U$ and $\\mathbf{0} \\in V$, $\\mathbf{0} \\in U \\cap V$. For any $x, y \\in U \\cap V$ and scalars $\\alpha, \\beta$, closure in both $U$ and $V$ implies $\\alpha x + \\beta y \\in U \\cap V$.</li>
      <li><strong>Step 2 — Check $U + V$:</strong> For $(u_1 + v_1), (u_2 + v_2) \\in U + V$, $\\alpha(u_1 + v_1) + \\beta(u_2 + v_2) = (\\alpha u_1 + \\beta u_2) + (\\alpha v_1 + \\beta v_2) \\in U + V$ because $U$ and $V$ are subspaces.</li>
      <li><strong>Step 3 — Test $U \\cup V$ with a counterexample:</strong> In $\\mathbb{R}^2$, take $U = \\mathrm{span}\\{(1,0)\\}$ and $V = \\mathrm{span}\\{(0,1)\\}$. Both $(1,0)$ and $(0,1)$ lie in $U \\cup V$, yet $(1,0) + (0,1) = (1,1) \\notin U \\cup V$.</li>
      <li><strong>Step 4 — Verify Grassmann's identity:</strong> Extending a basis of $U \\cap V$ separately to bases of $U$ and $V$ gives a basis of $U + V$ of size $\\dim(U) + \\dim(V) - \\dim(U \\cap V)$.</li>
    </ol>
  </div>
  <div class="exp-section">
    <div class="exp-label">Option-by-Option Analysis</div>
    <ul class="exp-options">
      <li><strong>(A) Correct:</strong> Arbitrary intersections of subspaces are always subspaces.</li>
      <li><strong>(B) Incorrect:</strong> $U \\cup V$ is a subspace if and only if $U \\subseteq V$ or $V \\subseteq U$.</li>
      <li><strong>(C) Correct:</strong> The sum $U + V$ is the smallest subspace containing both $U$ and $V$.</li>
      <li><strong>(D) Correct:</strong> This is Grassmann's formula, valid for any two finite-dimensional subspaces.</li>
    </ul>
  </div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> Options (A), (C), (D). Remember: intersection and sum preserve subspaces, union generally does not.</div>
</div>`,
  },
  {
    uid: "CURATED|LA|SPAN|01",
    streams: [],
    csSyllabusEligible: false,
    eligibilityNote: LA_OOS_NOTE,
    sourceType: "MANUAL_VERIFIED",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "Span",
    difficulty: "Medium",
    qtype: "NAT",
    marks: 2,
    stemHtml: "<p>Consider vectors $v_1 = (1, 2, 1)^T$, $v_2 = (2, 4, 2)^T$, $v_3 = (1, 0, -1)^T$, and $v_4 = (0, 2, 2)^T$ in $\\mathbb{R}^3$. The dimension of $\\mathrm{span}\\{v_1, v_2, v_3, v_4\\}$ is _____.</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "2",
    natMin: 2,
    natMax: 2,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section">
    <div class="exp-label">Concept &amp; Key Idea</div>
    <p>The dimension of $\\mathrm{span}\\{v_1, v_2, v_3, v_4\\}$ equals the maximum number of linearly independent vectors in the set, i.e., the rank of the matrix $A = [v_1 \\mid v_2 \\mid v_3 \\mid v_4]$.</p>
  </div>
  <div class="exp-section">
    <div class="exp-label">Step-by-Step Solution</div>
    <ol class="exp-steps">
      <li><strong>Step 1 — Inspect linear dependencies directly:</strong> Notice $v_2 = (2, 4, 2)^T = 2(1, 2, 1)^T = 2v_1$, so $v_2$ is redundant.</li>
      <li><strong>Step 2 — Check $v_4$:</strong> Compute $v_1 - v_3 = (1, 2, 1)^T - (1, 0, -1)^T = (0, 2, 2)^T = v_4$. Thus $v_4$ is also a linear combination of $v_1$ and $v_3$.</li>
      <li><strong>Step 3 — Confirm independence via row reduction:</strong> Form the matrix with columns $v_1, v_3$: $\\begin{bmatrix} 1 & 1 \\\\ 2 & 0 \\\\ 1 & -1 \\end{bmatrix}$. Its top $2 \\times 2$ minor has determinant $(1)(0) - (1)(2) = -2 \\neq 0$, confirming $\\mathrm{rank} = 2$.</li>
    </ol>
  </div>
  <div class="exp-section">
    <div class="exp-label">Answer Verification &amp; Common Pitfalls</div>
    <ul class="exp-options">
      <li><strong>Sanity check:</strong> Even though there are 4 vectors in $\\mathbb{R}^3$, two are exact combinations of $\\{v_1, v_3\\}$, so the dimension cannot be $3$ or $4$.</li>
      <li><strong>Common pitfall:</strong> Assuming $3+$ non-zero vectors in $\\mathbb{R}^3$ always span all of $\\mathbb{R}^3$ without checking linear relations.</li>
    </ul>
  </div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 2 (exact integer).</div>
</div>`,
  },
  {
    uid: "CURATED|LA|SPAN|02",
    streams: [],
    csSyllabusEligible: false,
    eligibilityNote: LA_OOS_NOTE,
    sourceType: "MANUAL_VERIFIED",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "Span",
    difficulty: "Hard",
    qtype: "MCQ",
    marks: 2,
    stemHtml: "<p>For what value of $k$ does the vector $b = (1, 3, k)^T$ belong to $\\mathrm{span}\\{(1, 2, 1)^T, (2, 5, 3)^T\\}$?</p>",
    options: {
      A: { html: "$k = 1$", img: null },
      B: { html: "$k = 2$", img: null },
      C: { html: "$k = 3$", img: null },
      D: { html: "$k = 4$", img: null },
    },
    answerKey: "B",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section">
    <div class="exp-label">Concept &amp; Key Idea</div>
    <p>A vector $b$ lies in $\\mathrm{span}\\{u_1, u_2\\}$ if and only if there exist scalars $c_1, c_2 \\in \\mathbb{R}$ satisfying the vector equation $c_1 u_1 + c_2 u_2 = b$ (equivalently, the system $[u_1 \\mid u_2 \\mid b]$ is consistent).</p>
  </div>
  <div class="exp-section">
    <div class="exp-label">Step-by-Step Solution</div>
    <ol class="exp-steps">
      <li><strong>Step 1 — Write component equations:</strong> From $c_1(1, 2, 1)^T + c_2(2, 5, 3)^T = (1, 3, k)^T$, we obtain:
        <br>(1) $c_1 + 2c_2 = 1$
        <br>(2) $2c_1 + 5c_2 = 3$
        <br>(3) $c_1 + 3c_2 = k$</li>
      <li><strong>Step 2 — Solve equations (1) and (2):</strong> Subtract $2 \\times (1)$ from $(2)$: $(2c_1 + 5c_2) - (2c_1 + 4c_2) = 3 - 2 \\implies c_2 = 1$.</li>
      <li><strong>Step 3 — Back-substitute for $c_1$ and $k$:</strong> From (1), $c_1 = 1 - 2(1) = -1$. Substituting into (3) gives $k = c_1 + 3c_2 = -1 + 3(1) = 2$.</li>
    </ol>
  </div>
  <div class="exp-section">
    <div class="exp-label">Option-by-Option Analysis</div>
    <ul class="exp-options">
      <li><strong>(A) Incorrect ($k = 1$):</strong> Makes the third row inconsistent ($-1 + 3 = 2 \\neq 1$).</li>
      <li><strong>(B) Correct ($k = 2$):</strong> Unique solution $(c_1, c_2) = (-1, 1)$ satisfies all three coordinates: $-1(1,2,1)^T + 1(2,5,3)^T = (1,3,2)^T$.</li>
      <li><strong>(C) Incorrect ($k = 3$):</strong> Violates consistency of the $3 \\times 2$ system.</li>
      <li><strong>(D) Incorrect ($k = 4$):</strong> Violates consistency of the $3 \\times 2$ system.</li>
    </ul>
  </div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> Option (B), $k = 2$.</div>
</div>`,
  },
  {
    uid: "CURATED|LA|BASIS|01",
    streams: [],
    csSyllabusEligible: false,
    eligibilityNote: LA_OOS_NOTE,
    sourceType: "MANUAL_VERIFIED",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "Basis and Dimension",
    difficulty: "Easy",
    qtype: "NAT",
    marks: 1,
    stemHtml: "<p>Let $V$ be the vector space of all $3 \\times 3$ real symmetric matrices over $\\mathbb{R}$. What is the dimension of $V$?</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "6",
    natMin: 6,
    natMax: 6,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section">
    <div class="exp-label">Concept &amp; Key Idea</div>
    <p>The dimension of a finite-dimensional vector space equals the minimum number of independent real parameters needed to uniquely specify an arbitrary element of the space.</p>
  </div>
  <div class="exp-section">
    <div class="exp-label">Step-by-Step Solution</div>
    <ol class="exp-steps">
      <li><strong>Step 1 — Write a general $3 \\times 3$ symmetric matrix ($A^T = A$):</strong>
        $$A = \\begin{bmatrix} a & b & c \\\\ b & d & e \\\\ c & e & f \\end{bmatrix}$$</li>
      <li><strong>Step 2 — Count independent entries:</strong> Once the $3$ diagonal entries $(a, d, f)$ and the $3$ strictly upper-triangular entries $(b, c, e)$ are chosen freely from $\\mathbb{R}$, the lower-triangular entries are fixed.</li>
      <li><strong>Step 3 — Apply general formula:</strong> For any $n \\times n$ real symmetric matrix space, $\\dim = \\frac{n(n+1)}{2}$. With $n = 3$, $\\dim(V) = \\frac{3 \\times 4}{2} = 6$.</li>
    </ol>
  </div>
  <div class="exp-section">
    <div class="exp-label">Answer Verification &amp; Common Pitfalls</div>
    <ul class="exp-options">
      <li><strong>Comparison check:</strong> Full $3 \\times 3$ matrices have dimension $9$; skew-symmetric $3 \\times 3$ matrices ($A^T = -A$) have diagonal $0$, giving dimension $\\frac{3(2)}{2} = 3$. Note $6 + 3 = 9$.</li>
      <li><strong>Pitfall:</strong> Confusing symmetric dimension $\\frac{n(n+1)}{2}$ with skew-symmetric dimension $\\frac{n(n-1)}{2}$.</li>
    </ul>
  </div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 6.</div>
</div>`,
  },
  {
    uid: "CURATED|LA|BASIS|02",
    streams: [],
    csSyllabusEligible: false,
    eligibilityNote: LA_OOS_NOTE,
    sourceType: "MANUAL_VERIFIED",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "Basis and Dimension",
    difficulty: "Medium",
    qtype: "NAT",
    marks: 2,
    stemHtml: "<p>Consider the subspace $S = \\{(x_1, x_2, x_3, x_4, x_5) \\in \\mathbb{R}^5 : x_1 + x_2 - x_3 = 0,\\ x_3 + 2x_4 + x_5 = 0\\}$. The dimension of $S$ is _____.</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "3",
    natMin: 3,
    natMax: 3,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section">
    <div class="exp-label">Concept &amp; Key Idea</div>
    <p>By the Rank-Nullity Theorem, the solution space of a homogeneous linear system $A\\mathbf{x} = \\mathbf{0}$ with $n$ variables has dimension $\\dim(\\ker A) = n - \\mathrm{rank}(A)$.</p>
  </div>
  <div class="exp-section">
    <div class="exp-label">Step-by-Step Solution</div>
    <ol class="exp-steps">
      <li><strong>Step 1 — Form the coefficient matrix $A$:</strong>
        $$A = \\begin{bmatrix} 1 & 1 & -1 & 0 & 0 \\\\ 0 & 0 & 1 & 2 & 1 \\end{bmatrix}$$</li>
      <li><strong>Step 2 — Determine $\\mathrm{rank}(A)$:</strong> Matrix $A$ is already in row-echelon form with pivots in column 1 and column 3, so both rows are linearly independent and $\\mathrm{rank}(A) = 2$.</li>
      <li><strong>Step 3 — Compute nullity (number of free variables):</strong> Out of $n = 5$ coordinates, $2$ are pivot variables and $5 - 2 = 3$ are free parameters ($x_2, x_4, x_5$). Hence $\\dim(S) = 3$.</li>
    </ol>
  </div>
  <div class="exp-section">
    <div class="exp-label">Answer Verification &amp; Common Pitfalls</div>
    <ul class="exp-options">
      <li><strong>Explicit basis check:</strong> Setting $(x_2, x_4, x_5)$ to $(1,0,0), (0,1,0), (0,0,1)$ yields 3 linearly independent basis vectors: $(-1,1,0,0,0)^T$, $(-2,0,-2,1,0)^T$, and $(-1,0,-1,0,1)^T$.</li>
      <li><strong>Common pitfall:</strong> Subtracting total equations without checking whether the equations are linearly independent.</li>
    </ul>
  </div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 3.</div>
</div>`,
  },
  {
    uid: "CURATED|LA|LU|01",
    streams: ["CS"],
    csSyllabusEligible: true,
    eligibilityNote: "In official GATE 2027 CS Linear Algebra syllabus (LU Decomposition).",
    sourceType: "MANUAL_VERIFIED",
    subject: "Engineering Mathematics",
    topic: "Linear Algebra",
    subtopic: "LU Decomposition",
    difficulty: "Medium",
    qtype: "NAT",
    marks: 2,
    stemHtml: "<p>Let $A = \\begin{bmatrix} 2 & 4 \\\\ 6 & 17 \\end{bmatrix}$ be factorized as $A = LU$, where $L$ is a lower-triangular matrix with $1$'s on its main diagonal and $U$ is upper-triangular. The value of $U_{22}$ is _____.</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "5",
    natMin: 5,
    natMax: 5,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section">
    <div class="exp-label">Concept &amp; Key Idea</div>
    <p>In Doolittle's $LU$ factorization, $L$ is unit lower-triangular ($L_{ii} = 1$) and $U$ is upper-triangular obtained directly from Gaussian elimination without row exchanges ($A = LU$).</p>
  </div>
  <div class="exp-section">
    <div class="exp-label">Step-by-Step Solution</div>
    <ol class="exp-steps">
      <li><strong>Step 1 — Write $LU$ symbolically:</strong>
        $$\\begin{bmatrix} 1 & 0 \\\\ l_{21} & 1 \\end{bmatrix} \\begin{bmatrix} u_{11} & u_{12} \\\\ 0 & u_{22} \\end{bmatrix} = \\begin{bmatrix} u_{11} & u_{12} \\\\ l_{21}u_{11} & l_{21}u_{12} + u_{22} \\end{bmatrix} = \\begin{bmatrix} 2 & 4 \\\\ 6 & 17 \\end{bmatrix}$$</li>
      <li><strong>Step 2 — Match row 1 entries:</strong> $u_{11} = 2$ and $u_{12} = 4$.</li>
      <li><strong>Step 3 — Solve for multiplier $l_{21}$:</strong> $l_{21} u_{11} = 6 \\implies 2 l_{21} = 6 \\implies l_{21} = 3$.</li>
      <li><strong>Step 4 — Solve for $u_{22}$:</strong> $l_{21} u_{12} + u_{22} = 17 \\implies 3(4) + u_{22} = 17 \\implies u_{22} = 17 - 12 = 5$.</li>
    </ol>
  </div>
  <div class="exp-section">
    <div class="exp-label">Answer Verification &amp; Common Pitfalls</div>
    <ul class="exp-options">
      <li><strong>Product check:</strong> $\\begin{bmatrix}1 & 0 \\\\ 3 & 1\\end{bmatrix}\\begin{bmatrix}2 & 4 \\\\ 0 & 5\\end{bmatrix} = \\begin{bmatrix}2 & 4 \\\\ 6 & 17\\end{bmatrix}$ and $\\det(A) = 2(17) - 4(6) = 10 = u_{11}u_{22} = 2 \\times 5$.</li>
      <li><strong>Pitfall:</strong> Confusing Doolittle ($L_{ii}=1$) with Crout ($U_{ii}=1$).</li>
    </ul>
  </div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 5.</div>
</div>`,
  },
];
