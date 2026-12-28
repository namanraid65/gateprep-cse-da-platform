import { User } from "../models/User.js";
import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { MistakeEntry } from "../models/MistakeEntry.js";
import { FormulaNote } from "../models/FormulaNote.js";
import { SyllabusProgress } from "../models/SyllabusProgress.js";
import { isOfficialCs2027Entry } from "./cs2027SyllabusAllowlist.js";

/**
 * Non-destructive database integrity auditor.
 * NEVER modifies or deletes suspicious records — returns a structured report for human review.
 */
export async function runDataIntegrityChecks() {
  const issues = [];
  const [
    userIdDocs,
    questionIdDocs,
    dupUidAgg,
    attempts,
    usersWithBookmarks,
    mistakes,
    notes,
    syllabusDocs,
  ] = await Promise.all([
    User.find({}).select("_id").lean(),
    Question.find({}).select("_id uid").lean(),
    Question.aggregate([{ $group: { _id: "$uid", count: { $sum: 1 } } }, { $match: { count: { $gt: 1 } } }]),
    TestAttempt.find({})
      .select("_id userId status items.questionId detailedResults.marksAwarded summary.correctCount summary.incorrectCount summary.unattemptedCount summary.marksObtained")
      .lean(),
    User.find({ "bookmarks.0": { $exists: true } }).select("_id bookmarks").lean(),
    MistakeEntry.find({}).select("_id userId questionId").lean(),
    FormulaNote.find({}).select("_id userId").lean(),
    SyllabusProgress.find({}).select("_id userId entries.subject entries.topic entries.subtopic").lean(),
  ]);

  const userIds = new Set(userIdDocs.map((u) => String(u._id)));
  const questionIds = new Set(questionIdDocs.map((q) => String(q._id)));

  // 1. Duplicate Question UIDs
  for (const d of dupUidAgg) {
    issues.push({ type: "DUPLICATE_QUESTION_UID", severity: "HIGH", recordId: String(d._id), detail: `Found ${d.count} records sharing UID` });
  }

  // 2. TestAttempt user refs, question refs & submitted score consistency
  let orphanedAttemptUsers = 0;
  let orphanedAttemptQuestions = 0;
  let inconsistentScores = 0;
  for (const att of attempts) {
    if (!userIds.has(String(att.userId))) {
      orphanedAttemptUsers += 1;
      issues.push({ type: "ORPHANED_ATTEMPT_USER", severity: "HIGH", recordId: String(att._id), detail: "TestAttempt references missing User" });
    }
    for (const it of att.items || []) {
      if (it.questionId && !questionIds.has(String(it.questionId))) {
        orphanedAttemptQuestions += 1;
        issues.push({ type: "ORPHANED_ATTEMPT_QUESTION", severity: "MEDIUM", recordId: String(att._id), detail: `Missing Question ${it.questionId}` });
        break;
      }
    }
    if (att.status === "SUBMITTED" || att.status === "AUTO_SUBMITTED") {
      const sm = att.summary || {};
      const detSum = (att.detailedResults || []).reduce((acc, r) => acc + Number(r.marksAwarded || 0), 0);
      if (
        Array.isArray(att.detailedResults) &&
        att.detailedResults.length > 0 &&
        Math.abs(detSum - Number(sm.marksObtained || 0)) > 0.05
      ) {
        inconsistentScores += 1;
        issues.push({
          type: "INCONSISTENT_ATTEMPT_MARKS",
          severity: "HIGH",
          recordId: String(att._id),
          detail: `summary.marksObtained=${sm.marksObtained} vs sum(detailedResults)=${detSum.toFixed(2)}`,
        });
      }
    }
  }

  // 3. Invalid User bookmark refs
  let invalidBookmarks = 0;
  for (const u of usersWithBookmarks) {
    for (const bm of u.bookmarks || []) {
      if (!questionIds.has(String(bm))) {
        invalidBookmarks += 1;
        issues.push({ type: "INVALID_BOOKMARK_REF", severity: "LOW", recordId: String(u._id), detail: `Missing Question ${bm}` });
      }
    }
  }

  // 4. Orphaned MistakeEntry refs
  let orphanedMistakes = 0;
  for (const m of mistakes) {
    if (!userIds.has(String(m.userId)) || !questionIds.has(String(m.questionId))) {
      orphanedMistakes += 1;
      issues.push({ type: "ORPHANED_MISTAKE_ENTRY", severity: "MEDIUM", recordId: String(m._id), detail: "MistakeEntry references missing User or Question" });
    }
  }

  // 5. Orphaned FormulaNote refs
  let orphanedNotes = 0;
  for (const n of notes) {
    if (!userIds.has(String(n.userId))) {
      orphanedNotes += 1;
      issues.push({ type: "ORPHANED_FORMULA_NOTE", severity: "LOW", recordId: String(n._id), detail: "FormulaNote references missing User" });
    }
  }

  // 6. SyllabusProgress non-CS-2027 topic references
  let invalidSyllabusEntries = 0;
  for (const sp of syllabusDocs) {
    for (const e of sp.entries || []) {
      if (!isOfficialCs2027Entry(e.subject, e.topic, e.subtopic)) {
        invalidSyllabusEntries += 1;
        issues.push({
          type: "NON_CS2027_SYLLABUS_ENTRY",
          severity: "LOW",
          recordId: String(sp._id),
          detail: `${e.subject} / ${e.topic} / ${e.subtopic}`,
        });
      }
    }
  }

  return {
    healthy: issues.length === 0,
    checkedAt: new Date().toISOString(),
    counts: {
      users: userIds.size,
      questions: questionIds.size,
      attempts: attempts.length,
      mistakes: mistakes.length,
      notes: notes.length,
      duplicateQuestionUids: dupUidAgg.length,
      orphanedAttemptUsers,
      orphanedAttemptQuestions,
      inconsistentScores,
      invalidBookmarks,
      orphanedMistakes,
      orphanedNotes,
      invalidSyllabusEntries,
    },
    issueCount: issues.length,
    issues: issues.slice(0, 100),
    nonDestructive: true,
  };
}
