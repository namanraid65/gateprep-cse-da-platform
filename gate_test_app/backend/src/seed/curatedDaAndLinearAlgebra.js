/**
 * Curated, independently verified practice questions covering:
 * 1) Shared Linear Algebra subtopics (Subspaces, Span, Basis and Dimension, LU Decomposition) -> CS & DA
 * 2) Core GATE DA topics (Machine Learning, Artificial Intelligence) -> DA
 * Tagged strictly as sourceType: "MANUAL_VERIFIED" (NEVER presented as GATE PYQs).
 */

export const CURATED_QUESTIONS = [
  {
    uid: "CURATED|LA|SUB|01",
    streams: ["CS", "DA"],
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
    streams: ["CS", "DA"],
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
    streams: ["CS", "DA"],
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
    streams: ["CS", "DA"],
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
    streams: ["CS", "DA"],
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
    streams: ["CS", "DA"],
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
    streams: ["CS", "DA"],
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
  // ==================== GATE DA: MACHINE LEARNING (MANUAL_VERIFIED) ====================
  {
    uid: "CURATED|DA|ML|01",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Machine Learning",
    topic: "Supervised Learning",
    subtopic: "Ridge and Lasso Regression",
    difficulty: "Easy",
    qtype: "MCQ",
    marks: 1,
    stemHtml: "<p>In Ridge Regression, the objective adds an $L_2$ penalty $\\lambda \\sum_{j=1}^p w_j^2$ ($\\lambda > 0$) to the ordinary least squares loss. Compared to ordinary least squares ($\lambda = 0$), increasing $\\lambda$ generally:</p>",
    options: {
      A: { html: "Decreases bias and increases variance", img: null },
      B: { html: "Increases bias and decreases variance", img: null },
      C: { html: "Decreases both bias and variance", img: null },
      D: { html: "Forces exact sparsity ($w_j = 0$) for most features", img: null },
    },
    answerKey: "B",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Concept &amp; Key Idea</div><p>L2 regularization constrains coefficient magnitude $\\|w\\|_2$, trading a small increase in bias for a reduction in estimator variance under multicollinearity or high dimensionality.</p></div>
  <div class="exp-section"><div class="exp-label">Option-by-Option Analysis</div><ul class="exp-options">
    <li><strong>(A) Incorrect:</strong> Shrinking parameters constrains flexibility, which raises bias and lowers variance.</li>
    <li><strong>(B) Correct:</strong> Larger $\\lambda$ pulls coefficients closer to $0$, increasing bias while stabilizing predictions (lower variance).</li>
    <li><strong>(C) Incorrect:</strong> Regularization cannot simultaneously eliminate both bias and variance in general.</li>
    <li><strong>(D) Incorrect:</strong> Exact sparsity ($w_j = 0$) is a property of $L_1$ (Lasso) regression, not $L_2$ (Ridge).</li>
  </ul></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> Option (B).</div>
</div>`,
  },
  {
    uid: "CURATED|DA|ML|02",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Machine Learning",
    topic: "Supervised Learning",
    subtopic: "Logistic Regression",
    difficulty: "Easy",
    qtype: "NAT",
    marks: 1,
    stemHtml: "<p>For a binary classification sample with true label $y = 1$ and predicted probability $\\hat{y} = 0.5$, the natural-log binary cross-entropy loss $L = -[y \\ln(\\hat{y}) + (1-y)\\ln(1-\\hat{y})]$ (rounded to 2 decimal places) is _____.</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "0.68 to 0.70",
    natMin: 0.68,
    natMax: 0.7,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><ol class="exp-steps">
    <li>Substitute $y = 1$ and $\\hat{y} = 0.5$: $L = -[1 \\cdot \\ln(0.5) + 0 \\cdot \\ln(0.5)] = -\\ln(1/2) = \\ln(2)$.</li>
    <li>Compute value: $\\ln(2) \\approx 0.6931$, which rounds to $0.69$.</li>
  </ol></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 0.69 (range 0.68 to 0.70).</div>
</div>`,
  },
  {
    uid: "CURATED|DA|ML|03",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Machine Learning",
    topic: "Supervised Learning",
    subtopic: "Decision Trees",
    difficulty: "Medium",
    qtype: "NAT",
    marks: 2,
    stemHtml: "<p>A decision tree node contains $6$ positive examples and $4$ negative examples. What is the Gini impurity of this node? (Enter exact value up to 2 decimal places)</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "0.48",
    natMin: 0.48,
    natMax: 0.48,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><ol class="exp-steps">
    <li>Class proportions: $p_+ = \\frac{6}{10} = 0.6$ and $p_- = \\frac{4}{10} = 0.4$.</li>
    <li>Gini impurity: $G = 1 - (p_+^2 + p_-^2) = 1 - (0.6^2 + 0.4^2) = 1 - (0.36 + 0.16) = 1 - 0.52 = 0.48$.</li>
  </ol></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 0.48.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|ML|04",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Machine Learning",
    topic: "Unsupervised Learning",
    subtopic: "Principal Component Analysis (PCA)",
    difficulty: "Medium",
    qtype: "NAT",
    marks: 2,
    stemHtml: "<p>The eigenvalues of the sample covariance matrix of a $3$-dimensional dataset are $\\lambda_1 = 6$, $\\lambda_2 = 3$, and $\\lambda_3 = 1$. What fraction of the total variance is retained when projecting the data onto the top $2$ principal components?</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "0.9",
    natMin: 0.9,
    natMax: 0.9,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><ol class="exp-steps">
    <li>Total variance equals the trace of the covariance matrix: $\\lambda_1 + \\lambda_2 + \\lambda_3 = 6 + 3 + 1 = 10$.</li>
    <li>Variance captured by the top 2 principal components: $\\lambda_1 + \\lambda_2 = 6 + 3 = 9$.</li>
    <li>Retained fraction $= \\frac{9}{10} = 0.9$.</li>
  </ol></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 0.9.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|ML|05",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Machine Learning",
    topic: "Supervised Learning",
    subtopic: "Support Vector Machines (SVM)",
    difficulty: "Medium",
    qtype: "NAT",
    marks: 2,
    stemHtml: "<p>For a linearly separable binary dataset, a hard-margin SVM learns the separating hyperplane $3x_1 + 4x_2 - 5 = 0$ with support vectors lying on $3x_1 + 4x_2 - 5 = \\pm 1$. What is the total perpendicular distance (margin width) between the two supporting hyperplanes?</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "0.4",
    natMin: 0.4,
    natMax: 0.4,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><ol class="exp-steps">
    <li>The weight vector is $w = (3, 4)^T$, so $\\|w\\|_2 = \\sqrt{3^2 + 4^2} = \\sqrt{25} = 5$.</li>
    <li>Total geometric margin width between $w^T x + b = +1$ and $w^T x + b = -1$ is $\\frac{2}{\\|w\\|_2} = \\frac{2}{5} = 0.4$.</li>
  </ol></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 0.4.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|ML|06",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Machine Learning",
    topic: "Model Evaluation",
    subtopic: "Precision, Recall and F1-Score",
    difficulty: "Easy",
    qtype: "NAT",
    marks: 1,
    stemHtml: "<p>A binary classifier yields $TP = 40$, $FP = 10$, $FN = 10$, and $TN = 40$ on a validation set. What is its $F_1$-score?</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "0.8",
    natMin: 0.8,
    natMax: 0.8,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><ol class="exp-steps">
    <li>Precision $= \\frac{TP}{TP + FP} = \\frac{40}{40 + 10} = 0.8$.</li>
    <li>Recall $= \\frac{TP}{TP + FN} = \\frac{40}{40 + 10} = 0.8$.</li>
    <li>$F_1 = \\frac{2 \\cdot \\text{Precision} \\cdot \\text{Recall}}{\\text{Precision} + \\text{Recall}} = \\frac{2 \\times 0.8 \\times 0.8}{1.6} = 0.8$.</li>
  </ol></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 0.8.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|ML|07",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Machine Learning",
    topic: "Model Evaluation",
    subtopic: "Bias-Variance & Ensemble Methods",
    difficulty: "Hard",
    qtype: "MSQ",
    marks: 2,
    stemHtml: "<p>Which of the following statements about bias, variance, and ensemble learning is/are TRUE?</p>",
    options: {
      A: { html: "Increasing model capacity generally reduces bias and increases variance.", img: null },
      B: { html: "Bagging (Bootstrap Aggregating) primarily reduces prediction variance.", img: null },
      C: { html: "Gradient Boosting / AdaBoost sequentially fits weak learners primarily to reduce bias.", img: null },
      D: { html: "An overfitted model exhibits high training error and low validation error.", img: null },
    },
    answerKey: "A; B; C",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Option-by-Option Analysis</div><ul class="exp-options">
    <li><strong>(A) Correct:</strong> Higher capacity fits training patterns more closely (lower bias) at the cost of higher sensitivity to sample noise (higher variance).</li>
    <li><strong>(B) Correct:</strong> Averaging independent bootstrap predictors decreases variance by $\\approx 1/B$ without substantially altering bias.</li>
    <li><strong>(C) Correct:</strong> Boosting combines shallow weak learners sequentially to correct residual errors, lowering bias.</li>
    <li><strong>(D) Incorrect:</strong> Overfitting exhibits very <em>low</em> training error and <em>high</em> validation/test error.</li>
  </ul></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> A; B; C.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|ML|08",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Machine Learning",
    topic: "Unsupervised Learning",
    subtopic: "k-Means Clustering",
    difficulty: "Medium",
    qtype: "MCQ",
    marks: 2,
    stemHtml: "<p>Which of the following is TRUE regarding Lloyd's $k$-means clustering algorithm using squared Euclidean distance?</p>",
    options: {
      A: { html: "It always converges to the global minimum of the within-cluster sum of squares.", img: null },
      B: { html: "It is invariant to arbitrary non-uniform scaling of individual feature axes.", img: null },
      C: { html: "The objective function never increases across iterations and always converges in finite steps.", img: null },
      D: { html: "It does not require specifying the number of clusters $k$ beforehand.", img: null },
    },
    answerKey: "C",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Option-by-Option Analysis</div><ul class="exp-options">
    <li><strong>(A) Incorrect:</strong> Because the objective is non-convex, Lloyd's algorithm converges to a local optimum depending on initialization.</li>
    <li><strong>(B) Incorrect:</strong> Euclidean distance changes when feature scales change.</li>
    <li><strong>(C) Correct:</strong> Both the assignment step and centroid-update step strictly do not increase the WCSS objective over finite partitions, guaranteeing finite convergence.</li>
    <li><strong>(D) Incorrect:</strong> $k$ is a required hyperparameter.</li>
  </ul></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> Option (C).</div>
</div>`,
  },
  // ==================== GATE DA: ARTIFICIAL INTELLIGENCE (MANUAL_VERIFIED) ====================
  {
    uid: "CURATED|DA|AI|01",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Artificial Intelligence",
    topic: "Search",
    subtopic: "A* Search & Heuristics",
    difficulty: "Medium",
    qtype: "MCQ",
    marks: 2,
    stemHtml: "<p>In $A^*$ search with evaluation function $f(n) = g(n) + h(n)$ over a graph with strictly positive edge costs, which condition on $h(n)$ guarantees optimality in <strong>graph search</strong> (where an explored/closed set prevents re-expanding states)?</p>",
    options: {
      A: { html: "Admissibility alone ($0 \\le h(n) \\le h^*(n)$) is always sufficient for graph search.", img: null },
      B: { html: "Consistency ($h(n) \\le c(n, n') + h(n')$ for every edge $(n, n')$ and $h(\\text{goal}) = 0$).", img: null },
      C: { html: "$h(n) \\ge h^*(n)$ for every node $n$.", img: null },
      D: { html: "$h(n)$ must be constant across all non-goal states.", img: null },
    },
    answerKey: "B",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Option-by-Option Analysis</div><ul class="exp-options">
    <li><strong>(A) Incorrect:</strong> Admissibility guarantees optimality for <em>tree</em> search, but an inconsistent admissible heuristic can fail in graph search if a closed node is later reached with smaller $g(n)$.</li>
    <li><strong>(B) Correct:</strong> Consistency (monotonicity) ensures $f(n)$ is non-decreasing along paths, so the first time a node is popped from the priority queue it has an optimal $g(n)$.</li>
    <li><strong>(C) Incorrect:</strong> Overestimating heuristics are inadmissible and can return suboptimal paths.</li>
    <li><strong>(D) Incorrect:</strong> Non-constant consistent heuristics (like Manhattan distance) are optimal too.</li>
  </ul></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> Option (B).</div>
</div>`,
  },
  {
    uid: "CURATED|DA|AI|02",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Artificial Intelligence",
    topic: "Adversarial Search",
    subtopic: "Minimax & Alpha-Beta Pruning",
    difficulty: "Hard",
    qtype: "NAT",
    marks: 2,
    stemHtml: "<p>Consider a 2-ply game tree whose root is a MAX node with two MIN children $M_1$ and $M_2$. From left to right, the leaf utilities under $M_1$ are $(3, 12, 8)$ and under $M_2$ are $(2, 4, 6)$. Using left-to-right Alpha-Beta pruning, how many leaf nodes are <strong>pruned</strong> (never evaluated)?</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "2",
    natMin: 2,
    natMax: 2,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><ol class="exp-steps">
    <li>Evaluate $M_1$ (MIN): inspects $3, 12, 8$ and returns $\\min(3, 12, 8) = 3$. Root MAX updates $\\alpha = 3$.</li>
    <li>Evaluate $M_2$ (MIN) with $\\alpha = 3, \\beta = +\\infty$: inspects first leaf $2$, updating $\\beta = 2$.</li>
    <li>Since $\\beta \\le \\alpha$ ($2 \\le 3$), MAX already guarantees at least $3$ via $M_1$ and will never choose $M_2$. The remaining $2$ leaves $(4, 6)$ under $M_2$ are pruned.</li>
  </ol></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 2.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|AI|03",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Artificial Intelligence",
    topic: "Uncertainty",
    subtopic: "Bayesian Networks",
    difficulty: "Easy",
    qtype: "NAT",
    marks: 1,
    stemHtml: "<p>In the Bayesian network $A \\to B \\to C$, let $P(A=1) = 0.4$, $P(B=1 \\mid A=1) = 0.8$, and $P(C=1 \\mid B=1) = 0.5$. Compute the joint probability $P(A=1, B=1, C=1)$.</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "0.16",
    natMin: 0.16,
    natMax: 0.16,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><ol class="exp-steps">
    <li>By the Bayesian network chain rule: $P(A, B, C) = P(A)\\,P(B\\mid A)\\,P(C\\mid B)$.</li>
    <li>$P(1, 1, 1) = 0.4 \\times 0.8 \\times 0.5 = 0.16$.</li>
  </ol></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 0.16.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|AI|04",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Artificial Intelligence",
    topic: "Uncertainty",
    subtopic: "d-Separation",
    difficulty: "Hard",
    qtype: "MSQ",
    marks: 2,
    stemHtml: "<p>Which of the following d-separation statements hold in Bayesian networks?</p>",
    options: {
      A: { html: "In $A \\to C \\leftarrow B$, $A$ and $B$ are independent when nothing is observed.", img: null },
      B: { html: "In $A \\to C \\leftarrow B$, observing $C$ can render $A$ and $B$ conditionally dependent.", img: null },
      C: { html: "In $A \\to B \\to C$, $A$ and $C$ are conditionally independent given $B$.", img: null },
      D: { html: "In $A \\leftarrow B \\to C$, $A$ and $C$ are always independent even when $B$ is unobserved.", img: null },
    },
    answerKey: "A; B; C",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Option-by-Option Analysis</div><ul class="exp-options">
    <li><strong>(A) Correct:</strong> An unobserved collider $C$ blocks the path between parents $A$ and $B$.</li>
    <li><strong>(B) Correct:</strong> Observing a collider (or its descendant) opens the path (explaining-away effect).</li>
    <li><strong>(C) Correct:</strong> Observing the middle node $B$ in a causal chain blocks the trail between $A$ and $C$.</li>
    <li><strong>(D) Incorrect:</strong> In a common-cause fork $A \\leftarrow B \\to C$, $A$ and $C$ are marginally dependent until $B$ is observed.</li>
  </ul></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> A; B; C.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|AI|05",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Artificial Intelligence",
    topic: "Search",
    subtopic: "Uninformed Search",
    difficulty: "Medium",
    qtype: "MSQ",
    marks: 2,
    stemHtml: "<p>Let $b \\ge 1$ be the finite branching factor and $d$ the shallowest goal depth in a state space with positive step costs. Which of the following statements is/are TRUE?</p>",
    options: {
      A: { html: "Breadth-First Search (BFS) is complete and optimal when all step costs are equal.", img: null },
      B: { html: "Iterative Deepening DFS (IDDFS) uses $O(bd)$ space.", img: null },
      C: { html: "Uniform-Cost Search (UCS) always expands the frontier node with lowest path cost $g(n)$.", img: null },
      D: { html: "Depth-First Search (DFS) is guaranteed to find the shortest path in infinite graphs.", img: null },
    },
    answerKey: "A; B; C",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Option-by-Option Analysis</div><ul class="exp-options">
    <li><strong>(A), (B), (C) Correct:</strong> Standard properties of BFS (optimal for unit/equal costs), IDDFS (linear $O(bd)$ space), and UCS (Dijkstra-style best $g(n)$ expansion).</li>
    <li><strong>(D) Incorrect:</strong> DFS is neither complete nor optimal in infinite state spaces.</li>
  </ul></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> A; B; C.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|AI|06",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Artificial Intelligence",
    topic: "Decision Making",
    subtopic: "Markov Decision Processes",
    difficulty: "Medium",
    qtype: "NAT",
    marks: 2,
    stemHtml: "<p>In an MDP with discount factor $\\gamma = 0.8$, state $s$ has immediate reward $R(s) = 2$ and only one action $a$, which transitions to $s_1$ with probability $0.6$ and to $s_2$ with probability $0.4$. Given $V_0(s_1) = 10$ and $V_0(s_2) = 5$, compute one Bellman update $V_1(s) = R(s) + \\gamma \\sum_{s'} P(s' \\mid s, a) V_0(s')$.</p>",
    options: { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
    answerKey: "8.4",
    natMin: 8.4,
    natMax: 8.4,
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><ol class="exp-steps">
    <li>Expected next-state value: $0.6(10) + 0.4(5) = 6 + 2 = 8$.</li>
    <li>Apply discount &amp; reward: $V_1(s) = 2 + 0.8 \\times 8 = 2 + 6.4 = 8.4$.</li>
  </ol></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> 8.4.</div>
</div>`,
  },
  {
    uid: "CURATED|DA|AI|07",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Artificial Intelligence",
    topic: "Logic",
    subtopic: "Propositional Resolution",
    difficulty: "Easy",
    qtype: "MCQ",
    marks: 1,
    stemHtml: "<p>Applying one step of propositional resolution to the two clauses $(P \\lor Q)$ and $(\\neg P \\lor R)$ produces which resolvent clause?</p>",
    options: {
      A: { html: "$(P \\lor \\neg P)$", img: null },
      B: { html: "$(Q \\lor R)$", img: null },
      C: { html: "$(Q \\land R)$", img: null },
      D: { html: "$(\\neg Q \\lor \\neg R)$", img: null },
    },
    answerKey: "B",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><p>Resolving on complementary literals $P$ and $\\neg P$ eliminates both and disjoins the remaining literals: $(Q \\lor R)$.</p></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> Option (B).</div>
</div>`,
  },
  {
    uid: "CURATED|DA|AI|08",
    streams: ["DA"],
    sourceType: "MANUAL_VERIFIED",
    subject: "Artificial Intelligence",
    topic: "Search",
    subtopic: "Informed Search",
    difficulty: "Medium",
    qtype: "MCQ",
    marks: 1,
    stemHtml: "<p>Suppose $h_1$ and $h_2$ are two admissible heuristics for an $A^*$ search problem such that $h_2(n) \\ge h_1(n)$ for every state $n$. Which statement is TRUE?</p>",
    options: {
      A: { html: "$h_2$ dominates $h_1$ and is generally more informed, expanding at most as many non-tie states as $h_1$.", img: null },
      B: { html: "$h_1$ dominates $h_2$ because smaller $h(n)$ values expand fewer states.", img: null },
      C: { html: "$h_2$ can no longer be consistent if $h_1$ is consistent.", img: null },
      D: { html: "$A^*$ using $h_2$ becomes incomplete.", img: null },
    },
    answerKey: "A",
    explanationHtml: `<div class="exp-detailed">
  <div class="exp-section"><div class="exp-label">Step-by-Step Solution</div><p>A larger admissible heuristic gives tighter lower bounds closer to $h^*(n)$, pruning states with $g(n)+h_2(n) > C^*$ earlier. Thus $h_2$ dominates $h_1$.</p></div>
  <div class="exp-conclusion"><strong>Final Answer:</strong> Option (A).</div>
</div>`,
  },
];
