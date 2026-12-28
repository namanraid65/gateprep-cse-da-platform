import { TestAttempt } from "../models/TestAttempt.js";
import { Question } from "../models/Question.js";
import { checkAndEnforceDeadline, isStrictExamMode } from "./timerService.js";

/**
 * Returns the Sets of Mongo ObjectId strings and UID strings for all unchecked questions
 * currently inside the user's active IN_PROGRESS attempts.
 * Auto-finalizes any expired strict exams first so finished exams never keep questions locked.
 */
export async function getActiveHiddenQuestionSets(userId) {
  const activeAttempts = await TestAttempt.find({
    userId,
    status: "IN_PROGRESS",
  });

  const now = new Date();
  const idSet = new Set();

  for (const att of activeAttempts) {
    const expired = await checkAndEnforceDeadline(att, now);
    if (expired || att.status !== "IN_PROGRESS") continue;
    const isPractice = Boolean(att.isPracticeMode) || !isStrictExamMode(att.mode);
    for (const it of att.items || []) {
      if (isPractice && it.checked) continue;
      if (it.questionId) idSet.add(it.questionId.toString());
    }
  }

  const uidSet = new Set();
  if (idSet.size > 0) {
    const qDocs = await Question.find({ _id: { $in: [...idSet] } }).select("uid").lean();
    for (const q of qDocs) {
      if (q.uid) uidSet.add(q.uid);
    }
  }

  return { idSet, uidSet };
}

export function redactQuestionDoc(q, idSet) {
  if (!q || !idSet || idSet.size === 0) return q;
  const qid = q._id ? q._id.toString() : q.questionId ? q.questionId.toString() : "";
  if (!qid || !idSet.has(qid)) return q;
  const {
    answerKey,
    correctAnswer,
    natMin,
    natMax,
    explanationHtml,
    distractorNotes,
    ...safe
  } = q;
  return {
    ...safe,
    answerHidden: true,
    answerHiddenReason: "Answer hidden while this question is in your active test.",
  };
}

export function redactRagItem(item, uidSet) {
  if (!item || !uidSet || uidSet.size === 0 || !item.uid || !uidSet.has(item.uid)) return item;
  const {
    answer_key,
    explanation_text,
    concept_text,
    steps_text,
    ...safe
  } = item;
  return {
    ...safe,
    answerHidden: true,
    answer_key: "[Hidden during active test]",
    explanation_text: "Hidden while this question is in your active test.",
  };
}
