import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { gradeItem } from "./gradingService.js";
import { recordAttemptMistakes } from "./mistakeService.js";

export function isStrictExamMode(mode) {
  return mode === "FULL_MOCK" || mode === "PYQ_PAPER";
}

/**
 * Compute and persist final graded score on a TestAttempt.
 * Guarantees idempotency so duplicate submissions never double-grade or mutate answers.
 */
export async function finalizeAttempt(attempt, submissionStatus = "SUBMITTED", now = new Date()) {
  if (attempt.status !== "IN_PROGRESS") {
    return attempt;
  }

  const qIds = attempt.items.map((it) => it.questionId);
  const questions = await Question.find({ _id: { $in: qIds } }).lean();
  const qMap = new Map(questions.map((q) => [q._id.toString(), q]));

  const negEnabled = attempt.config?.negativeMarkingEnabled !== false;
  const natTol = attempt.config?.natToleranceExplicit ? attempt.config.natTolerance : undefined;

  let marksObtained = 0;
  let maxMarks = 0;
  let correctCount = 0;
  let incorrectCount = 0;
  let unattemptedCount = 0;
  let markedCount = 0;
  let negativeMarksDeducted = 0;
  let totalItemTime = 0;

  const subjMap = new Map();
  const topicMap = new Map();
  const qtypeMap = new Map(
    ["MCQ", "MSQ", "NAT"].map((qt) => [
      qt,
      { qtype: qt, total: 0, attempted: 0, correct: 0, incorrect: 0, marksObtained: 0, maxMarks: 0, negativeDeducted: 0, timeSpentSeconds: 0 },
    ])
  );
  const diffMap = new Map(
    ["Easy", "Medium", "Hard"].map((df) => [
      df,
      { difficulty: df, total: 0, attempted: 0, correct: 0, incorrect: 0, marksObtained: 0, maxMarks: 0, timeSpentSeconds: 0 },
    ])
  );
  const detailedResults = [];

  for (const item of attempt.items) {
    const q = qMap.get(item.questionId.toString());
    if (!q) continue;

    const itemSec = Number(item.timeSpentSeconds || 0);
    const res = gradeItem(item, q, { negativeMarkingEnabled: negEnabled, natTolerance: natTol });
    detailedResults.push({ ...res, timeSpentSeconds: itemSec });

    maxMarks += item.marks;
    marksObtained += res.marksAwarded;
    negativeMarksDeducted += res.negativeDeducted;
    totalItemTime += itemSec;

    if (item.status === "MARKED_FOR_REVIEW" || item.status === "ANSWERED_AND_MARKED") {
      markedCount++;
    }

    if (!res.isAttempted && !res.isMTA) {
      unattemptedCount++;
    } else if (res.isCorrect) {
      correctCount++;
    } else {
      incorrectCount++;
    }

    // Question-type breakdown (MCQ / MSQ / NAT)
    const qs = qtypeMap.get(item.qtype);
    if (qs) {
      qs.total++;
      qs.maxMarks += item.marks;
      qs.marksObtained += res.marksAwarded;
      qs.negativeDeducted += res.negativeDeducted;
      qs.timeSpentSeconds += itemSec;
      if (res.isAttempted || res.isMTA) qs.attempted++;
      if (res.isCorrect) qs.correct++;
      else if (res.isAttempted) qs.incorrect++;
    }

    // Difficulty breakdown (Easy / Medium / Hard)
    const diffKey = item.difficulty || q.difficulty || "Medium";
    const ds = diffMap.get(diffKey);
    if (ds) {
      ds.total++;
      ds.maxMarks += item.marks;
      ds.marksObtained += res.marksAwarded;
      ds.timeSpentSeconds += itemSec;
      if (res.isAttempted || res.isMTA) ds.attempted++;
      if (res.isCorrect) ds.correct++;
      else if (res.isAttempted) ds.incorrect++;
    }

    // Subject stats
    if (!subjMap.has(item.subject)) {
      subjMap.set(item.subject, {
        subject: item.subject,
        total: 0,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        marksObtained: 0,
        maxMarks: 0,
        timeSpentSeconds: 0,
      });
    }
    const ss = subjMap.get(item.subject);
    ss.total++;
    ss.maxMarks += item.marks;
    ss.marksObtained += res.marksAwarded;
    ss.timeSpentSeconds += Number(item.timeSpentSeconds || 0);
    if (res.isAttempted || res.isMTA) ss.attempted++;
    if (res.isCorrect) ss.correct++;
    else if (res.isAttempted) ss.incorrect++;

    // Topic / Subtopic granular stats (use subtopic whenever distinct from subject)
    const hasDistinctSubtopic = item.subtopic && item.subtopic !== item.subject;
    const topicLabel = hasDistinctSubtopic ? item.subtopic : item.topic;
    const tKey = `${item.subject}::${topicLabel}`;
    if (!topicMap.has(tKey)) {
      topicMap.set(tKey, {
        subject: item.subject,
        topic: topicLabel,
        total: 0,
        attempted: 0,
        correct: 0,
        incorrect: 0,
        marksObtained: 0,
        maxMarks: 0,
        timeSpentSeconds: 0,
      });
    }
    const ts = topicMap.get(tKey);
    ts.total++;
    ts.maxMarks += item.marks;
    ts.marksObtained += res.marksAwarded;
    ts.timeSpentSeconds += Number(item.timeSpentSeconds || 0);
    if (res.isAttempted || res.isMTA) ts.attempted++;
    if (res.isCorrect) ts.correct++;
    else if (res.isAttempted) ts.incorrect++;
  }

  const effectiveSubmittedAt =
    submissionStatus === "AUTO_SUBMITTED"
      ? new Date(Math.min(now.getTime(), attempt.deadlineAt.getTime()))
      : now;

  const elapsedSeconds = Math.max(
    1,
    Math.min(
      Math.round((effectiveSubmittedAt.getTime() - attempt.startedAt.getTime()) / 1000),
      attempt.config.durationMinutes * 60
    )
  );

  const attemptedDenom = correctCount + incorrectCount;
  const accuracy = attemptedDenom > 0 ? Number(((correctCount / attemptedDenom) * 100).toFixed(2)) : 0;
  const roundedMarks = Number(marksObtained.toFixed(2));
  const percentage = maxMarks > 0 ? Number(((roundedMarks / maxMarks) * 100).toFixed(2)) : 0;

  const subjectStats = [...subjMap.values()].map((s) => ({
    ...s,
    marksObtained: Number(s.marksObtained.toFixed(2)),
    accuracy: s.correct + s.incorrect > 0 ? Number(((s.correct / (s.correct + s.incorrect)) * 100).toFixed(1)) : 0,
  }));

  const topicStats = [...topicMap.values()].map((t) => ({
    ...t,
    marksObtained: Number(t.marksObtained.toFixed(2)),
    accuracy: t.correct + t.incorrect > 0 ? Number(((t.correct / (t.correct + t.incorrect)) * 100).toFixed(1)) : 0,
  }));

  const qtypeStats = [...qtypeMap.values()]
    .filter((q) => q.total > 0)
    .map((q) => ({
      ...q,
      marksObtained: Number(q.marksObtained.toFixed(2)),
      negativeDeducted: Number(q.negativeDeducted.toFixed(2)),
      accuracy: q.correct + q.incorrect > 0 ? Number(((q.correct / (q.correct + q.incorrect)) * 100).toFixed(1)) : 0,
      avgTimePerQ: q.total > 0 ? Number((q.timeSpentSeconds / q.total).toFixed(1)) : 0,
    }));

  const difficultyStats = [...diffMap.values()]
    .filter((d) => d.total > 0)
    .map((d) => ({
      ...d,
      marksObtained: Number(d.marksObtained.toFixed(2)),
      accuracy: d.correct + d.incorrect > 0 ? Number(((d.correct / (d.correct + d.incorrect)) * 100).toFixed(1)) : 0,
      avgTimePerQ: d.total > 0 ? Number((d.timeSpentSeconds / d.total).toFixed(1)) : 0,
    }));

  const summary = {
    marksObtained: roundedMarks,
    maxMarks,
    percentage,
    correctCount,
    incorrectCount,
    unattemptedCount,
    markedCount,
    accuracy,
    negativeMarksDeducted: Number(negativeMarksDeducted.toFixed(2)),
    timeTakenSeconds: elapsedSeconds,
    subjectStats,
    topicStats,
    qtypeStats,
    difficultyStats,
  };

  // Atomic conditional finalize prevents duplicate grading under concurrent submit/expiry/violation calls
  const updated = await TestAttempt.findOneAndUpdate(
    { _id: attempt._id, status: "IN_PROGRESS" },
    {
      $set: {
        status: submissionStatus,
        submittedAt: effectiveSubmittedAt,
        detailedResults,
        summary,
        ...(attempt.proctoring ? { proctoring: attempt.proctoring } : {}),
      },
    },
    { new: true }
  );

  if (!updated) {
    const existing = await TestAttempt.findById(attempt._id);
    if (existing) {
      attempt.status = existing.status;
      attempt.submittedAt = existing.submittedAt;
      attempt.detailedResults = existing.detailedResults;
      attempt.summary = existing.summary;
      attempt.proctoring = existing.proctoring;
    }
    return existing || attempt;
  }

  attempt.status = updated.status;
  attempt.submittedAt = updated.submittedAt;
  attempt.detailedResults = updated.detailedResults;
  attempt.summary = updated.summary;

  await recordAttemptMistakes(updated, detailedResults, qMap).catch((err) => {
    console.error("[MistakeService] Error recording attempt mistakes:", err.message);
  });

  return updated;
}

/**
 * Authoritative server-side deadline guard for strict exams (FULL_MOCK & PYQ_PAPER).
 * Practice sessions never auto-submit on timer expiration.
 */
export async function checkAndEnforceDeadline(attempt, now = new Date()) {
  const strict = isStrictExamMode(attempt.mode) && !attempt.isPracticeMode;
  if (strict && attempt.status === "IN_PROGRESS" && now.getTime() >= attempt.deadlineAt.getTime()) {
    await finalizeAttempt(attempt, "AUTO_SUBMITTED", attempt.deadlineAt);
    return true; // expired and auto-submitted
  }
  return attempt.status !== "IN_PROGRESS";
}

let sweeperHandle = null;

export function startExpirySweeper(intervalMs = 10000) {
  if (sweeperHandle) return sweeperHandle;
  sweeperHandle = setInterval(async () => {
    try {
      const now = new Date();
      const expired = await TestAttempt.find({
        status: "IN_PROGRESS",
        mode: { $in: ["FULL_MOCK", "PYQ_PAPER"] },
        isPracticeMode: { $ne: true },
        deadlineAt: { $lte: now },
      }).limit(25);
      for (const att of expired) {
        await finalizeAttempt(att, "AUTO_SUBMITTED", att.deadlineAt);
      }
    } catch (err) {
      console.error("[TimerSweeper] Error auto-submitting expired attempts:", err.message);
    }
  }, intervalMs);
  if (sweeperHandle.unref) sweeperHandle.unref();
  return sweeperHandle;
}

export function stopExpirySweeper() {
  if (sweeperHandle) {
    clearInterval(sweeperHandle);
    sweeperHandle = null;
  }
}
