import { MistakeEntry, MISTAKE_CATEGORIES } from "../models/MistakeEntry.js";
import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { User } from "../models/User.js";

const REVISION_INTERVALS_DAYS = [1, 3, 7, 14, 30];

export function addDays(date, days) {
  return new Date(new Date(date).getTime() + days * 24 * 60 * 60 * 1000);
}

export function normalizeCategory(cat) {
  if (MISTAKE_CATEGORIES.includes(cat)) return cat;
  if (cat === "Conceptual Gap") return "Conceptual Error";
  if (cat === "Misread Question") return "Silly Mistake";
  if (cat === "Time Pressure") return "Time Management";
  return "Conceptual Error";
}

function buildQuestionSnapshot(q, item = {}) {
  return {
    uid: q.uid || "",
    year: q.year ?? null,
    sourceType: q.sourceType || "PYQ",
    qtype: q.qtype || item.qtype || "MCQ",
    marks: Number(item.marks || q.marks || 1),
    subject: q.subject || item.subject || "General",
    topic: q.topic || item.topic || q.subject || "General",
    subtopic: q.subtopic || item.subtopic || q.topic || "",
    stemHtml: q.stemHtml || "",
    codeHtml: q.codeHtml || "",
    stemImg: q.stemImg || null,
    tablesHtml: q.tablesHtml || [],
    options: q.options || {},
    correctAnswer: q.answerKey || "",
    explanationHtml: q.explanationHtml || "",
  };
}

/**
 * Automatically records incorrectly answered questions from a finalized TestAttempt
 * without creating duplicate MistakeEntry records, while preserving complete attempt history.
 * Unattempted/unanswered questions are explicitly NOT logged as incorrect mistakes.
 */
export async function recordAttemptMistakes(attempt, detailedResults = [], qMap = null) {
  if (!attempt || !attempt.userId) return;
  const stream = "CS";
  const attemptDate = attempt.submittedAt || attempt.createdAt || new Date();

  let questionMap = qMap;
  if (!questionMap) {
    const qIds = (attempt.items || []).map((it) => it.questionId);
    const docs = await Question.find({ _id: { $in: qIds } }).lean();
    questionMap = new Map(docs.map((q) => [q._id.toString(), q]));
  }

  const itemByOrder = new Map((attempt.items || []).map((it) => [it.order, it]));
  const existingEntries = await MistakeEntry.find({
    userId: attempt.userId,
    stream,
    questionId: { $in: (attempt.items || []).map((it) => it.questionId) },
  });
  const entryByQid = new Map(existingEntries.map((e) => [e.questionId.toString(), e]));

  const legacyNotesByQid = new Map();
  const userDoc = await User.findById(attempt.userId).select("mistakeNotes bookmarks").lean();
  for (const mn of userDoc?.mistakeNotes || []) {
    legacyNotesByQid.set(mn.questionId.toString(), mn);
  }
  const bookmarkSet = new Set((userDoc?.bookmarks || []).map((b) => b.toString()));

  for (const res of detailedResults || []) {
    // Handle unanswered questions separately — never auto-save skipped items as incorrect mistakes
    if (!res.isAttempted) continue;

    const item = itemByOrder.get(res.order);
    if (!item) continue;
    const qidStr = item.questionId.toString();
    const q = questionMap.get(qidStr);
    if (!q) continue;

    const existing = entryByQid.get(qidStr);

    // If answered correctly on a follow-up drill for an already-tracked mistake, preserve attempt history
    if (res.isCorrect) {
      if (!existing) continue;
      const alreadyLogged = (existing.attemptHistory || []).some(
        (h) => h.attemptId && h.attemptId.toString() === attempt._id.toString()
      );
      if (alreadyLogged) continue;

      existing.attemptHistory.push({
        attemptId: attempt._id,
        testTitle: attempt.title || "",
        examType: attempt.mode || "CUSTOM",
        attemptDate,
        submittedAnswer: res.userAnswerDisplay || "",
        isAttempted: true,
        isCorrect: true,
        marksAwarded: Number(res.marksAwarded || 0),
        marksLost: 0,
        negativeDeducted: 0,
        timeSpentSeconds: Number(res.timeSpentSeconds || item.timeSpentSeconds || 0),
      });
      if (existing.attemptHistory.length > 50) {
        existing.attemptHistory = existing.attemptHistory.slice(-50);
      }
      existing.attemptCount = (existing.attemptCount || 0) + 1;
      await existing.save();
      continue;
    }

    // Incorrectly answered question
    const itemMarks = Number(item.marks || q.marks || 1);
    const negDed = Number(res.negativeDeducted || 0);
    const marksLost = Number((itemMarks + negDed).toFixed(2));
    const event = {
      attemptId: attempt._id,
      testTitle: attempt.title || "",
      examType: attempt.mode || "CUSTOM",
      attemptDate,
      submittedAnswer: res.userAnswerDisplay || "",
      isAttempted: true,
      isCorrect: false,
      marksAwarded: Number(res.marksAwarded || 0),
      marksLost,
      negativeDeducted: negDed,
      timeSpentSeconds: Number(res.timeSpentSeconds || item.timeSpentSeconds || 0),
    };

    if (!existing) {
      const snap = buildQuestionSnapshot(q, item);
      const legacy = legacyNotesByQid.get(qidStr);
      const created = await MistakeEntry.create({
        userId: attempt.userId,
        questionId: item.questionId,
        stream,
        ...snap,
        entryKind: "INCORRECT",
        submittedAnswer: event.submittedAnswer,
        examType: event.examType,
        attemptDate,
        marksLost,
        negativeDeducted: negDed,
        lastAttemptId: attempt._id,
        lastTestTitle: attempt.title || "",
        errorCategory: normalizeCategory(legacy?.errorTag),
        notes: legacy?.note || "",
        isBookmarked: bookmarkSet.has(qidStr),
        resolved: Boolean(legacy?.resolved),
        resolvedAt: legacy?.resolved ? new Date() : null,
        wrongCount: 1,
        attemptCount: 1,
        revisionStage: 0,
        nextRevisionAt: addDays(attemptDate, REVISION_INTERVALS_DAYS[0]),
        attemptHistory: [event],
      });
      entryByQid.set(qidStr, created);
    } else {
      const alreadyLogged = (existing.attemptHistory || []).some(
        (h) => h.attemptId && h.attemptId.toString() === attempt._id.toString()
      );
      if (alreadyLogged) continue;

      existing.entryKind = "INCORRECT";
      existing.submittedAnswer = event.submittedAnswer;
      existing.examType = event.examType;
      existing.attemptDate = attemptDate;
      existing.marksLost = marksLost;
      existing.negativeDeducted = negDed;
      existing.lastAttemptId = attempt._id;
      existing.lastTestTitle = attempt.title || "";
      existing.wrongCount = (existing.wrongCount || 0) + 1;
      existing.attemptCount = (existing.attemptCount || 0) + 1;
      existing.resolved = false;
      existing.resolvedAt = null;
      existing.revisionStage = 0;
      existing.nextRevisionAt = addDays(attemptDate, REVISION_INTERVALS_DAYS[0]);
      existing.attemptHistory.push(event);
      if (existing.attemptHistory.length > 50) {
        existing.attemptHistory = existing.attemptHistory.slice(-50);
      }
      await existing.save();
    }
  }
}

/**
 * Ensures any older submitted TestAttempts or User.bookmarks not yet indexed into MistakeEntry
 * are idempotently synced before querying the Mistake Notebook.
 */
export async function syncUserMistakes(userId, stream = "CS") {
  const validStream = "CS";
  const [attempts, entries] = await Promise.all([
    TestAttempt.find({
      userId,
      stream: validStream,
      status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
    })
      .sort({ submittedAt: 1, createdAt: 1 })
      .limit(80)
      .lean(),
    MistakeEntry.find({ userId, stream: validStream }).select("attemptHistory.attemptId").lean(),
  ]);

  const syncedAttemptIds = new Set();
  for (const e of entries) {
    for (const h of e.attemptHistory || []) {
      if (h.attemptId) syncedAttemptIds.add(h.attemptId.toString());
    }
  }

  for (const att of attempts) {
    if (syncedAttemptIds.has(att._id.toString())) continue;
    const hasWrong = (att.detailedResults || []).some((r) => r.isAttempted && !r.isCorrect);
    if (!hasWrong) continue;
    await recordAttemptMistakes(att, att.detailedResults || []);
  }
}

export async function bookmarkQuestionToNotebook(userId, { questionId, stream = "CS", errorCategory, notes }) {
  const validStream = "CS";
  const q = await Question.findById(questionId).lean();
  if (!q) {
    const err = new Error("Question not found");
    err.status = 404;
    throw err;
  }

  const user = await User.findById(userId);
  if (user && !user.bookmarks.some((b) => b.toString() === questionId.toString())) {
    user.bookmarks.push(q._id);
    await user.save();
  }

  let entry = await MistakeEntry.findOne({ userId, questionId: q._id, stream: validStream });
  if (!entry) {
    const snap = buildQuestionSnapshot(q);
    entry = await MistakeEntry.create({
      userId,
      questionId: q._id,
      stream: validStream,
      ...snap,
      entryKind: "MANUAL_BOOKMARK",
      submittedAnswer: "Manual Bookmark",
      examType: "MANUAL",
      attemptDate: new Date(),
      marksLost: 0,
      negativeDeducted: 0,
      errorCategory: normalizeCategory(errorCategory),
      notes: notes || "",
      isBookmarked: true,
      resolved: false,
      wrongCount: 0,
      attemptCount: 0,
      revisionStage: 0,
      nextRevisionAt: addDays(new Date(), REVISION_INTERVALS_DAYS[0]),
    });
  } else {
    entry.isBookmarked = true;
    if (errorCategory) entry.errorCategory = normalizeCategory(errorCategory);
    if (notes !== undefined) entry.notes = notes;
    if (!entry.nextRevisionAt) entry.nextRevisionAt = addDays(new Date(), REVISION_INTERVALS_DAYS[0]);
    await entry.save();
  }

  return entry.toObject();
}

export async function getMistakeNotebookData(userId, query = {}) {
  const stream = "CS";
  await syncUserMistakes(userId, stream);

  const [allEntries, recentAttempts, userDoc] = await Promise.all([
    MistakeEntry.find({ userId, stream }).sort({ attemptDate: -1, updatedAt: -1 }).lean(),
    TestAttempt.find({
      userId,
      stream,
      status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
    })
      .sort({ submittedAt: -1, createdAt: -1 })
      .select("title mode submittedAt createdAt items detailedResults")
      .limit(20)
      .lean(),
    User.findById(userId).select("bookmarks").lean(),
  ]);

  const bookmarkSet = new Set((userDoc?.bookmarks || []).map((b) => b.toString()));

  // Compute global stats across all MistakeEntries in this stream
  const subjMap = new Map();
  const topicMap = new Map();
  const catMap = new Map(MISTAKE_CATEGORIES.map((c) => [c, 0]));
  const qtypeMap = new Map([["MCQ", 0], ["MSQ", 0], ["NAT", 0]]);

  let totalIncorrectCount = 0;
  let unresolvedCount = 0;
  let resolvedCount = 0;
  let bookmarkedCount = 0;
  let totalMarksLost = 0;
  let totalNegativeDeducted = 0;

  const now = new Date();
  const revisionDue = [];
  const revisionUpcoming = [];

  for (const m of allEntries) {
    m.isBookmarked = Boolean(m.isBookmarked || bookmarkSet.has(m.questionId.toString()));
    const isIncorrect = m.entryKind === "INCORRECT" || m.wrongCount > 0;
    if (isIncorrect) totalIncorrectCount += 1;
    if (m.resolved) resolvedCount += 1;
    else unresolvedCount += 1;
    if (m.isBookmarked) bookmarkedCount += 1;
    totalMarksLost += Number(m.marksLost || 0);
    totalNegativeDeducted += Number(m.negativeDeducted || 0);

    const cat = normalizeCategory(m.errorCategory);
    catMap.set(cat, (catMap.get(cat) || 0) + 1);
    qtypeMap.set(m.qtype || "MCQ", (qtypeMap.get(m.qtype || "MCQ") || 0) + 1);

    if (!subjMap.has(m.subject)) {
      subjMap.set(m.subject, {
        subject: m.subject,
        count: 0,
        unresolved: 0,
        resolved: 0,
        marksLost: 0,
        categories: {},
      });
    }
    const ss = subjMap.get(m.subject);
    ss.count += 1;
    if (m.resolved) ss.resolved += 1;
    else ss.unresolved += 1;
    ss.marksLost = Number((ss.marksLost + Number(m.marksLost || 0)).toFixed(2));
    ss.categories[cat] = (ss.categories[cat] || 0) + 1;

    const topLabel = m.subtopic && m.subtopic !== m.subject ? m.subtopic : m.topic;
    const tKey = `${m.subject}::${topLabel}`;
    if (!topicMap.has(tKey)) {
      topicMap.set(tKey, {
        subject: m.subject,
        topic: topLabel,
        count: 0,
        unresolved: 0,
        marksLost: 0,
      });
    }
    const ts = topicMap.get(tKey);
    ts.count += 1;
    if (!m.resolved) ts.unresolved += 1;
    ts.marksLost = Number((ts.marksLost + Number(m.marksLost || 0)).toFixed(2));

    if (!m.resolved && m.nextRevisionAt) {
      if (new Date(m.nextRevisionAt).getTime() <= now.getTime()) {
        revisionDue.push(m);
      } else {
        revisionUpcoming.push(m);
      }
    }
  }

  const bySubject = [...subjMap.values()]
    .map((s) => {
      const topCat = Object.entries(s.categories).sort((a, b) => b[1] - a[1])[0]?.[0] || "Conceptual Error";
      return { ...s, topCategory: topCat };
    })
    .sort((a, b) => b.count - a.count);

  const byTopic = [...topicMap.values()].sort((a, b) => b.count - a.count);

  // Separate unanswered (skipped) questions cleanly without mixing into mistakes
  const unattemptedMap = new Map();
  const unattemptedQIds = [];
  for (const att of recentAttempts) {
    const itemByOrder = new Map((att.items || []).map((it) => [it.order, it]));
    for (const r of att.detailedResults || []) {
      if (r.isAttempted || r.isMTA) continue;
      const qid = r.questionId?.toString();
      if (!qid || unattemptedMap.has(qid)) continue;
      const item = itemByOrder.get(r.order);
      unattemptedMap.set(qid, {
        questionId: qid,
        attemptId: att._id,
        testTitle: att.title,
        examType: att.mode,
        attemptDate: att.submittedAt || att.createdAt,
        subject: item?.subject || "",
        topic: item?.topic || "",
        subtopic: item?.subtopic || "",
        qtype: item?.qtype || "MCQ",
        marks: item?.marks || 1,
        isBookmarked: bookmarkSet.has(qid),
      });
      unattemptedQIds.push(qid);
    }
  }
  if (unattemptedQIds.length > 0) {
    const qDocs = await Question.find({ _id: { $in: unattemptedQIds.slice(0, 40) } })
      .select("uid year stemHtml options answerKey explanationHtml")
      .lean();
    const qById = new Map(qDocs.map((q) => [q._id.toString(), q]));
    for (const qid of unattemptedMap.keys()) {
      const q = qById.get(qid);
      if (q) {
        Object.assign(unattemptedMap.get(qid), {
          uid: q.uid,
          year: q.year,
          stemHtml: q.stemHtml,
          correctAnswer: q.answerKey,
          explanationHtml: q.explanationHtml,
        });
      }
    }
  }

  // Apply filters for the returned mistake list
  const statusFilter = (query.status || "all").toLowerCase();
  const subjFilter = query.subject || "";
  const catFilter = query.errorCategory || "";
  const qtypeFilter = query.qtype || "";
  const fromMs = query.fromDate ? new Date(query.fromDate).getTime() : null;
  const toMs = query.toDate ? new Date(`${query.toDate}T23:59:59.999Z`).getTime() : null;

  const filtered = allEntries.filter((m) => {
    if (statusFilter === "unresolved" && m.resolved) return false;
    if (statusFilter === "resolved" && !m.resolved) return false;
    if (statusFilter === "bookmarked" && !m.isBookmarked) return false;
    if (subjFilter && m.subject !== subjFilter) return false;
    if (catFilter && m.errorCategory !== catFilter) return false;
    if (qtypeFilter && m.qtype !== qtypeFilter) return false;
    if (fromMs && !Number.isNaN(fromMs) && new Date(m.attemptDate).getTime() < fromMs) return false;
    if (toMs && !Number.isNaN(toMs) && new Date(m.attemptDate).getTime() > toMs) return false;
    return true;
  });

  return {
    stream,
    summary: {
      totalMistakes: allEntries.length,
      incorrectMistakes: totalIncorrectCount,
      unresolved: unresolvedCount,
      resolved: resolvedCount,
      bookmarked: bookmarkedCount,
      totalMarksLost: Number(totalMarksLost.toFixed(2)),
      totalNegativeDeducted: Number(totalNegativeDeducted.toFixed(2)),
      revisionDueCount: revisionDue.length,
      unattemptedCount: unattemptedMap.size,
    },
    stats: {
      bySubject,
      byTopic,
      byCategory: [...catMap.entries()].map(([category, count]) => ({ category, count })),
      byQtype: [...qtypeMap.entries()].map(([qtype, count]) => ({ qtype, count })),
    },
    revisionSchedule: {
      due: revisionDue.slice(0, 15),
      upcoming: revisionUpcoming
        .sort((a, b) => new Date(a.nextRevisionAt).getTime() - new Date(b.nextRevisionAt).getTime())
        .slice(0, 15),
    },
    mistakes: filtered,
    unattempted: [...unattemptedMap.values()].slice(0, 40),
  };
}

export async function updateMistakeEntry(userId, entryOrQuestionId, patch = {}) {
  const query = {
    userId,
    $or: [{ _id: entryOrQuestionId }, { questionId: entryOrQuestionId }],
  };
  if (patch.stream === "CS") {
    query.stream = "CS";
  }

  let entry = await MistakeEntry.findOne(query);
  if (!entry) {
    // Allow updating/creating when invoked with a Question ID
    const q = await Question.findById(entryOrQuestionId).lean();
    if (!q) {
      const err = new Error("Mistake entry not found");
      err.status = 404;
      throw err;
    }
    const stream = "CS";
    await syncUserMistakes(userId, stream);
    entry = await MistakeEntry.findOne({ userId, questionId: q._id, stream });
    if (!entry) {
      const created = await bookmarkQuestionToNotebook(userId, {
        questionId: q._id,
        stream,
        errorCategory: patch.errorCategory,
        notes: patch.notes,
      });
      entry = await MistakeEntry.findById(created._id);
    }
  }

  if (patch.errorCategory !== undefined) {
    entry.errorCategory = normalizeCategory(patch.errorCategory);
  }
  if (patch.notes !== undefined) {
    entry.notes = String(patch.notes).slice(0, 1500);
  }
  if (patch.isBookmarked !== undefined) {
    entry.isBookmarked = Boolean(patch.isBookmarked);
  }
  if (patch.resolved !== undefined) {
    entry.resolved = Boolean(patch.resolved);
    entry.resolvedAt = entry.resolved ? new Date() : null;
    if (entry.resolved) {
      entry.nextRevisionAt = null;
    } else if (!entry.nextRevisionAt) {
      entry.nextRevisionAt = addDays(new Date(), REVISION_INTERVALS_DAYS[0]);
    }
  }
  if (patch.markRevised) {
    const nextStage = Math.min(REVISION_INTERVALS_DAYS.length - 1, (entry.revisionStage || 0) + 1);
    entry.revisionStage = nextStage;
    entry.revisionCount = (entry.revisionCount || 0) + 1;
    entry.lastRevisedAt = new Date();
    entry.nextRevisionAt = addDays(new Date(), REVISION_INTERVALS_DAYS[nextStage]);
  }
  if (patch.nextRevisionAt !== undefined) {
    entry.nextRevisionAt = patch.nextRevisionAt ? new Date(patch.nextRevisionAt) : null;
  }

  await entry.save();
  return entry.toObject();
}
