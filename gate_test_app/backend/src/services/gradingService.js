/**
 * Official GATE CBT Grading & Answer Validation Engine.
 * Supports MCQ (with multi-key "A OR C"), MSQ (strict exact-set match, zero partial credit),
 * NAT (exact value, single range, multi-range "OR", configurable tolerance), and MTA.
 */

export function parseNatRanges(answerKey) {
  const s = String(answerKey || "").trim();
  if (!s || /mta|marks\s*to\s*all/i.test(s)) return { isMTA: true, ranges: [] };
  const parts = s.split(/\s+OR\s+/i);
  const ranges = [];
  for (const part of parts) {
    const p = part.trim();
    const m = p.match(/^([-+]?\d+(?:\.\d+)?)\s*(?:to|:)\s*([-+]?\d+(?:\.\d+)?)$/i);
    if (m) {
      const a = Number(m[1]);
      const b = Number(m[2]);
      ranges.push([Math.min(a, b), Math.max(a, b)]);
    } else if (/^[-+]?\d+(?:\.\d+)?$/.test(p)) {
      const v = Number(p);
      ranges.push([v, v]);
    }
  }
  return { isMTA: false, ranges };
}

export function normalizeMsqSet(val) {
  if (Array.isArray(val)) {
    return [...new Set(val.map((x) => String(x).trim().toUpperCase()).filter((x) => /^[A-D]$/.test(x)))].sort();
  }
  return [...new Set(String(val || "")
    .split(/[;,]+/)
    .map((x) => x.trim().toUpperCase())
    .filter((x) => /^[A-D]$/.test(x)))].sort();
}

export const STRICT_NAT_REGEX = /^[-+]?(?:\d+(?:\.\d+)?|\.\d+)$/;

export function isValidNatInput(val) {
  const s = String(val ?? "").trim();
  if (!s || !STRICT_NAT_REGEX.test(s)) return false;
  return Number.isFinite(Number(s));
}

export function resolveNatTolerance(question, examNatTolerance) {
  if (examNatTolerance !== undefined && examNatTolerance !== null) {
    const t = Number(examNatTolerance);
    if (Number.isFinite(t) && t >= 0) return t;
  }
  if (question?.natTolerance !== undefined && question?.natTolerance !== null) {
    const qt = Number(question.natTolerance);
    if (Number.isFinite(qt) && qt >= 0) return qt;
  }
  return 0.005;
}

export function gradeItem(item, question, options = {}) {
  const { negativeMarkingEnabled = true, natTolerance } = options;
  const ansKey = String(question.answerKey || "").trim();
  const qtype = item.qtype;
  const maxMarks = item.marks;
  const negMarks = negativeMarkingEnabled ? Number(item.negativeMarks || 0) : 0;

  // MTA (Marks to All) in official GATE papers
  if (/mta|marks\s*to\s*all/i.test(ansKey)) {
    return {
      order: item.order,
      questionId: question._id,
      isCorrect: true,
      isAttempted: hasUserResponse(item),
      isMTA: true,
      marksAwarded: maxMarks,
      maxMarks,
      negativeDeducted: 0,
      userAnswerDisplay: formatUserResponse(item) || "Unattempted (MTA)",
      correctAnswerDisplay: ansKey,
    };
  }

  const attempted = hasUserResponse(item);
  if (!attempted) {
    return {
      order: item.order,
      questionId: question._id,
      isCorrect: false,
      isAttempted: false,
      isMTA: false,
      marksAwarded: 0,
      maxMarks,
      negativeDeducted: 0,
      userAnswerDisplay: "Unattempted",
      correctAnswerDisplay: ansKey,
    };
  }

  let isCorrect = false;
  if (qtype === "MCQ") {
    const allowed = ansKey
      .split(/\s+OR\s+/i)
      .map((x) => x.trim().toUpperCase())
      .filter(Boolean);
    const chosen = String(item.selectedOption || "").trim().toUpperCase();
    isCorrect = allowed.includes(chosen);
  } else if (qtype === "MSQ") {
    const expected = normalizeMsqSet(ansKey);
    const chosen = normalizeMsqSet(item.selectedOptions);
    // Strict exact set match; zero partial credit
    isCorrect =
      expected.length > 0 &&
      chosen.length === expected.length &&
      expected.every((v, idx) => v === chosen[idx]);
  } else if (qtype === "NAT") {
    const rawUser = String(item.natAnswer ?? "").trim();
    if (isValidNatInput(rawUser)) {
      const parsedUser = Number(rawUser);
      const { ranges } = parseNatRanges(ansKey);
      const tol = resolveNatTolerance(question, natTolerance);
      isCorrect = ranges.some(([lo, hi]) => {
        if (hi > lo) {
          return parsedUser >= lo - 1e-9 && parsedUser <= hi + 1e-9;
        }
        return Math.abs(parsedUser - lo) <= tol + 1e-9;
      });
    }
  }

  // Negative marking ONLY on incorrect MCQs (MSQ and NAT carry 0 negative marking)
  let marksAwarded = 0;
  let negativeDeducted = 0;
  if (isCorrect) {
    marksAwarded = maxMarks;
  } else if (qtype === "MCQ" && negMarks > 0) {
    negativeDeducted = negMarks;
    marksAwarded = -negMarks;
  }

  return {
    order: item.order,
    questionId: question._id,
    isCorrect,
    isAttempted: true,
    isMTA: false,
    marksAwarded: Number(marksAwarded.toFixed(4)),
    maxMarks,
    negativeDeducted: Number(negativeDeducted.toFixed(4)),
    userAnswerDisplay: formatUserResponse(item),
    correctAnswerDisplay: ansKey,
  };
}

export function hasUserResponse(item) {
  if (item.qtype === "MCQ") return /^[A-D]$/i.test(String(item.selectedOption || "").trim());
  if (item.qtype === "MSQ") return Array.isArray(item.selectedOptions) && item.selectedOptions.length > 0;
  if (item.qtype === "NAT") return isValidNatInput(item.natAnswer);
  return false;
}

export function formatUserResponse(item) {
  if (item.qtype === "MCQ") return String(item.selectedOption || "").trim().toUpperCase() || "Unattempted";
  if (item.qtype === "MSQ") {
    const s = normalizeMsqSet(item.selectedOptions);
    return s.length ? s.join("; ") : "Unattempted";
  }
  if (item.qtype === "NAT") return String(item.natAnswer ?? "").trim() || "Unattempted";
  return "Unattempted";
}
