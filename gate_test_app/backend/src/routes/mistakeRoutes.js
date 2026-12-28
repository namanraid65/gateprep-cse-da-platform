import express from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { MISTAKE_CATEGORIES, MistakeEntry } from "../models/MistakeEntry.js";
import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { mapQuestionsToAttemptItems } from "../services/testGeneratorService.js";
import { finalizeAttempt } from "../services/timerService.js";
import {
  bookmarkQuestionToNotebook,
  getMistakeNotebookData,
  syncUserMistakes,
  updateMistakeEntry,
} from "../services/mistakeService.js";
import { getActiveHiddenQuestionSets, redactQuestionDoc } from "../services/activeAttemptGuard.js";

const router = express.Router();

// GET /api/mistakes — Full Mistake Notebook (mistakes, stats by subject/topic, revision schedule, unattempted separate)
router.get("/", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const [data, { idSet }] = await Promise.all([
      getMistakeNotebookData(req.user._id, {
        ...req.query,
        stream,
      }),
      getActiveHiddenQuestionSets(req.user._id),
    ]);
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
    const allMistakes = (data.mistakes || []).map((m) => redactQuestionDoc(m, idSet));
    const total = allMistakes.length;
    const pagedMistakes = allMistakes.slice((page - 1) * limit, page * limit);
    res.json({
      ...data,
      mistakes: pagedMistakes,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      unattempted: (data.unattempted || []).map((u) => redactQuestionDoc(u, idSet)),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/mistakes/bookmark — Manually bookmark a difficult question into Mistake Notebook
const bookmarkSchema = z.object({
  questionId: z.string().min(1),
  stream: z.enum(["CS"]).default("CS"),
  errorCategory: z.enum(MISTAKE_CATEGORIES).optional(),
  notes: z.string().max(1500).optional(),
});

router.post("/bookmark", requireAuth, async (req, res, next) => {
  try {
    const parsed = bookmarkSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid bookmark payload" });
    }
    const entry = await bookmarkQuestionToNotebook(req.user._id, parsed.data);
    res.status(201).json({ mistake: entry });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/mistakes/:id — Update category, personal note, resolved state, bookmark, or revision progress
const updateSchema = z.object({
  stream: z.enum(["CS"]).optional(),
  errorCategory: z.enum(MISTAKE_CATEGORIES).optional(),
  notes: z.string().max(1500).optional(),
  resolved: z.boolean().optional(),
  isBookmarked: z.boolean().optional(),
  markRevised: z.boolean().optional(),
  nextRevisionAt: z.string().nullable().optional(),
});

router.patch("/:id", requireAuth, async (req, res, next) => {
  try {
    const parsed = updateSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update payload" });
    }
    const updated = await updateMistakeEntry(req.user._id, req.params.id, parsed.data);
    res.json({ mistake: updated });
  } catch (err) {
    next(err);
  }
});

// POST /api/mistakes/practice-test — Generate a live CBT practice test strictly from previously incorrect questions
const practiceSchema = z.object({
  stream: z.enum(["CS"]).default("CS"),
  subject: z.string().optional().default(""),
  errorCategory: z.string().optional().default(""),
  onlyUnresolved: z.boolean().optional().default(true),
  includeBookmarked: z.boolean().optional().default(false),
  count: z.number().int().min(1).max(65).optional().default(15),
  durationMinutes: z.number().int().min(1).max(180).optional().default(25),
  negativeMarkingEnabled: z.boolean().optional().default(true),
  replacePrevious: z.boolean().optional().default(false),
});

router.post("/practice-test", requireAuth, async (req, res, next) => {
  try {
    const parsed = practiceSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid mistake practice test settings" });
    }
    const cfg = parsed.data;
    await syncUserMistakes(req.user._id, cfg.stream);

    const filter = {
      userId: req.user._id,
      stream: cfg.stream,
    };
    if (cfg.onlyUnresolved) filter.resolved = false;
    if (!cfg.includeBookmarked) filter.entryKind = "INCORRECT";
    if (cfg.subject) filter.subject = cfg.subject;
    if (cfg.errorCategory) filter.errorCategory = cfg.errorCategory;

    const entries = await MistakeEntry.find(filter)
      .sort({ wrongCount: -1, attemptDate: -1 })
      .limit(cfg.count)
      .lean();

    if (!entries.length) {
      return res.status(404).json({
        error: "No matching incorrect questions found in your Mistake Notebook to build a drill.",
      });
    }

    const qIds = entries.map((e) => e.questionId);
    const questions = await Question.find({ _id: { $in: qIds } }).lean();
    if (!questions.length) {
      return res.status(404).json({ error: "Original mistake questions could not be loaded." });
    }

    if (cfg.replacePrevious) {
      const existingActive = await TestAttempt.find({
        userId: req.user._id,
        status: "IN_PROGRESS",
      });
      const nowClose = new Date();
      for (const ex of existingActive) {
        await finalizeAttempt(ex, "SUBMITTED", nowClose);
      }
    }

    const items = mapQuestionsToAttemptItems(questions, cfg.negativeMarkingEnabled);
    const totalMarks = items.reduce((acc, it) => acc + it.marks, 0);
    const startedAt = new Date();
    const deadlineAt = new Date(startedAt.getTime() + cfg.durationMinutes * 60 * 1000);

    const labelParts = [
      cfg.stream,
      cfg.subject || "All Subjects",
      cfg.errorCategory || "",
    ].filter(Boolean);

    const attempt = await TestAttempt.create({
      userId: req.user._id,
      title: `Mistake Recovery Test (${labelParts.join(" · ")})`,
      mode: "CUSTOM",
      stream: cfg.stream,
      config: {
        durationMinutes: cfg.durationMinutes,
        totalMarks,
        questionCount: items.length,
        negativeMarkingEnabled: cfg.negativeMarkingEnabled,
        natTolerance: 0.005,
        subjects: [...new Set(items.map((i) => i.subject))],
        topics: [],
        subtopics: [...new Set(items.map((i) => i.subtopic).filter(Boolean))],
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

export default router;
