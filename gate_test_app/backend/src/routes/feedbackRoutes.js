import express from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { Question } from "../models/Question.js";
import {
  Feedback,
  FEEDBACK_CATEGORIES,
  ISSUE_SEVERITIES,
} from "../models/Feedback.js";
import {
  QuestionReport,
  QUESTION_REPORT_REASONS,
} from "../models/QuestionReport.js";

const router = express.Router();

// Strip query strings, hashes, and exam/attempt IDs from optional page reference so sensitive data is never stored
function sanitizePageRef(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  const noQuery = s.split("?")[0].split("#")[0];
  return noQuery
    .replace(/\/exam\/[a-f0-9]{12,}/i, "/exam/[redacted]")
    .replace(/\/result\/[a-f0-9]{12,}/i, "/result/[redacted]")
    .slice(0, 160);
}

const feedbackSchema = z.object({
  category: z.enum(FEEDBACK_CATEGORIES),
  severity: z.enum(ISSUE_SEVERITIES).optional(),
  description: z.string().trim().min(10, "Please describe the issue or suggestion (at least 10 characters).").max(2000),
  pageRef: z.string().trim().max(240).optional(),
  reproductionSteps: z.string().trim().max(1000).optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
});

const questionReportSchema = z.object({
  questionUid: z.string().trim().min(2, "Question UID is required.").max(120),
  reason: z.enum(QUESTION_REPORT_REASONS),
  description: z.string().trim().min(10, "Please explain the issue (at least 10 characters).").max(2000),
});

function inferDefaultFeedbackSeverity(category) {
  if (category === "Timer Problem") return "P0";
  if (category === "Incorrect Answer" || category === "Incorrect Explanation" || category === "Technical Error" || category === "Mock-Test Experience") {
    return "P1";
  }
  if (category === "Feature Request") return "P3";
  return "P2";
}

function inferDefaultReportSeverity(reason) {
  if (reason === "Incorrect Answer Key" || reason === "Missing Options") return "P1";
  if (reason === "Incorrect Explanation" || reason === "Ambiguous Question") return "P1";
  return "P2";
}

// GET /api/feedback/meta — enum options for forms
router.get("/meta", requireAuth, (req, res) => {
  res.json({
    categories: FEEDBACK_CATEGORIES,
    reportReasons: QUESTION_REPORT_REASONS,
    severities: ISSUE_SEVERITIES,
    isBetaTester: Boolean(req.user.isBetaTester),
    betaInvitedAt: req.user.betaInvitedAt || null,
  });
});

// POST /api/feedback — submit platform feedback (authenticated student)
router.post("/", requireAuth, async (req, res, next) => {
  try {
    const parsed = feedbackSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid feedback submission." });
    }
    const { category, severity, description, pageRef, reproductionSteps, rating } = parsed.data;
    const doc = await Feedback.create({
      userId: req.user._id,
      category,
      severity: severity || inferDefaultFeedbackSeverity(category),
      status: "New",
      description,
      pageRef: sanitizePageRef(pageRef),
      reproductionSteps: reproductionSteps || "",
      rating: rating ?? null,
    });
    res.status(201).json({
      id: doc._id,
      category: doc.category,
      severity: doc.severity,
      status: doc.status,
      pageRef: doc.pageRef,
      rating: doc.rating,
      createdAt: doc.createdAt,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/feedback/mine — ONLY the requesting student's own feedback (no internalNotes)
router.get("/mine", requireAuth, async (req, res, next) => {
  try {
    const items = await Feedback.find({ userId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .select("category severity status description pageRef rating adminResponse resolvedAt createdAt updatedAt")
      .lean();
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

// POST /api/feedback/question-report — report a specific question by UID (NEVER mutates Question)
router.post("/question-report", requireAuth, async (req, res, next) => {
  try {
    const parsed = questionReportSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid question report." });
    }
    const { questionUid, reason, description } = parsed.data;
    const question = await Question.findOne({ uid: questionUid }).select("_id uid").lean();
    if (!question) {
      return res.status(404).json({ error: "Question UID not found in the GATEPrep question bank." });
    }

    const existingOpen = await QuestionReport.findOne({
      reporterId: req.user._id,
      questionUid: question.uid,
      reason,
      status: { $in: ["New", "Under Review", "Planned", "In Progress"] },
    })
      .select("_id status")
      .lean();
    if (existingOpen) {
      return res.status(409).json({
        error: `You already have an open report (${existingOpen.status}) for ${question.uid} with reason "${reason}".`,
        existingReportId: existingOpen._id,
      });
    }

    const report = await QuestionReport.create({
      reporterId: req.user._id,
      questionId: question._id,
      questionUid: question.uid,
      reason,
      description,
      severity: inferDefaultReportSeverity(reason),
      status: "New",
    });

    res.status(201).json({
      id: report._id,
      questionUid: report.questionUid,
      reason: report.reason,
      severity: report.severity,
      status: report.status,
      createdAt: report.createdAt,
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({ error: "Duplicate open report for this question and reason." });
    }
    next(err);
  }
});

// GET /api/feedback/question-report/mine — ONLY the requesting student's own reports (no internalNotes)
router.get("/question-report/mine", requireAuth, async (req, res, next) => {
  try {
    const items = await QuestionReport.find({ reporterId: req.user._id })
      .sort({ createdAt: -1 })
      .limit(50)
      .select("questionUid reason severity status description adminResponse resolvedAt createdAt updatedAt")
      .lean();
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

export default router;
