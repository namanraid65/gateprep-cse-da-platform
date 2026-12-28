import express from "express";
import { z } from "zod";
import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { requireAuth } from "../middleware/auth.js";
import {
  mapQuestionsToAttemptItems,
  selectQuestionsForTest,
} from "../services/testGeneratorService.js";
import {
  checkAndEnforceDeadline,
  finalizeAttempt,
} from "../services/timerService.js";
import { selectAdaptiveQuestions } from "../services/mlClientService.js";

const router = express.Router();

const startSchema = z.object({
  title: z.string().min(2).max(150).optional(),
  mode: z.enum(["TOPIC", "SUBJECT", "FULL_MOCK", "PYQ_PAPER", "CUSTOM", "ADAPTIVE"]),
  stream: z.enum(["CS", "DA"]).default("CS"),
  subjects: z.array(z.string()).optional().default([]),
  topics: z.array(z.string()).optional().default([]),
  subtopics: z.array(z.string()).optional().default([]),
  difficulties: z.array(z.enum(["Easy", "Medium", "Hard"])).optional().default([]),
  qtypes: z.array(z.enum(["MCQ", "MSQ", "NAT"])).optional().default([]),
  sourceTypes: z.array(z.enum(["PYQ", "MANUAL_VERIFIED", "AI_GENERATED"])).optional().default([]),
  questionCount: z.number().int().min(1).max(100).optional().default(15),
  durationMinutes: z.number().int().min(1).max(240).optional().default(45),
  negativeMarkingEnabled: z.boolean().optional().default(true),
  natTolerance: z.number().min(0).max(5).optional().default(0.005),
  paperId: z.string().optional().default(""),
  targetProb: z.number().min(0.2).max(0.9).optional().default(0.58),
});

router.post("/start", requireAuth, async (req, res, next) => {
  try {
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid test configuration" });
    }
    const cfg = parsed.data;
    const isFullMock = cfg.mode === "FULL_MOCK";
    const isPyqPaper = cfg.mode === "PYQ_PAPER";
    const isAdaptive = cfg.mode === "ADAPTIVE";

    let questions;
    if (isAdaptive) {
      const adaptiveRes = await selectAdaptiveQuestions({
        userId: req.user._id,
        subjects: cfg.subjects,
        subtopics: cfg.subtopics,
        count: cfg.questionCount,
        targetProb: cfg.targetProb,
      });
      questions = adaptiveRes.items.map((x) => x.question);
    } else {
      questions = await selectQuestionsForTest(cfg);
    }
    if (!questions.length) {
      return res.status(404).json({ error: "No validated questions matched your test criteria. Try broadening filters." });
    }

    const durationMinutes = isFullMock ? 180 : isPyqPaper ? 180 : cfg.durationMinutes;
    const items = mapQuestionsToAttemptItems(questions, cfg.negativeMarkingEnabled);
    const totalMarks = items.reduce((acc, it) => acc + it.marks, 0);

    const startedAt = new Date();
    const deadlineAt = new Date(startedAt.getTime() + durationMinutes * 60 * 1000);

    const autoTitle =
      cfg.title ||
      (isFullMock
        ? `GATE ${cfg.stream} Full-Length Mock Test (${items.length} Qs · ${totalMarks}M)`
        : isAdaptive
        ? `Adaptive ML Practice (${items.length} Qs · Weak-Topic & Difficulty Calibrated)`
        : isPyqPaper
        ? `GATE ${cfg.paperId.replace("_", " ")} Official PYQ Paper`
        : cfg.subtopics.length
        ? `Topic Test: ${cfg.subtopics[0]}`
        : cfg.topics.length
        ? `Topic Test: ${cfg.topics[0]}`
        : cfg.subjects.length
        ? `Subject Test: ${cfg.subjects[0]}`
        : `Custom GATE ${cfg.stream} Practice (${items.length} Qs)`);

    const attempt = await TestAttempt.create({
      userId: req.user._id,
      title: autoTitle,
      mode: cfg.mode,
      stream: cfg.stream,
      config: {
        durationMinutes,
        totalMarks,
        questionCount: items.length,
        negativeMarkingEnabled: cfg.negativeMarkingEnabled,
        natTolerance: cfg.natTolerance,
        subjects: [...new Set(items.map((i) => i.subject))],
        topics: cfg.topics,
        subtopics: cfg.subtopics,
        difficulties: cfg.difficulties,
        qtypes: cfg.qtypes,
        paperId: cfg.paperId,
      },
      status: "IN_PROGRESS",
      startedAt,
      deadlineAt,
      items,
    });

    res.status(201).json({
      attemptId: attempt._id,
      status: attempt.status,
      startedAt: attempt.startedAt,
      deadlineAt: attempt.deadlineAt,
      serverNow: new Date(),
      questionCount: items.length,
      totalMarks,
    });
  } catch (err) {
    next(err);
  }
});

// List user's tests (auto-enforcing deadlines on any stale in-progress exams)
router.get("/", requireAuth, async (req, res, next) => {
  try {
    const attempts = await TestAttempt.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .select("-detailedResults -items")
      .limit(100);

    const now = new Date();
    for (const att of attempts) {
      if (att.status === "IN_PROGRESS" && now.getTime() >= att.deadlineAt.getTime()) {
        const fullAtt = await TestAttempt.findById(att._id);
        if (fullAtt) {
          await finalizeAttempt(fullAtt, "AUTO_SUBMITTED", fullAtt.deadlineAt);
          att.status = fullAtt.status;
          att.submittedAt = fullAtt.submittedAt;
          att.summary = fullAtt.summary;
        }
      }
    }

    res.json({ attempts });
  } catch (err) {
    next(err);
  }
});

// Lightweight server timer & lock status heartbeat (avoids refetching full 65-question HTML payload every 25s)
router.get("/:id/time", requireAuth, async (req, res, next) => {
  try {
    const attempt = await TestAttempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: "Test attempt not found" });
    if (attempt.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: "Access denied" });
    }
    const now = new Date();
    await checkAndEnforceDeadline(attempt, now);
    const isCompleted = attempt.status !== "IN_PROGRESS";
    res.json({
      status: attempt.status,
      serverNow: now,
      deadlineAt: attempt.deadlineAt,
      remainingSeconds: isCompleted ? 0 : Math.max(0, Math.floor((attempt.deadlineAt.getTime() - now.getTime()) / 1000)),
    });
  } catch (err) {
    next(err);
  }
});

// Fetch active exam OR completed result + review payload (answers strictly hidden while IN_PROGRESS)
router.get("/:id", requireAuth, async (req, res, next) => {
  try {
    const attempt = await TestAttempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: "Test attempt not found" });
    if (attempt.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: "Access denied" });
    }

    const now = new Date();
    await checkAndEnforceDeadline(attempt, now);

    const qIds = attempt.items.map((it) => it.questionId);
    const isCompleted = attempt.status !== "IN_PROGRESS";

    // Strict security: never expose answers/explanations before submission!
    const projection = isCompleted
      ? {}
      : { answerKey: 0, natMin: 0, natMax: 0, explanationHtml: 0, distractorNotes: 0 };

    const questions = await Question.find({ _id: { $in: qIds } }, projection).lean();
    const qMap = new Map(questions.map((q) => [q._id.toString(), q]));

    const bookmarkSet = new Set((req.user.bookmarks || []).map((b) => b.toString()));
    const resultMap = isCompleted
      ? new Map(attempt.detailedResults.map((r) => [r.order, r]))
      : new Map();

    const populatedItems = attempt.items.map((it) => {
      const q = qMap.get(it.questionId.toString());
      const resObj = resultMap.get(it.order) || null;
      return {
        order: it.order,
        sectionName: it.sectionName,
        status: it.status,
        selectedOption: it.selectedOption,
        selectedOptions: it.selectedOptions,
        natAnswer: it.natAnswer,
        timeSpentSeconds: it.timeSpentSeconds,
        marks: it.marks,
        negativeMarks: it.negativeMarks,
        questionId: it.questionId,
        bookmarked: bookmarkSet.has(it.questionId.toString()),
        question: q || null,
        review: resObj,
      };
    });

    const remainingSeconds = isCompleted
      ? 0
      : Math.max(0, Math.floor((attempt.deadlineAt.getTime() - now.getTime()) / 1000));

    res.json({
      attempt: {
        _id: attempt._id,
        title: attempt.title,
        mode: attempt.mode,
        stream: attempt.stream,
        config: attempt.config,
        status: attempt.status,
        startedAt: attempt.startedAt,
        deadlineAt: attempt.deadlineAt,
        submittedAt: attempt.submittedAt,
        currentQuestionIndex: attempt.currentQuestionIndex,
        remainingSeconds,
        serverNow: now,
        proctoring: attempt.proctoring || { tabSwitchCount: 0, maxTabSwitches: 3, autoSubmittedReason: "", events: [] },
        summary: isCompleted ? attempt.summary : null,
      },
      items: populatedItems,
    });
  } catch (err) {
    next(err);
  }
});

const responseSchema = z.object({
  order: z.number().int().min(1),
  status: z.enum(["NOT_ANSWERED", "ANSWERED", "MARKED_FOR_REVIEW", "ANSWERED_AND_MARKED"]),
  selectedOption: z.string().max(4).optional().default(""),
  selectedOptions: z.array(z.string().max(4)).optional().default([]),
  natAnswer: z.string().max(64).optional().default(""),
  timeSpentDelta: z.number().min(0).max(7200).optional().default(0),
  currentQuestionIndex: z.number().int().min(0).optional(),
});

// Autosave / Save & Next / Clear / Mark for Review endpoint with strict server deadline lock
router.put("/:id/response", requireAuth, async (req, res, next) => {
  try {
    const attempt = await TestAttempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: "Test attempt not found" });
    if (attempt.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: "Access denied" });
    }

    const now = new Date();
    const locked = await checkAndEnforceDeadline(attempt, now);
    if (locked) {
      return res.status(409).json({
        error: "Examination deadline expired or already submitted. Responses are locked.",
        locked: true,
        status: attempt.status,
        submittedAt: attempt.submittedAt,
      });
    }

    const parsed = responseSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid response payload" });
    }

    const { order, status, selectedOption, selectedOptions, natAnswer, timeSpentDelta, currentQuestionIndex } =
      parsed.data;

    const item = attempt.items.find((it) => it.order === order);
    if (!item) {
      return res.status(404).json({ error: `Question #${order} not found in this attempt` });
    }

    item.status = status;
    item.selectedOption = selectedOption;
    item.selectedOptions = selectedOptions;
    item.natAnswer = natAnswer;
    item.timeSpentSeconds = Number(item.timeSpentSeconds || 0) + Number(timeSpentDelta || 0);
    item.lastUpdatedAt = now;

    if (typeof currentQuestionIndex === "number" && currentQuestionIndex < attempt.items.length) {
      attempt.currentQuestionIndex = currentQuestionIndex;
    }

    await attempt.save();

    res.json({
      saved: true,
      order: item.order,
      status: item.status,
      remainingSeconds: Math.max(0, Math.floor((attempt.deadlineAt.getTime() - now.getTime()) / 1000)),
      serverNow: now,
    });
  } catch (err) {
    next(err);
  }
});

// Submit test (idempotent & deadline-aware)
router.post("/:id/submit", requireAuth, async (req, res, next) => {
  try {
    const attempt = await TestAttempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: "Test attempt not found" });
    if (attempt.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: "Access denied" });
    }

    const now = new Date();
    if (attempt.status === "IN_PROGRESS") {
      const subType = now.getTime() >= attempt.deadlineAt.getTime() ? "AUTO_SUBMITTED" : "SUBMITTED";
      await finalizeAttempt(attempt, subType, now);
    }

    res.json({
      attemptId: attempt._id,
      status: attempt.status,
      submittedAt: attempt.submittedAt,
      summary: attempt.summary,
    });
  } catch (err) {
    next(err);
  }
});

const violationSchema = z.object({
  type: z.enum(["TAB_SWITCH", "WINDOW_BLUR", "FULLSCREEN_EXIT", "COPY_ATTEMPT"]),
  detail: z.string().max(200).optional().default(""),
});

// Log proctoring violation (tab switch / window blur / fullscreen exit) & enforce max-strikes auto-submit
router.post("/:id/violation", requireAuth, async (req, res, next) => {
  try {
    const attempt = await TestAttempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: "Test attempt not found" });
    if (attempt.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: "Access denied" });
    }

    const now = new Date();
    const locked = await checkAndEnforceDeadline(attempt, now);
    if (locked) {
      return res.json({
        locked: true,
        autoSubmitted: true,
        status: attempt.status,
        tabSwitchCount: attempt.proctoring?.tabSwitchCount || 0,
        maxTabSwitches: attempt.proctoring?.maxTabSwitches || 3,
        remainingWarnings: 0,
      });
    }

    const parsed = violationSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "Invalid proctoring event" });
    }

    if (!attempt.proctoring) {
      attempt.proctoring = { tabSwitchCount: 0, maxTabSwitches: 3, autoSubmittedReason: "", events: [] };
    }

    const { type, detail } = parsed.data;
    attempt.proctoring.events.push({ type, timestamp: now, detail });

    let autoSubmitted = false;
    if (type === "TAB_SWITCH" || type === "WINDOW_BLUR" || type === "FULLSCREEN_EXIT") {
      attempt.proctoring.tabSwitchCount = Number(attempt.proctoring.tabSwitchCount || 0) + 1;
      const limit = Number(attempt.proctoring.maxTabSwitches || 3);

      if (attempt.proctoring.tabSwitchCount >= limit) {
        attempt.proctoring.autoSubmittedReason = `Examination auto-submitted after ${attempt.proctoring.tabSwitchCount}/${limit} tab-switch or focus-loss violations.`;
        await finalizeAttempt(attempt, "AUTO_SUBMITTED", now);
        autoSubmitted = true;
      }
    }

    if (!autoSubmitted) {
      await attempt.save();
    }

    const limit = Number(attempt.proctoring.maxTabSwitches || 3);
    const count = Number(attempt.proctoring.tabSwitchCount || 0);
    res.json({
      locked: autoSubmitted,
      autoSubmitted,
      status: attempt.status,
      tabSwitchCount: count,
      maxTabSwitches: limit,
      remainingWarnings: Math.max(0, limit - count),
      autoSubmittedReason: attempt.proctoring.autoSubmittedReason || "",
    });
  } catch (err) {
    next(err);
  }
});

export default router;
