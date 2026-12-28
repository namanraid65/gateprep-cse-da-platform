import express from "express";
import { TestAttempt } from "../models/TestAttempt.js";
import { Question } from "../models/Question.js";
import { requireAuth } from "../middleware/auth.js";

const router = express.Router();

router.get("/overview", requireAuth, async (req, res, next) => {
  try {
    const attempts = await TestAttempt.find({
      userId: req.user._id,
      status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
    })
      .sort({ submittedAt: 1, createdAt: 1 })
      .lean();

    const totalBankQuestions = await Question.countDocuments({ isValidated: true });
    const attemptedQIds = new Set();

    if (!attempts.length) {
      return res.json({
        kpis: {
          totalTests: 0,
          averageScorePct: 0,
          bestScorePct: 0,
          overallAccuracy: 0,
          totalQuestionsSolved: 0,
          uniqueCoveragePct: 0,
          totalBankQuestions,
        },
        progression: [],
        subjectPerformance: [],
        topicPerformance: [],
        weakTopics: [],
        strongTopics: [],
        mockComparison: [],
        recommendations: [
          "Start with a 15-question Topic Test in Engineering Mathematics or Algorithms to establish your baseline accuracy.",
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
          attemptedQIds.add(it.questionId.toString());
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
      .filter((t) => (t.correct + t.incorrect) > 0 && t.correct > 0)
      .sort((a, b) => b.accuracy - a.accuracy || b.correct - a.correct)
      .slice(0, 6);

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
      kpis: {
        totalTests: attempts.length,
        averageScorePct: Number((pctSum / attempts.length).toFixed(1)),
        bestScorePct: bestPct === -Infinity ? 0 : Number(bestPct.toFixed(1)),
        overallAccuracy,
        totalQuestionsSolved: totalAttempted,
        uniqueCoveragePct: Number(((attemptedQIds.size / Math.max(totalBankQuestions, 1)) * 100).toFixed(1)),
        totalBankQuestions,
      },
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
