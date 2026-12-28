import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { SyllabusProgress } from "../models/SyllabusProgress.js";
import { getActiveSyllabusConfig } from "./syllabusService.js";

export function makeSubtopicKey(subject, topic, subtopic) {
  return `${subject}::${topic}::${subtopic}`;
}

export function normalizeCompletionRule(rule = {}) {
  const requireConcept = rule.requireConcept !== undefined ? Boolean(rule.requireConcept) : true;
  const requirePyq = rule.requirePyq !== undefined ? Boolean(rule.requirePyq) : true;
  const requireTopicTest = rule.requireTopicTest !== undefined ? Boolean(rule.requireTopicTest) : true;

  // Ensure at least one genuine verification milestone (never completion from lecture alone)
  const safeConcept = requireConcept || (!requirePyq && !requireTopicTest);
  const minPyqsRequired = Math.min(50, Math.max(1, Number(rule.minPyqsRequired) || 1));
  const minTestAccuracy = Math.min(100, Math.max(0, Number(rule.minTestAccuracy) || 0));

  let preset = "CUSTOM";
  if (safeConcept && requirePyq && requireTopicTest) preset = "ALL_THREE";
  else if (safeConcept && requirePyq && !requireTopicTest) preset = "CONCEPT_AND_PYQ";
  else if (!safeConcept && requirePyq && requireTopicTest) preset = "PYQ_AND_TEST";

  return {
    preset,
    requireConcept: safeConcept,
    requirePyq,
    requireTopicTest,
    minPyqsRequired,
    minTestAccuracy,
  };
}

/**
 * Computes canonical subtopic status.
 * Watching a lecture alone NEVER marks a topic Completed.
 */
export function resolveSubtopicStatus(entry = {}, autoStats = {}, rule = {}) {
  const normRule = normalizeCompletionRule(rule);
  const now = new Date();

  const lectureWatched = Boolean(entry.lectureWatched);
  const conceptDone = Boolean(entry.conceptCompleted);
  const autoPyqDone = (autoStats.pyqsSolved || 0) >= normRule.minPyqsRequired;
  const pyqDone = Boolean(entry.pyqPracticed) || autoPyqDone;

  const autoTestDone =
    (autoStats.topicTestsCount || 0) >= 1 &&
    (normRule.minTestAccuracy <= 0 || (autoStats.accuracy || 0) >= normRule.minTestAccuracy);
  const topicTestDone = Boolean(entry.topicTestCompleted) || autoTestDone;

  const ruleSatisfied =
    (!normRule.requireConcept || conceptDone) &&
    (!normRule.requirePyq || pyqDone) &&
    (!normRule.requireTopicTest || topicTestDone);

  const isRevisionDue = Boolean(entry.revisionDueAt && new Date(entry.revisionDueAt).getTime() <= now.getTime());

  let status = "Not Started";
  if (entry.revisionRequired || isRevisionDue) {
    status = "Revision Required";
  } else if (ruleSatisfied) {
    status = "Completed";
  } else if (
    lectureWatched ||
    conceptDone ||
    pyqDone ||
    topicTestDone ||
    (autoStats.questionsAttempted || 0) > 0 ||
    entry.targetDate
  ) {
    status = "Learning";
  }

  return {
    status,
    effectiveConcept: conceptDone,
    effectivePyq: pyqDone,
    effectiveTopicTest: topicTestDone,
    ruleSatisfied,
  };
}

async function aggregateAttemptActivity(userId, stream) {
  const attempts = await TestAttempt.find({
    userId,
    stream,
    status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
  })
    .select("mode items detailedResults submittedAt createdAt")
    .lean();

  if (!attempts.length) return new Map();

  const allQIds = new Set();
  for (const att of attempts) {
    for (const it of att.items || []) {
      if (it.questionId) allQIds.add(it.questionId.toString());
    }
  }
  const pyqIdSet = new Set(
    (
      await Question.find({ _id: { $in: [...allQIds] }, sourceType: "PYQ" })
        .select("_id")
        .lean()
    ).map((q) => q._id.toString())
  );

  const statsMap = new Map(); // `${subject}::${subtopic}` -> stats
  for (const att of attempts) {
    const isTopicDrill = ["TOPIC", "SUBJECT", "CUSTOM", "ADAPTIVE"].includes(att.mode);
    const resultByOrder = new Map((att.detailedResults || []).map((r) => [r.order, r]));
    const subtopicsTouchedInAttempt = new Set();

    for (const it of att.items || []) {
      const res = resultByOrder.get(it.order);
      if (!res?.isAttempted) continue;
      const key = `${it.subject}::${it.subtopic || it.topic}`;
      if (!statsMap.has(key)) {
        statsMap.set(key, {
          questionsAttempted: 0,
          correct: 0,
          incorrect: 0,
          pyqsSolved: 0,
          topicTestsCount: 0,
          accuracy: 0,
          lastAttemptedAt: null,
        });
      }
      const st = statsMap.get(key);
      st.questionsAttempted += 1;
      if (res.isCorrect) st.correct += 1;
      else st.incorrect += 1;
      if (pyqIdSet.has(it.questionId?.toString())) {
        st.pyqsSolved += 1;
      }
      const dt = att.submittedAt || att.createdAt;
      if (!st.lastAttemptedAt || new Date(dt) > new Date(st.lastAttemptedAt)) {
        st.lastAttemptedAt = dt;
      }
      subtopicsTouchedInAttempt.add(key);
    }

    if (isTopicDrill) {
      for (const k of subtopicsTouchedInAttempt) {
        statsMap.get(k).topicTestsCount += 1;
      }
    }
  }

  for (const st of statsMap.values()) {
    const denom = st.correct + st.incorrect;
    st.accuracy = denom > 0 ? Number(((st.correct / denom) * 100).toFixed(1)) : 0;
  }
  return statsMap;
}

export async function getOrCreateSyllabusProgress(userId) {
  const validStream = "CS";
  let doc = await SyllabusProgress.findOne({ userId, stream: validStream });
  if (!doc) {
    try {
      doc = await SyllabusProgress.findOneAndUpdate(
        { userId, stream: validStream },
        { $setOnInsert: { userId, stream: validStream, completionRule: normalizeCompletionRule({}) } },
        { upsert: true, new: true }
      );
    } catch (err) {
      if (err?.code === 11000) {
        doc = await SyllabusProgress.findOne({ userId, stream: validStream });
      } else {
        throw err;
      }
    }
  }
  return doc;
}

export async function computeStudentSyllabusProgress(userId) {
  const validStream = "CS";
  const [config, progressDoc, autoStatsMap, countsAgg] = await Promise.all([
    getActiveSyllabusConfig(validStream),
    getOrCreateSyllabusProgress(userId, validStream),
    aggregateAttemptActivity(userId, validStream),
    Question.aggregate([
      { $match: { isValidated: true, streams: validStream } },
      { $group: { _id: { subject: "$subject", topic: "$topic", subtopic: "$subtopic" }, count: { $sum: 1 } } },
    ]),
  ]);

  const bankCountMap = new Map(
    countsAgg.map((r) => [makeSubtopicKey(r._id.subject, r._id.topic, r._id.subtopic), r.count])
  );
  const entryMap = new Map((progressDoc.entries || []).map((e) => [e.key, e]));
  const rule = normalizeCompletionRule(progressDoc.completionRule?.toObject ? progressDoc.completionRule.toObject() : progressDoc.completionRule);
  const subjectTargetRaw = progressDoc.subjectTargets instanceof Map
    ? Object.fromEntries(progressDoc.subjectTargets.entries())
    : progressDoc.subjectTargets || {};

  const nowMs = Date.now();
  const subjectsOut = [];
  const completedList = [];
  const pendingList = [];
  const revisionDueList = [];
  let outOfSyllabusExcludedCount = 0;

  const overallCounts = {
    totalSubtopics: 0,
    completed: 0,
    learning: 0,
    revisionRequired: 0,
    notStarted: 0,
    overdueCount: 0,
  };

  for (const subj of config.subjects || []) {
    if (!subj.enabled) {
      for (const t of subj.topics || []) {
        outOfSyllabusExcludedCount += (t.subtopics || []).length;
      }
      continue;
    }

    const subjStats = {
      subject: subj.name,
      examWeightMarks: (subj.m1 || 0) + 2 * (subj.m2 || 0),
      targetDate: subjectTargetRaw[subj.name] || null,
      totalSubtopics: 0,
      completed: 0,
      learning: 0,
      revisionRequired: 0,
      notStarted: 0,
      completionPct: 0,
      topics: [],
    };

    for (const top of subj.topics || []) {
      if (!top.enabled) {
        outOfSyllabusExcludedCount += (top.subtopics || []).length;
        continue;
      }

      const topicSubtopics = [];
      let topicCompleted = 0;

      for (const sb of top.subtopics || []) {
        if (!sb.enabled) {
          outOfSyllabusExcludedCount += 1;
          continue;
        }

        const key = makeSubtopicKey(subj.name, top.name, sb.name);
        const saved = entryMap.get(key) || {};
        const autoStats = autoStatsMap.get(`${subj.name}::${sb.name}`) || {
          questionsAttempted: 0,
          correct: 0,
          incorrect: 0,
          pyqsSolved: 0,
          topicTestsCount: 0,
          accuracy: 0,
          lastAttemptedAt: null,
        };

        const resolved = resolveSubtopicStatus(saved, autoStats, rule);
        const isOverdue = Boolean(
          saved.targetDate &&
            resolved.status !== "Completed" &&
            new Date(saved.targetDate).getTime() < nowMs
        );

        const row = {
          key,
          subject: subj.name,
          topic: top.name,
          subtopic: sb.name,
          questionCount: bankCountMap.get(key) || 0,
          lectureWatched: Boolean(saved.lectureWatched),
          conceptCompleted: Boolean(saved.conceptCompleted),
          pyqPracticed: Boolean(saved.pyqPracticed),
          topicTestCompleted: Boolean(saved.topicTestCompleted),
          effectiveConcept: resolved.effectiveConcept,
          effectivePyq: resolved.effectivePyq,
          effectiveTopicTest: resolved.effectiveTopicTest,
          status: resolved.status,
          revisionRequired: Boolean(saved.revisionRequired),
          targetDate: saved.targetDate || null,
          revisionDueAt: saved.revisionDueAt || null,
          lastRevisedAt: saved.lastRevisedAt || null,
          notes: saved.notes || "",
          isOverdue,
          autoStats,
        };

        topicSubtopics.push(row);
        subjStats.totalSubtopics += 1;
        overallCounts.totalSubtopics += 1;
        if (isOverdue) overallCounts.overdueCount += 1;

        if (resolved.status === "Completed") {
          topicCompleted += 1;
          subjStats.completed += 1;
          overallCounts.completed += 1;
          completedList.push(row);
        } else if (resolved.status === "Revision Required") {
          subjStats.revisionRequired += 1;
          overallCounts.revisionRequired += 1;
          revisionDueList.push(row);
        } else if (resolved.status === "Learning") {
          subjStats.learning += 1;
          overallCounts.learning += 1;
          pendingList.push(row);
        } else {
          subjStats.notStarted += 1;
          overallCounts.notStarted += 1;
          pendingList.push(row);
        }
      }

      if (topicSubtopics.length > 0) {
        subjStats.topics.push({
          topic: top.name,
          totalSubtopics: topicSubtopics.length,
          completed: topicCompleted,
          completionPct: Math.round((topicCompleted / topicSubtopics.length) * 100),
          subtopics: topicSubtopics,
        });
      }
    }

    if (subjStats.totalSubtopics > 0) {
      subjStats.completionPct = Number(
        ((subjStats.completed / subjStats.totalSubtopics) * 100).toFixed(1)
      );
      subjectsOut.push(subjStats);
    }
  }

  const completionPct =
    overallCounts.totalSubtopics > 0
      ? Number(((overallCounts.completed / overallCounts.totalSubtopics) * 100).toFixed(1))
      : 0;

  return {
    stream: validStream,
    syllabusTitle: config.title || "GATE CSE 2027",
    examYear: config.examYear || 2027,
    overallTargetDate: progressDoc.overallTargetDate || null,
    completionRule: rule,
    outOfSyllabusExcludedCount,
    overall: {
      ...overallCounts,
      pendingCount: overallCounts.notStarted + overallCounts.learning,
      completionPct,
    },
    subjects: subjectsOut,
    views: {
      completed: completedList,
      pending: pendingList,
      revisionDue: revisionDueList,
    },
  };
}
