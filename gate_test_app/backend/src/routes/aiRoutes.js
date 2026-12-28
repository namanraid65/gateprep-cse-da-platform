import express from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { MLPrediction } from "../models/MLPrediction.js";
import { Recommendation } from "../models/Recommendation.js";
import { StudyPlan } from "../models/StudyPlan.js";
import { AiInteraction } from "../models/AiInteraction.js";
import {
  askAiTutor,
  buildOnlinePredictionFeatures,
  buildPersonalizedRecommendations,
  buildStudentMlProfile,
  buildStudentTutorContext,
  generateStudyPlanFromMl,
  getMlHealthAndMetrics,
  predictQuestionPerformance,
  selectAdaptiveQuestions,
  semanticQuestionSearch,
} from "../services/mlClientService.js";
import { buildDailyStudyOverview, rescheduleMissedTasks } from "../services/studyPlanService.js";
import { getActiveHiddenQuestionSets, redactRagItem } from "../services/activeAttemptGuard.js";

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
    const features = buildOnlinePredictionFeatures(profile, { subject, topic, difficulty, qtype, marks });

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

    res.json({
      profile,
      prediction,
      experimental: true,
      disclaimer: "Experimental estimate trained on synthetic data until sufficient consented real student data is collected.",
    });
  } catch (err) {
    next(err);
  }
});

// 3. Adaptive Preview: returns student's ML readiness across subjects/subtopics + weak-topic recommendations
router.post("/adaptive-preview", requireAuth, async (req, res, next) => {
  try {
    const { subjects = [], subtopics = [], count = 15 } = req.body || {};
    const { profile, items, fallback, experimental, isSyntheticModel } = await selectAdaptiveQuestions({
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
      experimental: Boolean(experimental ?? true),
      isSyntheticModel: Boolean(isSyntheticModel ?? true),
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
        is_retry_wrong: Boolean(x.prediction.is_retry_wrong),
        reason: x.prediction.reason,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// 4. Smart Question Recommendations (Weak areas + mistakes + coverage + NLP semantic search)
router.get("/recommendations", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const [{ profile, weakTopics, actionItems }, { uidSet, hasActiveStrictExam }] = await Promise.all([
      buildPersonalizedRecommendations(req.user._id, stream),
      getActiveHiddenQuestionSets(req.user._id),
    ]);

    const weakest = weakTopics.length
      ? weakTopics.slice(0, 3)
      : [...profile.topic_performance].sort((a, b) => a.accuracy - b.accuracy).slice(0, 3);
    const query =
      weakest.length > 0
        ? weakest.map((w) => `${w.subject} ${w.topic}`).join(" ")
        : "Algorithms Dynamic Programming Graph Shortest Path Normalization Deadlock";

    const { results, embeddingBackend, lowConfidence, fallback } = await semanticQuestionSearch({
      query,
      topK: 8,
      stream,
      excludeUids: [...uidSet],
    });

    res.json({
      weakTopics: weakest,
      actionItems: hasActiveStrictExam ? [] : actionItems,
      embeddingBackend,
      lowConfidence: Boolean(lowConfidence),
      fallback,
      mlStatus: fallback ? "offline_fallback" : "online",
      recommendations: hasActiveStrictExam ? [] : results.map((r) => redactRagItem(r, uidSet)),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/recommendations/search", requireAuth, async (req, res, next) => {
  try {
    const { query, subject = null, topK = 8, stream: reqStream } = req.body || {};
    if (reqStream && reqStream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    if (!query || typeof query !== "string" || query.trim().length < 2) {
      return res.status(400).json({ error: "Search query must be at least 2 characters" });
    }
    const { uidSet, hasActiveStrictExam } = await getActiveHiddenQuestionSets(req.user._id);
    if (hasActiveStrictExam) {
      return res.status(403).json({ error: "Semantic question search is unavailable while a strict examination is in progress." });
    }
    const { results, embeddingBackend, lowConfidence, fallback } = await semanticQuestionSearch({
      query: query.trim(),
      subject: subject || null,
      stream,
      topK: Math.min(20, Math.max(1, Number(topK) || 8)),
      excludeUids: [...uidSet],
    });
    const safeResults = results.map((r) => redactRagItem(r, uidSet));

    await Recommendation.create({
      userId: req.user._id,
      queryText: query.trim(),
      source: "semantic_search",
      embeddingBackend,
      targetTopics: [...new Set(safeResults.map((r) => r.topic).filter(Boolean))],
      items: safeResults.map((r) => ({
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

    res.json({
      query: query.trim(),
      embeddingBackend,
      lowConfidence: Boolean(lowConfidence),
      fallback,
      mlStatus: fallback ? "offline_fallback" : "online",
      results: safeResults,
    });
  } catch (err) {
    next(err);
  }
});

// 5. AI GATE Tutor (RAG + Personalized Student Context + Practice Gen + Answer Reporting)
const tutorSchema = z.object({
  question: z.string().min(3).max(2000),
  subject: z.string().optional().nullable(),
  topic: z.string().optional().nullable(),
  topK: z.number().int().min(1).max(8).optional().default(5),
  mode: z.enum(["explain", "hint_first", "pyq_walkthrough", "practice_question", "diagnose_mistake"]).optional().default("explain"),
  stream: z.enum(["CS"]).optional(),
  questionUid: z.string().optional().nullable(),
  userWrongAnswer: z.string().optional().nullable(),
});

router.get("/tutor/context", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const context = await buildStudentTutorContext(req.user._id, stream);
    res.json({ context });
  } catch (err) {
    next(err);
  }
});

router.post("/tutor/ask", requireAuth, async (req, res, next) => {
  try {
    const parsed = tutorSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Please enter a valid GATE doubt" });
    }
    const { question, subject, topic, topK, mode, questionUid, userWrongAnswer } = parsed.data;
    const stream = "CS";
    const { uidSet, hasActiveStrictExam } = await getActiveHiddenQuestionSets(req.user._id);
    if (hasActiveStrictExam) {
      return res.status(403).json({ error: "AI Tutor is disabled while a strict examination is in progress." });
    }
    if (questionUid && uidSet.has(questionUid)) {
      return res.status(403).json({ error: "AI Tutor solution is unavailable while this question is part of an active test." });
    }
    const result = await askAiTutor({
      userId: req.user._id,
      question,
      subject,
      topic,
      topK,
      mode,
      stream,
      questionUid,
      userWrongAnswer,
      excludeUids: [...uidSet],
    });

    const safeContext = (result.retrieved_context || []).map((r) => redactRagItem(r, uidSet));
    let safePracticeQ = result.practice_question || null;
    if (safePracticeQ && uidSet.has(safePracticeQ.uid)) {
      safePracticeQ = null;
    }
    let safeAnswer = result.answer;
    const leakedUid = safeContext.find((r) => r.answerHidden)?.uid;
    if (leakedUid) {
      safeAnswer =
        "### Active Test Guard\n\n" +
        `This query closely matches question \`${leakedUid}\`, which is currently inside your active in-progress test. ` +
        "Submit or finish your test first to view its answer and step-by-step explanation.";
    }

    const interaction = await AiInteraction.create({
      userId: req.user._id,
      stream,
      mode,
      subject: subject || "",
      topic: topic || "",
      prompt: question,
      response: safeAnswer,
      provider: result.provider,
      model: result.model,
      embeddingBackend: result.embedding_backend || "sentence-transformers",
      retrievedContext: safeContext,
    });

    res.json({
      interactionId: interaction._id,
      ...result,
      answer: safeAnswer,
      practice_question: safePracticeQ,
      retrieved_context: safeContext,
    });
  } catch (err) {
    next(err);
  }
});

const reportSchema = z.object({
  reason: z.enum(["Wrong Formula", "Wrong Calculation", "Misleading Distractor Explanation", "Off-Topic", "Other"]),
  notes: z.string().max(600).optional().default(""),
});

router.post("/tutor/:interactionId/report", requireAuth, async (req, res, next) => {
  try {
    const parsed = reportSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid report payload" });
    }
    const interaction = await AiInteraction.findOneAndUpdate(
      { _id: req.params.interactionId, userId: req.user._id },
      {
        $set: {
          reportedIncorrect: true,
          reportReason: parsed.data.reason,
          reportNotes: parsed.data.notes,
          reportedAt: new Date(),
        },
      },
      { new: true }
    );
    if (!interaction) {
      return res.status(404).json({ error: "AI interaction record not found" });
    }
    res.json({ reported: true, interactionId: interaction._id, reason: interaction.reportReason });
  } catch (err) {
    next(err);
  }
});

router.patch("/tutor/:interactionId/rate", requireAuth, async (req, res, next) => {
  try {
    const rating = Number(req.body?.rating);
    if (![1, 2, 3, 4, 5].includes(rating)) {
      return res.status(400).json({ error: "Rating must be 1 to 5" });
    }
    const interaction = await AiInteraction.findOneAndUpdate(
      { _id: req.params.interactionId, userId: req.user._id },
      { $set: { helpfulRating: rating } },
      { new: true }
    );
    if (!interaction) return res.status(404).json({ error: "AI interaction record not found" });
    res.json({ rated: true, helpfulRating: interaction.helpfulRating });
  } catch (err) {
    next(err);
  }
});

router.get("/recommendations/history", requireAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const [{ uidSet, hasActiveStrictExam }, rows, total] = await Promise.all([
      getActiveHiddenQuestionSets(req.user._id),
      Recommendation.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Recommendation.countDocuments({ userId: req.user._id }),
    ]);
    const history = hasActiveStrictExam
      ? []
      : rows.map((rec) => ({
          ...rec,
          items: (rec.items || []).map((it) => redactRagItem(it, uidSet)),
        }));
    res.json({
      history,
      total: hasActiveStrictExam ? 0 : total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil((hasActiveStrictExam ? 0 : total) / limit)),
    });
  } catch (err) {
    next(err);
  }
});

router.get("/tutor/history", requireAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const [rawHistory, totalCount, { uidSet }] = await Promise.all([
      AiInteraction.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(Math.min(100, limit * 2))
        .lean(),
      AiInteraction.countDocuments({ userId: req.user._id }),
      getActiveHiddenQuestionSets(req.user._id),
    ]);
    const seen = new Set();
    const history = [];
    for (const h of rawHistory) {
      const key = `${(h.prompt || "").trim().toLowerCase()}::${(h.subject || "").toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const safeCtx = (h.retrievedContext || []).map((r) => redactRagItem(r, uidSet));
      const hasHidden = safeCtx.some((r) => r.answerHidden);
      history.push({
        ...h,
        response: hasHidden ? "Answer details hidden while a matched question is in your active test." : h.response,
        retrievedContext: safeCtx,
      });
      if (history.length >= limit) break;
    }
    res.json({
      history,
      total: totalCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(totalCount / limit)),
    });
  } catch (err) {
    next(err);
  }
});

// 6. Personalized Spaced-Repetition Study Planner
router.get("/study-plan", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const plan =
      (await StudyPlan.findOne({ userId: req.user._id, stream, status: "ACTIVE" }).sort({ createdAt: -1 }).lean()) ||
      (await StudyPlan.findOne({ userId: req.user._id, status: "ACTIVE" }).sort({ createdAt: -1 }).lean());
    const todayOverview = await buildDailyStudyOverview(req.user._id, stream);
    res.json({ plan, todayOverview });
  } catch (err) {
    next(err);
  }
});

router.get("/study-plan/today", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const todayOverview = await buildDailyStudyOverview(req.user._id, stream);
    res.json(todayOverview);
  } catch (err) {
    next(err);
  }
});

router.post("/study-plan/generate", requireAuth, async (req, res, next) => {
  try {
    if (req.body?.stream && req.body.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const days = Math.min(365, Math.max(7, Number(req.body?.days) || 14));
    const dailyMinutes = Math.min(600, Math.max(30, Number(req.body?.dailyMinutes) || 90));
    const studyDaysPerWeek = Math.min(7, Math.max(5, Number(req.body?.studyDaysPerWeek) || 7));
    const prioritySubjects = Array.isArray(req.body?.prioritySubjects) ? req.body.prioritySubjects.filter(Boolean) : [];
    const subjectConfidence =
      req.body?.subjectConfidence && typeof req.body.subjectConfidence === "object" ? req.body.subjectConfidence : {};
    const strategy = typeof req.body?.strategy === "string" ? req.body.strategy : "auto";

    const generated = await generateStudyPlanFromMl({
      userId: req.user._id,
      stream,
      days,
      dailyMinutes,
      studyDaysPerWeek,
      prioritySubjects,
      subjectConfidence,
      strategy,
    });

    // Archive older active plans for this user + stream
    await StudyPlan.updateMany({ userId: req.user._id, status: "ACTIVE" }, { $set: { status: "ARCHIVED" } });

    const horizonLabel =
      days >= 60 ? `${Math.round(days / 30)}-Month (${days}-Day)` : `${days}-Day`;
    const customLabel = prioritySubjects.length
      ? `Personalized (${prioritySubjects.slice(0, 2).join(", ")}${prioritySubjects.length > 2 ? "…" : ""}) `
      : "";
    const weeklyHrs = Number(((dailyMinutes * studyDaysPerWeek) / 60).toFixed(1));

    const plan = await StudyPlan.create({
      userId: req.user._id,
      stream,
      title: `${horizonLabel} ${customLabel}GATE ${stream} Plan (${dailyMinutes}m/day · ${weeklyHrs}h/wk)`,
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
        revisionStage: t.revision_stage || "INITIAL",
        title: t.title,
        reason: t.reason || "Recommended by GATE ROI & spaced-repetition scheduler",
        source: "AUTO",
        mistakeCount: t.mistake_count || 0,
        targetDifficulty: t.target_difficulty,
        estimatedMinutes: t.estimated_minutes,
        recommendedQuestions: t.recommended_questions || [],
        completed: false,
      })),
      status: "ACTIVE",
    });

    const todayOverview = await buildDailyStudyOverview(req.user._id, stream);
    res.status(201).json({ plan, todayOverview, fallback: Boolean(generated.fallback) });
  } catch (err) {
    next(err);
  }
});

// Add a manual study task to an active StudyPlan
const manualTaskSchema = z.object({
  subject: z.string().min(2).max(100),
  topic: z.string().min(2).max(150),
  title: z.string().min(3).max(180),
  activityType: z.enum(["CONCEPT_REVIEW", "TIMED_DRILL", "SPACED_REVISION", "MOCK_CHECKPOINT", "MIXED_PRACTICE"]).optional().default("CONCEPT_REVIEW"),
  scheduledDate: z.string().optional(),
  estimatedMinutes: z.number().int().min(10).max(240).optional().default(40),
  targetDifficulty: z.enum(["Easy", "Medium", "Hard"]).optional().default("Medium"),
  reason: z.string().max(300).optional().default("Manually added by student"),
});

router.post("/study-plan/:planId/task", requireAuth, async (req, res, next) => {
  try {
    const plan = await StudyPlan.findOne({ _id: req.params.planId, userId: req.user._id });
    if (!plan) return res.status(404).json({ error: "Study plan not found" });

    const parsed = manualTaskSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid manual task payload" });
    }
    const d = parsed.data;
    const targetIso = d.scheduledDate || new Date().toISOString().slice(0, 10);
    const baseIso = plan.tasks.map((t) => t.scheduledDate).filter(Boolean).sort()[0] || targetIso;
    const diffDays = Math.round(
      (new Date(`${targetIso}T00:00:00.000Z`).getTime() - new Date(`${baseIso}T00:00:00.000Z`).getTime()) / 86400000
    );
    const dayNum = Math.max(1, diffDays + 1);
    const taskId = `manual_${Date.now()}_${Math.floor(Math.random() * 1000)}`;

    plan.tasks.push({
      taskId,
      day: dayNum,
      scheduledDate: targetIso,
      subject: d.subject.trim(),
      topic: d.topic.trim(),
      activityType: d.activityType,
      revisionStage: "MANUAL",
      title: d.title.trim(),
      reason: d.reason.trim() || "Manually scheduled study task",
      source: "MANUAL",
      targetDifficulty: d.targetDifficulty,
      estimatedMinutes: d.estimatedMinutes,
      completed: false,
    });
    plan.tasks.sort((a, b) => (a.day || 0) - (b.day || 0));
    await plan.save();
    res.status(201).json({ plan, addedTaskId: taskId });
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

    if (typeof req.body?.completed === "boolean" || req.body?.completed === undefined) {
      task.completed = typeof req.body?.completed === "boolean" ? req.body.completed : !task.completed;
      task.completedAt = task.completed ? new Date() : null;
    }
    if (req.body?.scheduledDate && typeof req.body.scheduledDate === "string") {
      task.scheduledDate = req.body.scheduledDate;
    }
    if (req.body?.estimatedMinutes) {
      task.estimatedMinutes = Math.min(240, Math.max(10, Number(req.body.estimatedMinutes)));
    }
    await plan.save();

    res.json({ plan });
  } catch (err) {
    next(err);
  }
});

router.delete("/study-plan/:planId/task/:taskId", requireAuth, async (req, res, next) => {
  try {
    const plan = await StudyPlan.findOne({ _id: req.params.planId, userId: req.user._id });
    if (!plan) return res.status(404).json({ error: "Study plan not found" });

    const before = plan.tasks.length;
    plan.tasks = plan.tasks.filter((t) => t.taskId !== req.params.taskId);
    if (plan.tasks.length === before) return res.status(404).json({ error: "Study task not found" });
    await plan.save();
    res.json({ plan });
  } catch (err) {
    next(err);
  }
});

// Adjust daily study hours / days per week on an existing plan
router.patch("/study-plan/:planId/settings", requireAuth, async (req, res, next) => {
  try {
    const plan = await StudyPlan.findOne({ _id: req.params.planId, userId: req.user._id });
    if (!plan) return res.status(404).json({ error: "Study plan not found" });

    if (req.body?.dailyMinutes !== undefined) {
      plan.dailyMinutes = Math.min(600, Math.max(30, Number(req.body.dailyMinutes) || 90));
    }
    if (req.body?.studyDaysPerWeek !== undefined) {
      plan.preferences = {
        ...(plan.preferences || {}),
        studyDaysPerWeek: Math.min(7, Math.max(5, Number(req.body.studyDaysPerWeek) || 7)),
      };
    }
    await plan.save();
    res.json({ plan });
  } catch (err) {
    next(err);
  }
});

// Intelligently reschedule missed past tasks into upcoming capacity-checked days
router.post("/study-plan/:planId/reschedule", requireAuth, async (req, res, next) => {
  try {
    const plan = await StudyPlan.findOne({ _id: req.params.planId, userId: req.user._id });
    if (!plan) return res.status(404).json({ error: "Study plan not found" });

    const todayIso = typeof req.body?.todayIso === "string" ? req.body.todayIso : undefined;
    const result = await rescheduleMissedTasks(plan, todayIso);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
