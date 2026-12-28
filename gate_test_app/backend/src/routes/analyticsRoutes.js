import express from "express";
import { TestAttempt } from "../models/TestAttempt.js";
import { Question } from "../models/Question.js";
import { StudyPlan } from "../models/StudyPlan.js";
import { AiInteraction } from "../models/AiInteraction.js";
import { requireAuth } from "../middleware/auth.js";
import { buildBlueprintFromConfig, getActiveSyllabusConfig, getInSyllabusMongoConditions } from "../services/syllabusService.js";
import { computeStudentSyllabusProgress } from "../services/syllabusProgressService.js";
import { buildDailyStudyOverview } from "../services/studyPlanService.js";

const router = express.Router();

function toIsoDay(dt) {
  if (!dt) return null;
  const d = new Date(dt);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function computeStudyStreak(dateStrings) {
  const daySet = new Set(dateStrings.filter(Boolean));
  const today = new Date();
  const todayKey = toIsoDay(today);
  const studiedToday = daySet.has(todayKey);
  let cursor = new Date(today);
  if (!studiedToday) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  let streak = 0;
  while (daySet.has(toIsoDay(cursor))) {
    streak += 1;
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }
  return { studyStreakDays: streak, studiedToday, activeDaysTotal: daySet.size };
}

router.get("/overview", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const [attempts, activePlan, aiDates, config, syllabusData, plannerOverview] = await Promise.all([
      TestAttempt.find({
        userId: req.user._id,
        status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
      })
        .sort({ submittedAt: 1, createdAt: 1 })
        .lean(),
      StudyPlan.findOne({ userId: req.user._id, status: "ACTIVE" }).sort({ createdAt: -1 }).lean(),
      AiInteraction.find({ userId: req.user._id }).select("createdAt").sort({ createdAt: -1 }).limit(90).lean(),
      getActiveSyllabusConfig(stream),
      computeStudentSyllabusProgress(req.user._id, stream),
      buildDailyStudyOverview(req.user._id, stream),
    ]);

    const inSyllabusClauses = getInSyllabusMongoConditions(config);
    const activeFilter = {
      isValidated: true,
      streams: stream,
      ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
    };
    const [totalBankQuestions, totalAllValidated] = await Promise.all([
      Question.countDocuments(activeFilter),
      Question.countDocuments({ isValidated: true, streams: stream }),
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
    const totalSubtopicsCount = enabledSubtopics.size;

    const activityDates = [
      ...attempts.map((a) => toIsoDay(a.submittedAt || a.createdAt)),
      ...aiDates.map((x) => toIsoDay(x.createdAt)),
      ...(activePlan?.tasks || []).filter((t) => t.completed && t.completedAt).map((t) => toIsoDay(t.completedAt)),
    ];
    const streakInfo = computeStudyStreak(activityDates);

    // Build daily study goals & today's revision tasks from active StudyPlan (if any)
    const todayIso = toIsoDay(new Date());
    let dailyGoal = null;
    let todayRevisionTasks = [];
    let upcomingMock = null;
    let nextPlanTask = null;

    if (activePlan && Array.isArray(activePlan.tasks) && activePlan.tasks.length > 0) {
      const todaysExact = activePlan.tasks.filter((t) => t.scheduledDate === todayIso);
      const firstIncompleteDay = activePlan.tasks.find((t) => !t.completed)?.day;
      const fallbackDayTasks = firstIncompleteDay
        ? activePlan.tasks.filter((t) => t.day === firstIncompleteDay)
        : activePlan.tasks.slice(0, 2);
      const activeDayTasks = todaysExact.length > 0 ? todaysExact : fallbackDayTasks;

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

      nextPlanTask = activePlan.tasks.find((t) => !t.completed) || null;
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
    const attemptedQIds = new Set();
    const touchedSubtopics = new Set();
    const streamPrefix = `${stream}::`;
    for (const rawKey of req.user.completedSubtopics || []) {
      const normalized = rawKey.startsWith(streamPrefix) ? rawKey.slice(streamPrefix.length) : null;
      if (normalized && enabledSubtopics.has(normalized)) {
        touchedSubtopics.add(normalized);
      }
    }
    for (const cItem of syllabusData?.views?.completed || []) {
      const cKey = `${cItem.subject}::${cItem.subtopic}`;
      if (enabledSubtopics.has(cKey)) {
        touchedSubtopics.add(cKey);
      }
    }

    if (!attempts.length) {
      const hasTrackerProgress = (syllabusData?.overall?.completed || 0) > 0;
      const emptyCompletionPct = hasTrackerProgress
        ? syllabusData.overall.completionPct
        : totalSubtopicsCount > 0
        ? Number(((touchedSubtopics.size / totalSubtopicsCount) * 100).toFixed(1))
        : 0;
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
          uniqueCoveragePct: 0,
          totalBankQuestions,
          totalAllValidated,
          legacyCount,
          syllabusCompletionPct: emptyCompletionPct,
          completedSubtopics: hasTrackerProgress ? syllabusData.overall.completed : touchedSubtopics.size,
          totalSubtopicsCount: syllabusData?.overall?.totalSubtopics || totalSubtopicsCount,
          revisionRequiredCount: syllabusData?.overall?.revisionRequired || 0,
          learningCount: syllabusData?.overall?.learning || 0,
          ...streakInfo,
        },
        readiness: {
          calibrated: false,
          projectedScore: 0,
          maxScore: blueprint.totalMarks || 100,
          band: "Not Calibrated",
          coveredSubjects: 0,
          totalSubjects: blueprint.sections.length,
        },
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
          "Start with a 15-question Topic Test in Engineering Mathematics or Algorithms to calibrate your GATE CS readiness.",
        ],
        recentTests: [],
      });
    }

    let pctSum = 0;
    let bestPct = -Infinity;
    let totalCorrect = 0;
    let totalIncorrect = 0;
    let totalAttempted = 0;

    const subjAgg = new Map();
    const topicAgg = new Map();
    const progression = [];
    const mockComparison = [];

    for (const att of attempts) {
      const sm = att.summary || {};
      const pct = Number(sm.percentage || 0);
      pctSum += pct;
      if (pct > bestPct) bestPct = pct;
      totalCorrect += sm.correctCount || 0;
      totalIncorrect += sm.incorrectCount || 0;
      totalAttempted += (sm.correctCount || 0) + (sm.incorrectCount || 0);

      for (const it of att.items || []) {
        if (it.status === "ANSWERED" || it.status === "ANSWERED_AND_MARKED") {
          if (!att.stream || att.stream === stream || enabledSubjects.has(it.subject)) {
            attemptedQIds.add(it.questionId.toString());
          }
          const subKey = `${it.subject}::${it.subtopic || it.topic}`;
          if (enabledSubtopics.has(subKey)) {
            touchedSubtopics.add(subKey);
          }
        }
      }

      const itemCount = att.items?.length || 1;
      const avgTimePerQ = Number(((sm.timeTakenSeconds || 0) / itemCount).toFixed(1));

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
        avgTimePerQ,
      });

      if (att.mode === "FULL_MOCK" || att.mode === "PYQ_PAPER") {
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
        cur.timeSpentSeconds += s.timeSpentSeconds || 0;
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
          });
        }
        const cur = topicAgg.get(key);
        cur.total += t.total || 0;
        cur.attempted += t.attempted || 0;
        cur.correct += t.correct || 0;
        cur.incorrect += t.incorrect || 0;
        cur.marksObtained += t.marksObtained || 0;
        cur.maxMarks += t.maxMarks || 0;
        cur.timeSpentSeconds += t.timeSpentSeconds || 0;
      }
    }

    const subjectPerformance = [...subjAgg.values()].map((s) => {
      const denom = s.correct + s.incorrect;
      return {
        ...s,
        marksObtained: Number(s.marksObtained.toFixed(2)),
        accuracy: denom > 0 ? Number(((s.correct / denom) * 100).toFixed(1)) : 0,
        scorePct: s.maxMarks > 0 ? Number(((s.marksObtained / s.maxMarks) * 100).toFixed(1)) : 0,
        avgTimePerQ: s.total > 0 ? Number((s.timeSpentSeconds / s.total).toFixed(1)) : 0,
      };
    });

    const topicPerformance = [...topicAgg.values()].map((t) => {
      const denom = t.correct + t.incorrect;
      return {
        ...t,
        marksObtained: Number(t.marksObtained.toFixed(2)),
        accuracy: denom > 0 ? Number(((t.correct / denom) * 100).toFixed(1)) : 0,
        avgTimePerQ: t.total > 0 ? Number((t.timeSpentSeconds / t.total).toFixed(1)) : 0,
      };
    });

    const weakTopics = [...topicPerformance]
      .filter((t) => (t.correct + t.incorrect) > 0 && (t.incorrect > 0 || t.accuracy < 65))
      .sort((a, b) => a.accuracy - b.accuracy || b.incorrect - a.incorrect)
      .slice(0, 6);

    const strongTopics = [...topicPerformance]
      .filter((t) => (t.correct + t.incorrect) >= 2 && t.accuracy >= 75)
      .sort((a, b) => b.accuracy - a.accuracy || b.correct - a.correct)
      .slice(0, 6);

    // Blueprint-weighted GATE readiness score strictly from actual user performance
    let projectedScore = 0;
    let coveredSubjects = 0;
    for (const sec of blueprint.sections) {
      const sp = subjAgg.get(sec.subject);
      if (sp && sp.maxMarks > 0 && (sp.correct + sp.incorrect) > 0) {
        coveredSubjects += 1;
        const netRate = Math.max(0, Math.min(1, sp.marksObtained / sp.maxMarks));
        projectedScore += sec.marks * netRate;
      }
    }
    projectedScore = Number(projectedScore.toFixed(1));
    const maxBlueprintScore = blueprint.totalMarks || 100;
    const band =
      projectedScore >= 65
        ? "Top-Rank Ready"
        : projectedScore >= 45
        ? "Competitive"
        : projectedScore >= 25
        ? "Building"
        : "Foundation";

    const syllabusCompletionPct =
      totalSubtopicsCount > 0 ? Number(((touchedSubtopics.size / totalSubtopicsCount) * 100).toFixed(1)) : 0;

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
        `Focus next on "${weakTopics[0].topic}" (${weakTopics[0].subject}) where accuracy is ${weakTopics[0].accuracy}% (${weakTopics[0].incorrect} incorrect).`
      );
    }
    const slowTopic = [...topicPerformance].sort((a, b) => b.avgTimePerQ - a.avgTimePerQ)[0];
    if (slowTopic && slowTopic.avgTimePerQ > 75) {
      recommendations.push(
        `Speed drill suggested for "${slowTopic.topic}" (averaging ${slowTopic.avgTimePerQ}s per question).`
      );
    }
    if (attempts.filter((a) => a.mode === "FULL_MOCK").length < 2) {
      recommendations.push("Schedule a 180-minute Full Mock Test this week to build endurance across all 65 questions.");
    }
    if (overallAccuracy < 75) {
      recommendations.push("Use 'Mark for Review' cautiously on uncertain 2-mark MCQs to reduce -0.67 negative marks.");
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
        uniqueCoveragePct: Number(((attemptedQIds.size / Math.max(totalBankQuestions, 1)) * 100).toFixed(1)),
        totalBankQuestions,
        totalAllValidated,
        legacyCount,
        syllabusCompletionPct,
        completedSubtopics: touchedSubtopics.size,
        totalSubtopicsCount,
        revisionRequiredCount: syllabusData?.overall?.revisionRequired || 0,
        learningCount: syllabusData?.overall?.learning || 0,
        ...streakInfo,
      },
      readiness: {
        calibrated: coveredSubjects > 0,
        projectedScore,
        maxScore: maxBlueprintScore,
        band,
        coveredSubjects,
        totalSubjects: blueprint.sections.length,
      },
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
