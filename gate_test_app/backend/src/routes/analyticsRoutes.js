import express from "express";
import { TestAttempt } from "../models/TestAttempt.js";
import { Question } from "../models/Question.js";
import { StudyPlan } from "../models/StudyPlan.js";
import { requireAuth } from "../middleware/auth.js";
import { buildBlueprintFromConfig, getActiveSyllabusConfig, getInSyllabusMongoConditions } from "../services/syllabusService.js";
import { computeStudentSyllabusProgress } from "../services/syllabusProgressService.js";
import { buildDailyStudyOverview } from "../services/studyPlanService.js";

const router = express.Router();

const MIN_TOPIC_SAMPLE = 3;
const MIN_READINESS_ATTEMPTS = 20;
const MIN_READINESS_SUBJECTS = 3;
const MIN_SUBJECT_SAMPLE_FOR_READINESS = 3;

export function toIsoDay(dt, tzOffsetMinutes = 0) {
  if (!dt) return null;
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return null;
  const safeOffset = Number.isFinite(Number(tzOffsetMinutes))
    ? Math.max(-840, Math.min(840, Number(tzOffsetMinutes)))
    : 0;
  // Convert UTC timestamp into requested local timezone offset before slicing YYYY-MM-DD
  const shifted = new Date(d.getTime() + safeOffset * 60_000);
  return shifted.toISOString().slice(0, 10);
}

export function computeStudyStreak(dateStrings, nowDate = new Date(), tzOffsetMinutes = 0) {
  const daySet = new Set(dateStrings.filter(Boolean));
  const todayKey = toIsoDay(nowDate, tzOffsetMinutes);
  const studiedToday = daySet.has(todayKey);
  const sortedDays = [...daySet].sort();
  const lastActiveStudyDate = sortedDays.length > 0 ? sortedDays[sortedDays.length - 1] : null;

  let cursorMs = nowDate.getTime() + (Number.isFinite(Number(tzOffsetMinutes)) ? Math.max(-840, Math.min(840, Number(tzOffsetMinutes))) : 0) * 60_000;
  if (!studiedToday) {
    cursorMs -= 86_400_000;
  }
  let streak = 0;
  while (daySet.has(new Date(cursorMs).toISOString().slice(0, 10))) {
    streak += 1;
    cursorMs -= 86_400_000;
  }
  return {
    studyStreakDays: streak,
    studiedToday,
    activeDaysTotal: daySet.size,
    lastActiveStudyDate,
  };
}

export function classifyTopicPerformance({ attempted, accuracy, trendDelta }) {
  if (attempted < MIN_TOPIC_SAMPLE) return "Insufficient Data";
  if (accuracy >= 75) return "Strong";
  if (accuracy >= 45 && trendDelta >= 15) return "Improving";
  if (accuracy < 50) return "Weak";
  return "Needs Practice";
}

/**
 * Transparent multi-factor Topic Mastery score (0-100):
 * - Accuracy (50%): core correctness rate on attempted questions
 * - Sample Confidence (20%): ramps linearly from 0 at 0 Qs to 1.0 at >= 15 attempted Qs
 * - Difficulty / Marks Efficiency (15%): net marksObtained / maxMarks (rewards 2-mark Hard mastery & penalizes negative guessing)
 * - Recent Performance & Trend (15%): recentAccuracy + trend stability across multiple attempts
 * Never marks a topic "Mastered" from 1-2 Easy questions alone.
 */
export function computeTopicMastery({ attempted, accuracy, marksObtained, maxMarks, recentAccuracy, trendDelta, sessionsCount = 1 }) {
  if (attempted < MIN_TOPIC_SAMPLE) {
    return {
      masteryScore: null,
      masteryLevel: "Insufficient Data",
      masteryFormula: "Attempt at least 3 questions in this topic to compute a mastery score.",
    };
  }
  const accPart = Math.max(0, Math.min(100, Number(accuracy) || 0)) * 0.5;
  const sampleRatio = Math.min(1, attempted / 15);
  const samplePart = sampleRatio * 100 * 0.2;
  const netRate = maxMarks > 0 ? Math.max(0, Math.min(1, (Number(marksObtained) || 0) / maxMarks)) : (Number(accuracy) || 0) / 100;
  const diffPart = netRate * 100 * 0.15;
  const recVal = Math.max(0, Math.min(100, (Number(recentAccuracy) || Number(accuracy) || 0) + Math.max(-10, Math.min(10, (Number(trendDelta) || 0) * 0.3))));
  const recPart = recVal * 0.15;

  const rawScore = accPart + samplePart + diffPart + recPart;
  const multiSessionCap = sessionsCount >= 2 ? 100 : 84;
  const score = Math.round(Math.min(multiSessionCap, Math.max(0, rawScore)));

  let level = "Novice";
  if (score >= 82 && attempted >= 10 && sessionsCount >= 2) level = "Mastered";
  else if (score >= 68 && attempted >= 5) level = "Proficient";
  else if (score >= 48) level = "Developing";

  return {
    masteryScore: score,
    masteryLevel: level,
    masteryBreakdown: {
      accuracyContribution: Number(accPart.toFixed(1)),
      sampleConfidenceContribution: Number(samplePart.toFixed(1)),
      marksDifficultyContribution: Number(diffPart.toFixed(1)),
      recentTrendContribution: Number(recPart.toFixed(1)),
      sessionsCount,
    },
  };
}

export function computeGateReadiness({
  blueprint,
  subjAgg,
  totalAttempted,
  fullMockPcts,
}) {
  const maxBlueprintScore = blueprint.totalMarks || 100;
  const totalSubjects = blueprint.sections.length;
  let weightedRateSum = 0;
  let coveredWeight = 0;
  let coveredSubjects = 0;

  for (const sec of blueprint.sections) {
    const sp = subjAgg.get(sec.subject);
    const spAttempted = sp ? sp.correct + sp.incorrect : 0;
    if (sp && sp.maxMarks > 0 && spAttempted >= MIN_SUBJECT_SAMPLE_FOR_READINESS) {
      coveredSubjects += 1;
      const netRate = Math.max(0, Math.min(1, sp.marksObtained / sp.maxMarks));
      weightedRateSum += sec.marks * netRate;
      coveredWeight += sec.marks;
    }
  }

  const fullMocksCompleted = fullMockPcts.length;
  const recentMocks = fullMockPcts.slice(-3);
  const actualMockAverage =
    recentMocks.length > 0
      ? Number((recentMocks.reduce((a, b) => a + b, 0) / recentMocks.length).toFixed(1))
      : null;

  const meetsMinimum =
    totalAttempted >= MIN_READINESS_ATTEMPTS && coveredSubjects >= MIN_READINESS_SUBJECTS;

  if (!meetsMinimum) {
    return {
      calibrated: false,
      projectedScore: 0,
      maxScore: maxBlueprintScore,
      band: "Insufficient Data",
      confidence: "Insufficient",
      actualMockAverage,
      fullMocksCompleted,
      coveredSubjects,
      totalSubjects,
      totalAttempted,
      minRequiredAttempts: MIN_READINESS_ATTEMPTS,
      minRequiredSubjects: MIN_READINESS_SUBJECTS,
      reason: `Complete at least ${MIN_READINESS_ATTEMPTS} attempted questions across ${MIN_READINESS_SUBJECTS}+ CS subjects (currently ${totalAttempted} Qs across ${coveredSubjects} qualified subjects).`,
      disclaimer: "Readiness is an estimate from practice evidence, never a guaranteed GATE score or rank.",
    };
  }

  // Coverage-scaled subject estimate avoids projecting 100/100 from partial coverage
  const subjectEstimate = Number(weightedRateSum.toFixed(1));
  const coverageRatio = maxBlueprintScore > 0 ? Math.min(1, coveredWeight / maxBlueprintScore) : 0;
  const blendedScore =
    actualMockAverage !== null
      ? Number((0.5 * actualMockAverage + 0.5 * subjectEstimate).toFixed(1))
      : Number((subjectEstimate * (0.65 + 0.35 * coverageRatio)).toFixed(1));
  const projectedScore = Math.max(0, Math.min(maxBlueprintScore, blendedScore));

  let confidence = "Low";
  if (fullMocksCompleted >= 2 && coveredSubjects >= 9 && totalAttempted >= 130) {
    confidence = "High";
  } else if (fullMocksCompleted >= 1 && coveredSubjects >= 6 && totalAttempted >= 65) {
    confidence = "Moderate";
  }

  const band =
    projectedScore >= 65
      ? "Strong Estimate"
      : projectedScore >= 45
      ? "Competitive Estimate"
      : projectedScore >= 25
      ? "Building"
      : "Early Stage";

  return {
    calibrated: true,
    projectedScore,
    maxScore: maxBlueprintScore,
    band,
    confidence,
    actualMockAverage,
    fullMocksCompleted,
    coveredSubjects,
    totalSubjects,
    totalAttempted,
    minRequiredAttempts: MIN_READINESS_ATTEMPTS,
    minRequiredSubjects: MIN_READINESS_SUBJECTS,
    reason:
      actualMockAverage !== null
        ? `Blended 50/50 from recent full mock average (${actualMockAverage}%) and ${coveredSubjects}/${totalSubjects} CS subjects.`
        : `Estimated from ${coveredSubjects}/${totalSubjects} CS subjects with ≥${MIN_SUBJECT_SAMPLE_FOR_READINESS} attempted Qs each. Complete a 65-Q full mock to raise reliability.`,
    disclaimer: "Readiness is an estimate from practice evidence, never a guaranteed GATE score or rank.",
  };
}

router.get("/overview", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const tzOffsetMinutes =
      req.query.tzOffsetMinutes !== undefined ? Number(req.query.tzOffsetMinutes) : 0;

    // Fetch only needed fields (omit heavy detailedResults & proctoring.events)
    // Deduplicate StudyPlan & SyllabusProgress reads instead of refetching inside buildDailyStudyOverview
    const [attempts, activePlan, config, syllabusData] = await Promise.all([
      TestAttempt.find({
        userId: req.user._id,
        status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
      })
        .select("title mode stream status submittedAt createdAt summary items.questionId items.subject items.subtopic items.topic items.status items.timeSpentSeconds")
        .sort({ submittedAt: 1, createdAt: 1 })
        .lean(),
      StudyPlan.findOne({ userId: req.user._id, status: "ACTIVE" }).sort({ createdAt: -1 }).lean(),
      getActiveSyllabusConfig(stream),
      computeStudentSyllabusProgress(req.user._id, stream),
    ]);
    const plannerOverview = await buildDailyStudyOverview(req.user._id, stream, undefined, {
      activePlan,
      syllabusData,
    });

    const inSyllabusClauses = getInSyllabusMongoConditions(config);
    const activeFilter = {
      isValidated: true,
      streams: stream,
      ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
    };
    const [totalBankQuestions, totalAllValidated] = await Promise.all([
      Question.countDocuments(activeFilter),
      Question.countDocuments({ isValidated: true }),
    ]);
    const legacyCount = Math.max(0, totalAllValidated - totalBankQuestions);

    const enabledSubtopics = new Set();
    const enabledSubjects = new Set();
    for (const s of config.subjects || []) {
      if (!s.enabled) continue;
      enabledSubjects.add(s.name);
      for (const t of s.topics || []) {
        if (!t.enabled) continue;
        for (const sb of t.subtopics || []) {
          if (sb.enabled) enabledSubtopics.add(`${s.name}::${sb.name}`);
        }
      }
    }
    const totalSubtopicsCount = syllabusData?.overall?.totalSubtopics || enabledSubtopics.size;

    // Genuine study activity ONLY — passive dashboard views and AI Tutor chats do NOT count toward streak
    const activityDates = [
      ...attempts.map((a) => toIsoDay(a.submittedAt || a.createdAt, tzOffsetMinutes)),
      ...(activePlan?.tasks || [])
        .filter((t) => t.completed && t.completedAt)
        .map((t) => toIsoDay(t.completedAt, tzOffsetMinutes)),
      ...(syllabusData?.views?.completed || [])
        .filter((s) => s.updatedAt)
        .map((s) => toIsoDay(s.updatedAt, tzOffsetMinutes)),
    ];
    const streakInfo = computeStudyStreak(activityDates, new Date(), tzOffsetMinutes);

    const todayIso = toIsoDay(new Date(), tzOffsetMinutes);
    let dailyGoal = null;
    let todayRevisionTasks = [];
    let upcomingMock = null;
    let nextPlanTask = null;

    if (activePlan && Array.isArray(activePlan.tasks) && activePlan.tasks.length > 0) {
      const todaysExact = activePlan.tasks.filter((t) => t.scheduledDate === todayIso);
      const pendingTodayOrFuture = activePlan.tasks.filter(
        (t) => !t.completed && (!t.scheduledDate || t.scheduledDate >= todayIso)
      );
      const firstPendingDay = pendingTodayOrFuture[0]?.day;
      const activeDayTasks =
        todaysExact.length > 0
          ? todaysExact
          : firstPendingDay !== undefined
          ? activePlan.tasks.filter((t) => !t.completed && t.day === firstPendingDay)
          : [];

      const completedMins = activeDayTasks.filter((t) => t.completed).reduce((a, b) => a + (b.estimatedMinutes || 0), 0);
      const scheduledMins = activeDayTasks.reduce((a, b) => a + (b.estimatedMinutes || 0), 0);
      dailyGoal = {
        planId: activePlan._id,
        planTitle: activePlan.title,
        targetMinutes: activePlan.dailyMinutes || scheduledMins || 60,
        scheduledMinutes: scheduledMins,
        completedMinutes: completedMins,
        completedTasks: activeDayTasks.filter((t) => t.completed).length,
        totalTasks: activeDayTasks.length,
        isExactToday: todaysExact.length > 0,
        tasks: activeDayTasks,
      };

      todayRevisionTasks = activePlan.tasks
        .filter((t) => !t.completed && (t.scheduledDate === todayIso || t.activityType === "SPACED_REVISION" || t.activityType === "TIMED_DRILL"))
        .slice(0, 4);

      nextPlanTask = pendingTodayOrFuture[0] || activePlan.tasks.find((t) => !t.completed) || null;
      const nextMockTask = activePlan.tasks.find((t) => !t.completed && t.activityType === "MOCK_CHECKPOINT");
      if (nextMockTask) {
        upcomingMock = {
          title: nextMockTask.title,
          scheduledDate: nextMockTask.scheduledDate,
          day: nextMockTask.day,
          estimatedMinutes: nextMockTask.estimatedMinutes,
          fromPlan: true,
        };
      }
    }

    const blueprint = buildBlueprintFromConfig(config);
    const syllabusCompletionPct = syllabusData?.overall?.completionPct ?? 0;
    const syllabusCompletedCount = syllabusData?.overall?.completed ?? 0;

    if (!attempts.length) {
      return res.json({
        stream,
        syllabusProgress: syllabusData?.overall || null,
        plannerOverview,
        kpis: {
          totalTests: 0,
          averageScorePct: 0,
          bestScorePct: 0,
          overallAccuracy: 0,
          totalQuestionsSolved: 0,
          uniqueQuestionsAttempted: 0,
          uniqueCoveragePct: 0,
          totalBankQuestions,
          totalAllValidated,
          legacyCount,
          syllabusCompletionPct,
          completedSubtopics: syllabusCompletedCount,
          totalSubtopicsCount,
          revisionRequiredCount: syllabusData?.overall?.revisionRequired || 0,
          learningCount: syllabusData?.overall?.learning || 0,
          notStartedCount: Math.max(
            0,
            totalSubtopicsCount -
              syllabusCompletedCount -
              (syllabusData?.overall?.learning || 0) -
              (syllabusData?.overall?.revisionRequired || 0)
          ),
          ...streakInfo,
        },
        readiness: computeGateReadiness({
          blueprint,
          subjAgg: new Map(),
          totalAttempted: 0,
          fullMockPcts: [],
        }),
        dailyGoal,
        todayRevisionTasks,
        upcomingMock,
        continueLearning: nextPlanTask
          ? { kind: "plan_task", title: nextPlanTask.title, subject: nextPlanTask.subject, topic: nextPlanTask.topic }
          : null,
        progression: [],
        subjectPerformance: [],
        topicPerformance: [],
        weakTopics: [],
        strongTopics: [],
        mockComparison: [],
        recommendations: [
          "Start with a 15-question Topic Test in Engineering Mathematics or Algorithms to build baseline evidence.",
        ],
        recentTests: [],
      });
    }

    const attemptedQIds = new Set();
    let pctSum = 0;
    let bestPct = -Infinity;
    let totalCorrect = 0;
    let totalIncorrect = 0;
    let totalAttempted = 0;

    const subjAgg = new Map();
    const topicAgg = new Map();
    const progression = [];
    const mockComparison = [];
    const fullMockPcts = [];

    for (const att of attempts) {
      const sm = att.summary || {};
      const pct = Number(sm.percentage || 0);
      pctSum += pct;
      if (pct > bestPct) bestPct = pct;
      totalCorrect += sm.correctCount || 0;
      totalIncorrect += sm.incorrectCount || 0;
      const attAttempted = (sm.correctCount || 0) + (sm.incorrectCount || 0);
      totalAttempted += attAttempted;

      let attAttemptedTimeSum = 0;
      let attAttemptedItemCount = 0;
      for (const it of att.items || []) {
        if (it.status === "ANSWERED" || it.status === "ANSWERED_AND_MARKED") {
          attAttemptedItemCount += 1;
          const sec = Number(it.timeSpentSeconds);
          if (Number.isFinite(sec) && sec >= 0) attAttemptedTimeSum += sec;
          if (!att.stream || att.stream === stream || enabledSubjects.has(it.subject)) {
            attemptedQIds.add(it.questionId.toString());
          }
        }
      }

      // Average response time calculated from ATTEMPTED questions only (excludes unanswered)
      const avgTimePerQ =
        attAttemptedItemCount > 0
          ? Number((attAttemptedTimeSum / attAttemptedItemCount).toFixed(1))
          : attAttempted > 0
          ? Number(((sm.timeTakenSeconds || 0) / attAttempted).toFixed(1))
          : 0;

      const labelDate = new Date(att.submittedAt || att.createdAt).toLocaleDateString("en-IN", {
        day: "2-digit",
        month: "short",
      });

      progression.push({
        attemptId: att._id,
        title: att.title,
        date: labelDate,
        mode: att.mode,
        scorePct: pct,
        marksObtained: sm.marksObtained || 0,
        maxMarks: sm.maxMarks || 0,
        accuracy: sm.accuracy || 0,
        attemptedCount: attAttempted,
        avgTimePerQ,
      });

      if (att.mode === "FULL_MOCK" || att.mode === "PYQ_PAPER") {
        fullMockPcts.push(pct);
        mockComparison.push({
          name: att.title.slice(0, 24),
          marks: sm.marksObtained || 0,
          maxMarks: sm.maxMarks || 100,
          accuracy: sm.accuracy || 0,
          negativeMarks: sm.negativeMarksDeducted || 0,
        });
      }

      for (const s of sm.subjectStats || []) {
        if (!subjAgg.has(s.subject)) {
          subjAgg.set(s.subject, {
            subject: s.subject,
            total: 0,
            attempted: 0,
            correct: 0,
            incorrect: 0,
            marksObtained: 0,
            maxMarks: 0,
            timeSpentSeconds: 0,
          });
        }
        const cur = subjAgg.get(s.subject);
        cur.total += s.total || 0;
        cur.attempted += s.attempted || 0;
        cur.correct += s.correct || 0;
        cur.incorrect += s.incorrect || 0;
        cur.marksObtained += s.marksObtained || 0;
        cur.maxMarks += s.maxMarks || 0;
        cur.timeSpentSeconds += Number.isFinite(Number(s.timeSpentSeconds)) ? Math.max(0, Number(s.timeSpentSeconds)) : 0;
      }

      for (const t of sm.topicStats || []) {
        const key = `${t.subject}::${t.topic}`;
        if (!topicAgg.has(key)) {
          topicAgg.set(key, {
            subject: t.subject,
            topic: t.topic,
            total: 0,
            attempted: 0,
            correct: 0,
            incorrect: 0,
            marksObtained: 0,
            maxMarks: 0,
            timeSpentSeconds: 0,
            history: [],
          });
        }
        const cur = topicAgg.get(key);
        const tDenom = (t.correct || 0) + (t.incorrect || 0);
        cur.total += t.total || 0;
        cur.attempted += tDenom;
        cur.correct += t.correct || 0;
        cur.incorrect += t.incorrect || 0;
        cur.marksObtained += t.marksObtained || 0;
        cur.maxMarks += t.maxMarks || 0;
        cur.timeSpentSeconds += Number.isFinite(Number(t.timeSpentSeconds)) ? Math.max(0, Number(t.timeSpentSeconds)) : 0;
        if (tDenom > 0) {
          cur.history.push((t.correct / tDenom) * 100);
        }
      }
    }

    const subjectPerformance = [...subjAgg.values()].map((s) => {
      const denom = s.correct + s.incorrect;
      return {
        ...s,
        marksObtained: Number(s.marksObtained.toFixed(2)),
        accuracy: denom > 0 ? Number(((s.correct / denom) * 100).toFixed(1)) : 0,
        scorePct: s.maxMarks > 0 ? Number(((s.marksObtained / s.maxMarks) * 100).toFixed(1)) : 0,
        avgTimePerQ: denom > 0 ? Number((s.timeSpentSeconds / denom).toFixed(1)) : 0,
        sampleSufficient: denom >= MIN_TOPIC_SAMPLE,
      };
    });

    const topicPerformance = [...topicAgg.values()].map((t) => {
      const denom = t.correct + t.incorrect;
      const accuracy = denom > 0 ? Number(((t.correct / denom) * 100).toFixed(1)) : 0;
      let trendDelta = 0;
      if (t.history.length >= 2) {
        const mid = Math.floor(t.history.length / 2);
        const early = t.history.slice(0, mid).reduce((a, b) => a + b, 0) / mid;
        const recent = t.history.slice(mid).reduce((a, b) => a + b, 0) / (t.history.length - mid);
        trendDelta = Number((recent - early).toFixed(1));
      }
      const recentAccuracy = t.history.length > 0 ? Number(t.history[t.history.length - 1].toFixed(1)) : 0;
      const classification = classifyTopicPerformance({ attempted: denom, accuracy, trendDelta });
      const mastery = computeTopicMastery({
        attempted: denom,
        accuracy,
        marksObtained: t.marksObtained,
        maxMarks: t.maxMarks,
        recentAccuracy,
        trendDelta,
        sessionsCount: t.history.length,
      });
      return {
        subject: t.subject,
        topic: t.topic,
        total: t.total,
        attempted: denom,
        correct: t.correct,
        incorrect: t.incorrect,
        marksObtained: Number(t.marksObtained.toFixed(2)),
        maxMarks: t.maxMarks,
        timeSpentSeconds: t.timeSpentSeconds,
        accuracy,
        recentAccuracy,
        trendDelta,
        trend: trendDelta >= 10 ? "up" : trendDelta <= -10 ? "down" : "flat",
        classification,
        masteryScore: mastery.masteryScore,
        masteryLevel: mastery.masteryLevel,
        masteryBreakdown: mastery.masteryBreakdown || null,
        avgTimePerQ: denom > 0 ? Number((t.timeSpentSeconds / denom).toFixed(1)) : 0,
      };
    });

    const weakTopics = [...topicPerformance]
      .filter((t) => t.attempted >= MIN_TOPIC_SAMPLE && (t.classification === "Weak" || t.classification === "Needs Practice"))
      .sort((a, b) => a.accuracy - b.accuracy || b.incorrect - a.incorrect)
      .slice(0, 6);

    const strongTopics = [...topicPerformance]
      .filter((t) => t.classification === "Strong")
      .sort((a, b) => b.accuracy - a.accuracy || b.attempted - a.attempted)
      .slice(0, 6);

    const readiness = computeGateReadiness({
      blueprint,
      subjAgg,
      totalAttempted,
      fullMockPcts,
    });

    const lastAttempt = attempts[attempts.length - 1];
    const lastFullMock = [...attempts].reverse().find((a) => a.mode === "FULL_MOCK" || a.mode === "PYQ_PAPER");
    const daysSinceLastMock = lastFullMock
      ? Math.max(0, Math.floor((Date.now() - new Date(lastFullMock.submittedAt || lastFullMock.createdAt).getTime()) / 86400000))
      : null;

    const overallAccuracy =
      totalCorrect + totalIncorrect > 0
        ? Number(((totalCorrect / (totalCorrect + totalIncorrect)) * 100).toFixed(1))
        : 0;

    const recommendations = [];
    if (weakTopics.length > 0) {
      recommendations.push(
        `Focus next on "${weakTopics[0].topic}" (${weakTopics[0].subject}) — ${weakTopics[0].accuracy}% accuracy across ${weakTopics[0].attempted} attempted Qs.`
      );
    }
    const slowTopic = [...topicPerformance]
      .filter((t) => t.attempted >= MIN_TOPIC_SAMPLE)
      .sort((a, b) => b.avgTimePerQ - a.avgTimePerQ)[0];
    if (slowTopic && slowTopic.avgTimePerQ > 75) {
      recommendations.push(
        `Speed drill suggested for "${slowTopic.topic}" (averaging ${slowTopic.avgTimePerQ}s per attempted question across ${slowTopic.attempted} Qs).`
      );
    }
    if (fullMockPcts.length === 0) {
      recommendations.push("Schedule a 180-minute Full Mock Test to build endurance and calibrate readiness reliability.");
    } else if (fullMockPcts.length === 1) {
      recommendations.push("Take a second 180-minute Full Mock Test to compare trends and raise readiness reliability.");
    }
    const actualNegLost = Number(
      attempts.reduce((sum, a) => sum + Number(a.summary?.negativeMarksDeducted || 0), 0).toFixed(2)
    );
    if (totalAttempted >= MIN_TOPIC_SAMPLE && overallAccuracy < 75 && actualNegLost > 0) {
      recommendations.push(
        `You have lost -${actualNegLost} marks to negative marking so far; avoid guessing on uncertain MCQs (1M: -0.33, 2M: -0.67).`
      );
    }

    const recentTests = [...attempts]
      .reverse()
      .slice(0, 6)
      .map((a) => ({
        _id: a._id,
        title: a.title,
        mode: a.mode,
        stream: a.stream,
        status: a.status,
        submittedAt: a.submittedAt,
        summary: a.summary,
      }));

    res.json({
      stream,
      syllabusProgress: syllabusData?.overall || null,
      plannerOverview,
      kpis: {
        totalTests: attempts.length,
        averageScorePct: Number((pctSum / attempts.length).toFixed(1)),
        bestScorePct: bestPct === -Infinity ? 0 : Number(bestPct.toFixed(1)),
        overallAccuracy,
        totalQuestionsSolved: totalAttempted,
        uniqueQuestionsAttempted: attemptedQIds.size,
        uniqueCoveragePct: Number(((attemptedQIds.size / Math.max(totalBankQuestions, 1)) * 100).toFixed(1)),
        totalBankQuestions,
        totalAllValidated,
        legacyCount,
        syllabusCompletionPct,
        completedSubtopics: syllabusCompletedCount,
        totalSubtopicsCount,
        revisionRequiredCount: syllabusData?.overall?.revisionRequired || 0,
        learningCount: syllabusData?.overall?.learning || 0,
        notStartedCount: Math.max(
          0,
          totalSubtopicsCount -
            syllabusCompletedCount -
            (syllabusData?.overall?.learning || 0) -
            (syllabusData?.overall?.revisionRequired || 0)
        ),
        ...streakInfo,
      },
      readiness,
      dailyGoal,
      todayRevisionTasks,
      upcomingMock: upcomingMock || {
        title: `Full GATE ${stream} Mock (65 Qs · 100M)`,
        scheduledDate: null,
        daysSinceLastMock,
        fromPlan: false,
      },
      continueLearning: nextPlanTask
        ? { kind: "plan_task", title: nextPlanTask.title, subject: nextPlanTask.subject, topic: nextPlanTask.topic }
        : lastAttempt
        ? {
            kind: "last_attempt",
            attemptId: lastAttempt._id,
            title: lastAttempt.title,
            scorePct: lastAttempt.summary?.percentage ?? 0,
          }
        : null,
      progression,
      subjectPerformance,
      topicPerformance,
      weakTopics,
      strongTopics,
      mockComparison,
      recommendations,
      recentTests,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
