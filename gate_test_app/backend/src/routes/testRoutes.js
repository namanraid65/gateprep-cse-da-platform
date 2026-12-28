import express from "express";
import { z } from "zod";
import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { User } from "../models/User.js";
import { requireAuth } from "../middleware/auth.js";
import {
  mapQuestionsToAttemptItems,
  selectQuestionsForTest,
} from "../services/testGeneratorService.js";
import {
  checkAndEnforceDeadline,
  finalizeAttempt,
  isStrictExamMode,
} from "../services/timerService.js";
import { gradeItem, isValidNatInput, STRICT_NAT_REGEX } from "../services/gradingService.js";
import { selectAdaptiveQuestions } from "../services/mlClientService.js";
import { getMistakeNotebookData, updateMistakeEntry } from "../services/mistakeService.js";
import {
  getActiveHiddenQuestionSets,
  redactQuestionDoc,
  stripSensitiveAnswerFields,
} from "../services/activeAttemptGuard.js";

const router = express.Router();

const startSchema = z.object({
  title: z.string().min(2).max(150).optional(),
  mode: z.enum(["TOPIC", "SUBJECT", "FULL_MOCK", "PYQ_PAPER", "CUSTOM", "ADAPTIVE"]),
  stream: z.enum(["CS"]).default("CS"),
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
  replacePrevious: z.boolean().optional().default(false),
});

router.post("/start", requireAuth, async (req, res, next) => {
  try {
    const parsed = startSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid test configuration" });
    }
    const cfg = parsed.data;
    const natToleranceExplicit =
      Object.prototype.hasOwnProperty.call(req.body || {}, "natTolerance") &&
      req.body.natTolerance !== undefined &&
      req.body.natTolerance !== null;

    if (cfg.replacePrevious) {
      const existingActive = await TestAttempt.find({
        userId: req.user._id,
        status: "IN_PROGRESS",
      });
      const nowClose = new Date();
      for (const ex of existingActive) {
        await finalizeAttempt(ex, "SUBMITTED", nowClose);
      }
    } else {
      const existingSameMode = await TestAttempt.findOne({
        userId: req.user._id,
        mode: cfg.mode,
        status: "IN_PROGRESS",
      });
      if (existingSameMode) {
        const expired = await checkAndEnforceDeadline(existingSameMode, new Date());
        if (!expired && existingSameMode.status === "IN_PROGRESS") {
          return res.status(409).json({
            error: `You already have an active ${cfg.mode} attempt in progress. Resume it or pass replacePrevious: true to replace it.`,
            activeAttemptId: existingSameMode._id,
            status: existingSameMode.status,
          });
        }
      }
    }
    const isFullMock = cfg.mode === "FULL_MOCK";
    const isPyqPaper = cfg.mode === "PYQ_PAPER";
    const isAdaptive = cfg.mode === "ADAPTIVE";
    const isPracticeMode = !isStrictExamMode(cfg.mode);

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
      isPracticeMode,
      config: {
        durationMinutes,
        totalMarks,
        questionCount: items.length,
        negativeMarkingEnabled: cfg.negativeMarkingEnabled,
        natTolerance: cfg.natTolerance,
        natToleranceExplicit,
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
      isPracticeMode,
      startedAt: attempt.startedAt,
      deadlineAt: attempt.deadlineAt,
      serverNow: new Date(),
      questionCount: items.length,
      totalMarks,
    });
  } catch (err) {
    if (err?.code === 11000) {
      const existing = await TestAttempt.findOne({
        userId: req.user._id,
        mode: req.body?.mode,
        status: "IN_PROGRESS",
      }).select("_id status");
      return res.status(409).json({
        error: "Another active attempt for this test mode was just started. Please resume it.",
        activeAttemptId: existing?._id || null,
      });
    }
    next(err);
  }
});

// List user's tests with optional pagination (auto-enforcing deadlines on any stale in-progress exams)
router.get("/", requireAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
    const [attempts, total] = await Promise.all([
      TestAttempt.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .select("-detailedResults -items -proctoring.events")
        .skip((page - 1) * limit)
        .limit(limit),
      TestAttempt.countDocuments({ userId: req.user._id }),
    ]);

    const now = new Date();
    for (const att of attempts) {
      if (att.status === "IN_PROGRESS" && isStrictExamMode(att.mode) && !att.isPracticeMode && now.getTime() >= att.deadlineAt.getTime()) {
        const fullAtt = await TestAttempt.findById(att._id);
        if (fullAtt) {
          await finalizeAttempt(fullAtt, "AUTO_SUBMITTED", fullAtt.deadlineAt);
          att.status = fullAtt.status;
          att.submittedAt = fullAtt.submittedAt;
          att.summary = fullAtt.summary;
        }
      }
    }

    res.json({
      attempts,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

// Active resumable exams for current user (auto-closes expired ones first)
router.get("/active", requireAuth, async (req, res, next) => {
  try {
    const active = await TestAttempt.find({
      userId: req.user._id,
      status: "IN_PROGRESS",
    })
      .sort({ createdAt: -1 })
      .limit(10);

    const now = new Date();
    const resumable = [];
    for (const att of active) {
      const expired = await checkAndEnforceDeadline(att, now);
      if (!expired && att.status === "IN_PROGRESS") {
        const remainingSeconds = Math.max(0, Math.floor((att.deadlineAt.getTime() - now.getTime()) / 1000));
        const answeredCount = (att.items || []).filter(
          (i) => i.status === "ANSWERED" || i.status === "ANSWERED_AND_MARKED"
        ).length;
        const isPracticeMode = Boolean(att.isPracticeMode) || (att.mode !== "FULL_MOCK" && att.mode !== "PYQ_PAPER");
        const elapsedSeconds = Math.max(0, Math.floor((now.getTime() - new Date(att.startedAt || att.createdAt).getTime()) / 1000));
        resumable.push({
          _id: att._id,
          title: att.title,
          mode: att.mode,
          isPracticeMode,
          stream: att.stream,
          startedAt: att.startedAt,
          deadlineAt: att.deadlineAt,
          remainingSeconds,
          elapsedSeconds,
          questionCount: att.items?.length || 0,
          answeredCount,
          currentQuestionIndex: att.currentQuestionIndex || 0,
        });
      }
    }
    res.json({ activeAttempts: resumable });
  } catch (err) {
    next(err);
  }
});

// Compatibility wrappers delegating to unified MistakeEntry notebook service
router.get("/mistakes", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const [data, { idSet }] = await Promise.all([
      getMistakeNotebookData(req.user._id, { ...req.query, stream }),
      getActiveHiddenQuestionSets(req.user._id),
    ]);
    const redactedMistakes = (data.mistakes || []).map((m) => redactQuestionDoc(m, idSet));
    res.json({
      ...data,
      mistakes: redactedMistakes,
      unattempted: (data.unattempted || []).map((u) => redactQuestionDoc(u, idSet)),
      total: redactedMistakes.length,
    });
  } catch (err) {
    next(err);
  }
});

router.put("/mistakes/:questionId", requireAuth, async (req, res, next) => {
  try {
    if (req.body?.stream && req.body.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const updated = await updateMistakeEntry(req.user._id, req.params.questionId, {
      notes: req.body?.note ?? req.body?.notes,
      errorCategory: req.body?.errorTag ?? req.body?.errorCategory,
      resolved: req.body?.resolved,
      markRevised: req.body?.markRevised,
      stream: "CS",
    });
    res.json({
      mistakeNote: {
        questionId: updated.questionId,
        note: updated.notes,
        errorTag: updated.errorCategory,
        resolved: updated.resolved,
      },
      mistake: updated,
    });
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
    const isPractice = Boolean(attempt.isPracticeMode) || !isStrictExamMode(attempt.mode);
    const isCompleted = attempt.status !== "IN_PROGRESS";
    res.json({
      status: attempt.status,
      isPracticeMode: isPractice,
      serverNow: now,
      deadlineAt: attempt.deadlineAt,
      remainingSeconds:
        isCompleted || isPractice ? 0 : Math.max(0, Math.floor((attempt.deadlineAt.getTime() - now.getTime()) / 1000)),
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
    const isPractice = Boolean(attempt.isPracticeMode) || !isStrictExamMode(attempt.mode);

    // Fetch full docs on server, then strip answer data for any unchecked/unsubmitted items
    const questions = await Question.find({ _id: { $in: qIds } }).lean();
    const qMap = new Map(questions.map((q) => [q._id.toString(), q]));

    const bookmarkSet = new Set((req.user.bookmarks || []).map((b) => b.toString()));
    const resultMap = isCompleted
      ? new Map(attempt.detailedResults.map((r) => [r.order, r]))
      : new Map();

    const populatedItems = attempt.items.map((it) => {
      const rawQ = qMap.get(it.questionId.toString());
      const canSeeAnswer = isCompleted || (isPractice && Boolean(it.checked));
      let q = rawQ || null;
      if (q && !canSeeAnswer) {
        q = stripSensitiveAnswerFields(q);
      }
      const resObj = isCompleted
        ? resultMap.get(it.order) || null
        : isPractice && it.checked && it.checkResult
        ? it.checkResult
        : null;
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
        checked: Boolean(it.checked),
        questionId: it.questionId,
        bookmarked: bookmarkSet.has(it.questionId.toString()),
        question: q,
        review: resObj,
      };
    });

    const remainingSeconds =
      isCompleted || isPractice
        ? 0
        : Math.max(0, Math.floor((attempt.deadlineAt.getTime() - now.getTime()) / 1000));

    res.json({
      attempt: {
        _id: attempt._id,
        title: attempt.title,
        mode: attempt.mode,
        stream: attempt.stream,
        isPracticeMode: isPractice,
        config: attempt.config,
        status: attempt.status,
        startedAt: attempt.startedAt,
        deadlineAt: attempt.deadlineAt,
        submittedAt: attempt.submittedAt,
        currentQuestionIndex: attempt.currentQuestionIndex,
        remainingSeconds,
        serverNow: now,
        proctoring: isPractice
          ? { tabSwitchCount: 0, maxTabSwitches: 0, autoSubmittedReason: "", events: [] }
          : attempt.proctoring || { tabSwitchCount: 0, maxTabSwitches: 3, autoSubmittedReason: "", events: [] },
        summary: isCompleted ? attempt.summary : null,
      },
      items: populatedItems,
    });
  } catch (err) {
    next(err);
  }
});

const responseSchema = z
  .object({
    order: z.number().int().min(1),
    status: z.enum(["NOT_ANSWERED", "ANSWERED", "MARKED_FOR_REVIEW", "ANSWERED_AND_MARKED"]),
    selectedOption: z.enum(["", "A", "B", "C", "D"]).optional().default(""),
    selectedOptions: z.array(z.enum(["A", "B", "C", "D"])).max(4).optional().default([]),
    natAnswer: z
      .string()
      .max(64)
      .refine((v) => v.trim() === "" || STRICT_NAT_REGEX.test(v.trim()), "Invalid NAT numeric format")
      .optional()
      .default(""),
    timeSpentDelta: z.number().min(0).max(7200).optional().default(0),
    currentQuestionIndex: z.number().int().min(0).optional(),
    clientSeq: z.number().int().min(0).optional(),
  })
  .strict();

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

    const {
      order,
      status,
      selectedOption,
      selectedOptions,
      natAnswer,
      timeSpentDelta,
      currentQuestionIndex,
      clientSeq,
    } = parsed.data;

    const item = attempt.items.find((it) => it.order === order);
    if (!item) {
      return res.status(404).json({ error: `Question #${order} not found in this attempt` });
    }

    // Validate response status & prevent conflicting cross-type answer fields
    const trimmedNat = natAnswer.trim();
    const sortedOpts = [...new Set(selectedOptions)].sort();
    const hasForType =
      (item.qtype === "MCQ" && /^[A-D]$/.test(selectedOption)) ||
      (item.qtype === "MSQ" && sortedOpts.length > 0) ||
      (item.qtype === "NAT" && isValidNatInput(trimmedNat));
    const hasWrongTypeField =
      (item.qtype === "MCQ" && (sortedOpts.length > 0 || trimmedNat !== "")) ||
      (item.qtype === "MSQ" && (selectedOption !== "" || trimmedNat !== "")) ||
      (item.qtype === "NAT" && (selectedOption !== "" || sortedOpts.length > 0));

    if (hasWrongTypeField) {
      return res.status(400).json({ error: `Answer payload does not match question type (${item.qtype}).` });
    }
    if ((status === "NOT_ANSWERED" || status === "MARKED_FOR_REVIEW") && hasForType) {
      return res.status(400).json({ error: `Status ${status} cannot include a selected answer.` });
    }
    if ((status === "ANSWERED" || status === "ANSWERED_AND_MARKED") && !hasForType) {
      return res.status(400).json({ error: `Status ${status} requires a valid ${item.qtype} answer.` });
    }

    // Ignore stale out-of-order asynchronous writes when clientSeq is supplied
    if (typeof clientSeq === "number" && clientSeq > 0 && Number(item.clientSeq || 0) > clientSeq) {
      return res.json({
        saved: true,
        staleIgnored: true,
        order,
        status: item.status,
        remainingSeconds: Math.max(0, Math.floor((attempt.deadlineAt.getTime() - now.getTime()) / 1000)),
        serverNow: now,
      });
    }

    // Clamp time delta against total elapsed exam duration to prevent forged analytics inflation
    const elapsedAttemptSec = Math.max(0, Math.ceil((now.getTime() - attempt.startedAt.getTime()) / 1000) + 5);
    const otherItemsTime = attempt.items.reduce(
      (sum, it) => (it.order === order ? sum : sum + Number(it.timeSpentSeconds || 0)),
      0
    );
    const maxItemBudget = Math.max(0, elapsedAttemptSec - otherItemsTime);
    const nextItemTime = Math.min(maxItemBudget, Number(item.timeSpentSeconds || 0) + Number(timeSpentDelta || 0));

    // Once a question is checked in Practice mode, lock its submitted answer so analytics & mistakes remain accurate
    const updateSet = item.checked
      ? {
          "items.$.timeSpentSeconds": nextItemTime,
          "items.$.lastUpdatedAt": now,
        }
      : {
          "items.$.status": status,
          "items.$.selectedOption": item.qtype === "MCQ" ? selectedOption : "",
          "items.$.selectedOptions": item.qtype === "MSQ" ? sortedOpts : [],
          "items.$.natAnswer": item.qtype === "NAT" ? trimmedNat : "",
          "items.$.timeSpentSeconds": nextItemTime,
          "items.$.lastUpdatedAt": now,
          ...(typeof clientSeq === "number" && clientSeq > 0 ? { "items.$.clientSeq": clientSeq } : {}),
        };
    if (typeof currentQuestionIndex === "number" && currentQuestionIndex < attempt.items.length) {
      updateSet.currentQuestionIndex = currentQuestionIndex;
    }

    const filterClause = {
      _id: attempt._id,
      status: "IN_PROGRESS",
      items: {
        $elemMatch: {
          order,
          ...(typeof clientSeq === "number" && clientSeq > 0 && !item.checked
            ? { $or: [{ clientSeq: { $exists: false } }, { clientSeq: { $lte: clientSeq } }] }
            : {}),
        },
      },
    };

    const updated = await TestAttempt.findOneAndUpdate(filterClause, { $set: updateSet }, { new: true });
    if (!updated) {
      const latest = await TestAttempt.findById(attempt._id);
      if (latest?.status === "IN_PROGRESS" && typeof clientSeq === "number" && clientSeq > 0) {
        return res.json({
          saved: true,
          staleIgnored: true,
          order,
          status: latest.items.find((it) => it.order === order)?.status || status,
          remainingSeconds: Math.max(0, Math.floor((latest.deadlineAt.getTime() - now.getTime()) / 1000)),
          serverNow: now,
        });
      }
      return res.status(409).json({
        error: "Examination deadline expired or already submitted. Responses are locked.",
        locked: true,
        status: latest?.status || "AUTO_SUBMITTED",
        submittedAt: latest?.submittedAt || now,
      });
    }

    res.json({
      saved: true,
      order,
      status,
      remainingSeconds: Math.max(0, Math.floor((updated.deadlineAt.getTime() - now.getTime()) / 1000)),
      serverNow: now,
    });
  } catch (err) {
    next(err);
  }
});

// Instant per-question answer check in Practice Mode (disabled in strict FULL_MOCK / PYQ_PAPER)
router.post("/:id/check", requireAuth, async (req, res, next) => {
  try {
    const attempt = await TestAttempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: "Test attempt not found" });
    if (attempt.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: "Access denied" });
    }
    const isPractice = Boolean(attempt.isPracticeMode) || !isStrictExamMode(attempt.mode);
    if (!isPractice) {
      return res.status(403).json({ error: "Instant answer checking is disabled in strict Mock/PYQ examination mode." });
    }
    if (attempt.status !== "IN_PROGRESS") {
      return res.status(409).json({ error: "Practice session is already finished." });
    }

    const parsed = responseSchema.safeParse({ ...req.body, status: "ANSWERED" });
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid answer payload" });
    }
    const { order, selectedOption, selectedOptions, natAnswer, timeSpentDelta, currentQuestionIndex } = parsed.data;
    const item = attempt.items.find((it) => it.order === order);
    if (!item) return res.status(404).json({ error: `Question #${order} not found in this session` });

    const q = await Question.findById(item.questionId).lean();
    if (!q) return res.status(404).json({ error: "Question record missing" });

    if (item.checked && item.checkResult) {
      return res.json({
        checked: true,
        order,
        status: item.status,
        selectedOption: item.selectedOption,
        selectedOptions: item.selectedOptions,
        natAnswer: item.natAnswer,
        result: {
          ...(item.checkResult.toObject?.() || item.checkResult),
          answerKey: q.answerKey,
          explanationHtml: q.explanationHtml || "",
        },
      });
    }

    const hasAns =
      (q.qtype === "MCQ" && /^[A-D]$/.test(selectedOption)) ||
      (q.qtype === "MSQ" && selectedOptions.length > 0) ||
      (q.qtype === "NAT" && natAnswer.trim() !== "");
    if (!hasAns) {
      return res.status(400).json({ error: "Please select or enter an answer before submitting this question." });
    }

    const now = new Date();
    const elapsedAttemptSec = Math.max(0, Math.ceil((now.getTime() - attempt.startedAt.getTime()) / 1000) + 5);
    const otherItemsTime = attempt.items.reduce(
      (sum, it) => (it.order === order ? sum : sum + Number(it.timeSpentSeconds || 0)),
      0
    );
    const maxItemBudget = Math.max(0, elapsedAttemptSec - otherItemsTime);
    const nextTime = Math.min(maxItemBudget, Number(item.timeSpentSeconds || 0) + Number(timeSpentDelta || 0));

    const sortedOpts = [...new Set(selectedOptions)].sort();
    const graded = gradeItem(
      {
        order: item.order,
        questionId: item.questionId,
        qtype: item.qtype,
        marks: item.marks,
        negativeMarks: item.negativeMarks,
        status: "ANSWERED",
        selectedOption,
        selectedOptions: sortedOpts,
        natAnswer,
      },
      q,
      {
        negativeMarkingEnabled: attempt.config?.negativeMarkingEnabled !== false,
        natTolerance: attempt.config?.natToleranceExplicit ? attempt.config.natTolerance : undefined,
      }
    );

    const checkResult = {
      isCorrect: graded.isCorrect,
      isAttempted: graded.isAttempted,
      isMTA: graded.isMTA,
      marksAwarded: graded.marksAwarded,
      negativeDeducted: graded.negativeDeducted,
      userAnswerDisplay: graded.userAnswerDisplay,
      correctAnswerDisplay: graded.correctAnswerDisplay,
    };

    const updateSet = {
      "items.$.status": "ANSWERED",
      "items.$.selectedOption": selectedOption,
      "items.$.selectedOptions": sortedOpts,
      "items.$.natAnswer": natAnswer,
      "items.$.timeSpentSeconds": nextTime,
      "items.$.lastUpdatedAt": now,
      "items.$.checked": true,
      "items.$.checkResult": checkResult,
    };
    if (typeof currentQuestionIndex === "number" && currentQuestionIndex < attempt.items.length) {
      updateSet.currentQuestionIndex = currentQuestionIndex;
    }

    await TestAttempt.updateOne({ _id: attempt._id, "items.order": order }, { $set: updateSet });

    res.json({
      checked: true,
      order,
      status: "ANSWERED",
      selectedOption,
      selectedOptions: sortedOpts,
      natAnswer,
      result: {
        ...checkResult,
        answerKey: q.answerKey,
        explanationHtml: q.explanationHtml || "",
      },
    });
  } catch (err) {
    next(err);
  }
});

// Submit test (idempotent & deadline-aware; practice sessions submit manually without deadline auto-submit)
router.post("/:id/submit", requireAuth, async (req, res, next) => {
  try {
    const attempt = await TestAttempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: "Test attempt not found" });
    if (attempt.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: "Access denied" });
    }

    const now = new Date();
    if (attempt.status === "IN_PROGRESS") {
      const strict = isStrictExamMode(attempt.mode) && !attempt.isPracticeMode;
      const subType = strict && now.getTime() >= attempt.deadlineAt.getTime() ? "AUTO_SUBMITTED" : "SUBMITTED";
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

const violationSchema = z
  .object({
    type: z.enum(["TAB_SWITCH", "WINDOW_BLUR", "FULLSCREEN_EXIT", "COPY_ATTEMPT"]),
    detail: z.string().max(200).optional().default(""),
  })
  .strict();

// Log proctoring violation (tab switch / window blur / fullscreen exit) & enforce max-strikes auto-submit
router.post("/:id/violation", requireAuth, async (req, res, next) => {
  try {
    const attempt = await TestAttempt.findById(req.params.id);
    if (!attempt) return res.status(404).json({ error: "Test attempt not found" });
    if (attempt.userId.toString() !== req.user._id.toString()) {
      return res.status(403).json({ error: "Access denied" });
    }

    const isPractice = Boolean(attempt.isPracticeMode) || !isStrictExamMode(attempt.mode);
    if (isPractice) {
      return res.json({
        locked: false,
        autoSubmitted: false,
        isPracticeMode: true,
        status: attempt.status,
        tabSwitchCount: 0,
        maxTabSwitches: 0,
        remainingWarnings: 0,
      });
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
    const isStrike = type === "TAB_SWITCH" || type === "WINDOW_BLUR" || type === "FULLSCREEN_EXIT";
    const limit = Number(attempt.proctoring?.maxTabSwitches || 3);

    // Server-side 2-second deduplication prevents paired blur + visibilitychange events from double-counting
    const dedupeCutoff = new Date(now.getTime() - 2000);
    const hasRecentStrike =
      isStrike &&
      (attempt.proctoring?.events || []).some(
        (ev) =>
          (ev.type === "TAB_SWITCH" || ev.type === "WINDOW_BLUR" || ev.type === "FULLSCREEN_EXIT") &&
          ev.timestamp &&
          new Date(ev.timestamp).getTime() >= dedupeCutoff.getTime()
      );
    if (hasRecentStrike) {
      const curCount = Number(attempt.proctoring?.tabSwitchCount || 0);
      return res.json({
        deduplicated: true,
        locked: false,
        autoSubmitted: false,
        status: attempt.status,
        tabSwitchCount: curCount,
        maxTabSwitches: limit,
        remainingWarnings: Math.max(0, limit - curCount),
      });
    }

    const updated = await TestAttempt.findOneAndUpdate(
      { _id: attempt._id, status: "IN_PROGRESS" },
      {
        $push: {
          "proctoring.events": {
            $each: [{ type, timestamp: now, detail }],
            $slice: -50,
          },
        },
        ...(isStrike ? { $inc: { "proctoring.tabSwitchCount": 1 } } : {}),
      },
      { returnDocument: "after" }
    );

    if (!updated) {
      const latest = await TestAttempt.findById(attempt._id);
      return res.json({
        locked: true,
        autoSubmitted: true,
        status: latest?.status || "AUTO_SUBMITTED",
        tabSwitchCount: latest?.proctoring?.tabSwitchCount || 0,
        maxTabSwitches: limit,
        remainingWarnings: 0,
      });
    }

    const count = Number(updated.proctoring?.tabSwitchCount || 0);
    let autoSubmitted = false;
    if (isStrike && count >= limit) {
      updated.proctoring.autoSubmittedReason = `Session auto-submitted after ${count}/${limit} browser focus-loss events.`;
      await finalizeAttempt(updated, "AUTO_SUBMITTED", now);
      autoSubmitted = true;
    }

    res.json({
      locked: autoSubmitted,
      autoSubmitted,
      status: updated.status,
      tabSwitchCount: count,
      maxTabSwitches: limit,
      remainingWarnings: Math.max(0, limit - count),
      autoSubmittedReason: updated.proctoring?.autoSubmittedReason || "",
    });
  } catch (err) {
    next(err);
  }
});

export default router;
