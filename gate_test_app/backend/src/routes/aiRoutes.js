import express from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { MLPrediction } from "../models/MLPrediction.js";
import { Recommendation } from "../models/Recommendation.js";
import { StudyPlan } from "../models/StudyPlan.js";
import { AiInteraction } from "../models/AiInteraction.js";
import {
  askAiTutor,
  buildStudentMlProfile,
  generateStudyPlanFromMl,
  getMlHealthAndMetrics,
  predictQuestionPerformance,
  selectAdaptiveQuestions,
  semanticQuestionSearch,
} from "../services/mlClientService.js";

const router = express.Router();

// 1. ML Service Health + Logistic Regression & Random Forest Evaluation Metrics
router.get("/model-metrics", requireAuth, async (req, res, next) => {
  try {
    const info = await getMlHealthAndMetrics();
    res.json(info);
  } catch (err) {
    next(err);
  }
});

// 2. ML Performance Prediction for a student profile + target question features
const predictSchema = z.object({
  subject: z.string().optional().default(""),
  topic: z.string().optional().default(""),
  difficulty: z.enum(["Easy", "Medium", "Hard"]).optional().default("Medium"),
  qtype: z.enum(["MCQ", "MSQ", "NAT"]).optional().default("MCQ"),
  marks: z.number().int().min(1).max(2).optional().default(1),
});

router.post("/predict", requireAuth, async (req, res, next) => {
  try {
    const parsed = predictSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid prediction input" });
    }
    const profile = await buildStudentMlProfile(req.user._id);
    const { subject, topic, difficulty, qtype, marks } = parsed.data;
    const tInfo = topic ? profile.topic_stats[topic] : null;
    const features = {
      prev_accuracy: profile.prev_accuracy,
      topic_accuracy: tInfo ? Number((tInfo.accuracy / 100).toFixed(4)) : profile.prev_accuracy,
      avg_response_time: tInfo?.avg_time || profile.avg_response_time,
      difficulty,
      num_attempts: tInfo?.attempts || 0,
      recent_accuracy_trend: profile.recent_accuracy_trend,
      qtype,
      marks,
    };

    const prediction = await predictQuestionPerformance(features);
    await MLPrediction.create({
      userId: req.user._id,
      subject,
      topic,
      modelUsed: prediction.modelUsed || "random_forest",
      features: {
        prevAccuracy: features.prev_accuracy,
        topicAccuracy: features.topic_accuracy,
        avgResponseTime: features.avg_response_time,
        difficulty,
        numAttempts: features.num_attempts,
        recentAccuracyTrend: features.recent_accuracy_trend,
        qtype,
        marks,
      },
      predictedSuccessProb: prediction.predicted_success_prob,
      rfProbability: prediction.rf_probability,
      lrProbability: prediction.lr_probability,
      readinessBand: prediction.readiness_band,
    });

    res.json({ profile, prediction });
  } catch (err) {
    next(err);
  }
});

// 3. Adaptive Preview: returns student's ML readiness across subjects/subtopics + weak-topic recommendations
router.post("/adaptive-preview", requireAuth, async (req, res, next) => {
  try {
    const { subjects = [], subtopics = [], count = 15 } = req.body || {};
    const { profile, items, fallback } = await selectAdaptiveQuestions({
      userId: req.user._id,
      subjects,
      subtopics,
      count: Math.min(30, Math.max(5, Number(count) || 15)),
    });

    // Save ML_PREDICTION snapshot for top preview items
    if (items.length > 0) {
      await Recommendation.create({
        userId: req.user._id,
        source: "adaptive",
        targetTopics: [...new Set(items.map((x) => x.prediction.topic))],
        items: items.slice(0, 8).map((x) => ({
          questionId: x.question._id,
          uid: x.question.uid,
          subject: x.question.subject,
          topic: x.question.topic,
          subtopic: x.question.subtopic,
          difficulty: x.question.difficulty,
          qtype: x.question.qtype,
          marks: x.question.marks,
          similarityScore: x.prediction.priority_score,
          reason: x.prediction.reason,
        })),
      });
    }

    res.json({
      profile,
      fallback,
      preview: items.map((x) => ({
        uid: x.question.uid,
        subject: x.question.subject,
        topic: x.question.topic,
        subtopic: x.question.subtopic,
        difficulty: x.question.difficulty,
        qtype: x.question.qtype,
        marks: x.question.marks,
        predicted_success_prob: x.prediction.predicted_success_prob,
        lr_probability: x.prediction.lr_probability,
        readiness_band: x.prediction.readiness_band,
        priority_score: x.prediction.priority_score,
        reason: x.prediction.reason,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// 4. Smart Question Recommendations (Weak areas + NLP semantic search)
router.get("/recommendations", requireAuth, async (req, res, next) => {
  try {
    const profile = await buildStudentMlProfile(req.user._id);
    const weakest = [...profile.topic_performance]
      .sort((a, b) => a.accuracy - b.accuracy)
      .slice(0, 3);
    const query =
      weakest.length > 0
        ? weakest.map((w) => `${w.subject} ${w.topic}`).join(" ")
        : "Algorithms Dynamic Programming Graph Shortest Path Normalization Deadlock";

    const { results, embeddingBackend, fallback } = await semanticQuestionSearch({
      query,
      topK: 8,
    });

    res.json({
      weakTopics: weakest,
      embeddingBackend,
      fallback,
      recommendations: results,
    });
  } catch (err) {
    next(err);
  }
});

router.post("/recommendations/search", requireAuth, async (req, res, next) => {
  try {
    const { query, subject = null, topK = 8 } = req.body || {};
    if (!query || typeof query !== "string" || query.trim().length < 2) {
      return res.status(400).json({ error: "Search query must be at least 2 characters" });
    }
    const { results, embeddingBackend, fallback } = await semanticQuestionSearch({
      query: query.trim(),
      subject: subject || null,
      topK: Math.min(20, Math.max(1, Number(topK) || 8)),
    });

    await Recommendation.create({
      userId: req.user._id,
      queryText: query.trim(),
      source: "semantic_search",
      embeddingBackend,
      targetTopics: [...new Set(results.map((r) => r.topic).filter(Boolean))],
      items: results.map((r) => ({
        uid: r.uid,
        subject: r.subject || "",
        topic: r.topic || "",
        subtopic: r.subtopic || "",
        difficulty: r.difficulty || "Medium",
        qtype: r.qtype || "MCQ",
        marks: r.marks || 1,
        similarityScore: r.similarity || 0,
        reason: `Semantic match (${Math.round((r.similarity || 0) * 100)}%)`,
      })),
    });

    res.json({ query: query.trim(), embeddingBackend, fallback, results });
  } catch (err) {
    next(err);
  }
});

// 5. AI GATE Tutor (RAG + LLM with persistent AI_INTERACTION log)
const tutorSchema = z.object({
  question: z.string().min(3).max(2000),
  subject: z.string().optional().nullable(),
  topic: z.string().optional().nullable(),
  topK: z.number().int().min(1).max(8).optional().default(5),
});

router.post("/tutor/ask", requireAuth, async (req, res, next) => {
  try {
    const parsed = tutorSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Please enter a valid GATE doubt" });
    }
    const { question, subject, topic, topK } = parsed.data;
    const result = await askAiTutor({ question, subject, topic, topK });

    const interaction = await AiInteraction.create({
      userId: req.user._id,
      subject: subject || "",
      topic: topic || "",
      prompt: question,
      response: result.answer,
      provider: result.provider,
      model: result.model,
      embeddingBackend: result.embedding_backend || "sentence-transformers",
      retrievedContext: result.retrieved_context || [],
    });

    res.json({
      interactionId: interaction._id,
      ...result,
    });
  } catch (err) {
    next(err);
  }
});

router.get("/tutor/history", requireAuth, async (req, res, next) => {
  try {
    const rawHistory = await AiInteraction.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const seen = new Set();
    const history = [];
    for (const h of rawHistory) {
      const key = `${(h.prompt || "").trim().toLowerCase()}::${(h.subject || "").toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      history.push(h);
      if (history.length >= 20) break;
    }
    res.json({ history });
  } catch (err) {
    next(err);
  }
});

// 6. Personalized Spaced-Repetition Study Planner
router.get("/study-plan", requireAuth, async (req, res, next) => {
  try {
    const plan = await StudyPlan.findOne({ userId: req.user._id, status: "ACTIVE" })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ plan });
  } catch (err) {
    next(err);
  }
});

router.post("/study-plan/generate", requireAuth, async (req, res, next) => {
  try {
    const days = Math.min(365, Math.max(7, Number(req.body?.days) || 14));
    const dailyMinutes = Math.min(600, Math.max(30, Number(req.body?.dailyMinutes) || 90));
    const studyDaysPerWeek = Math.min(7, Math.max(5, Number(req.body?.studyDaysPerWeek) || 7));
    const prioritySubjects = Array.isArray(req.body?.prioritySubjects) ? req.body.prioritySubjects.filter(Boolean) : [];
    const subjectConfidence =
      req.body?.subjectConfidence && typeof req.body.subjectConfidence === "object" ? req.body.subjectConfidence : {};
    const strategy = typeof req.body?.strategy === "string" ? req.body.strategy : "auto";

    const generated = await generateStudyPlanFromMl({
      userId: req.user._id,
      days,
      dailyMinutes,
      studyDaysPerWeek,
      prioritySubjects,
      subjectConfidence,
      strategy,
    });

    // Archive older active plans for this user
    await StudyPlan.updateMany({ userId: req.user._id, status: "ACTIVE" }, { $set: { status: "ARCHIVED" } });

    const horizonLabel =
      days >= 60 ? `${Math.round(days / 30)}-Month (${days}-Day)` : `${days}-Day`;
    const customLabel = prioritySubjects.length
      ? `Personalized (${prioritySubjects.slice(0, 2).join(", ")}${prioritySubjects.length > 2 ? "…" : ""}) `
      : "";
    const weeklyHrs = Number(((dailyMinutes * studyDaysPerWeek) / 60).toFixed(1));

    const plan = await StudyPlan.create({
      userId: req.user._id,
      title: `${horizonLabel} ${customLabel}GATE Plan (${dailyMinutes}m/day · ${weeklyHrs}h/wk)`,
      durationDays: generated.duration_days,
      dailyMinutes: generated.daily_minutes,
      estimatedMarksCoverage: generated.estimated_marks_coverage || 0,
      expectedScoreBoost: generated.expected_score_boost || 0,
      roadmapPhases: generated.roadmap_phases || [],
      preferences: { prioritySubjects, subjectConfidence, strategy: generated.strategy_used || strategy, studyDaysPerWeek },
      weakTopics: generated.weak_topics || [],
      tasks: (generated.tasks || []).map((t) => ({
        taskId: t.task_id,
        day: t.day,
        scheduledDate: t.scheduled_date,
        subject: t.subject,
        topic: t.topic,
        currentAccuracy: t.current_accuracy,
        avgMarks: t.avg_marks || 0,
        appearancePct: t.appearance_pct || 0,
        potentialGain: t.potential_gain || 0,
        activityType: t.activity_type,
        title: t.title,
        targetDifficulty: t.target_difficulty,
        estimatedMinutes: t.estimated_minutes,
        recommendedQuestions: t.recommended_questions || [],
        completed: false,
      })),
      status: "ACTIVE",
    });

    res.status(201).json({ plan, fallback: Boolean(generated.fallback) });
  } catch (err) {
    next(err);
  }
});

router.patch("/study-plan/:planId/task/:taskId", requireAuth, async (req, res, next) => {
  try {
    const plan = await StudyPlan.findOne({ _id: req.params.planId, userId: req.user._id });
    if (!plan) return res.status(404).json({ error: "Study plan not found" });

    const task = plan.tasks.find((t) => t.taskId === req.params.taskId);
    if (!task) return res.status(404).json({ error: "Study task not found" });

    task.completed = typeof req.body?.completed === "boolean" ? req.body.completed : !task.completed;
    task.completedAt = task.completed ? new Date() : null;
    await plan.save();

    res.json({ plan });
  } catch (err) {
    next(err);
  }
});

export default router;
