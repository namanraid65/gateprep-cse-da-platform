import express from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import { User } from "../models/User.js";
import { Question, REVIEW_STATUSES } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { AdminAuditLog, ADMIN_ACTIONS, recordAdminAuditLog } from "../models/AdminAuditLog.js";
import { parseNatRanges } from "../services/gradingService.js";
import { computeNegativeMarks } from "../services/testGeneratorService.js";
import { isOfficialCs2027Entry } from "../services/cs2027SyllabusAllowlist.js";
import { getMlHealthAndMetrics } from "../services/mlClientService.js";
import { BackupMetadata } from "../models/BackupMetadata.js";
import { BACKUP_COLLECTIONS } from "../services/backupService.js";
import { runDataIntegrityChecks } from "../services/integrityService.js";
import {
  Feedback,
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
  ISSUE_SEVERITIES,
} from "../models/Feedback.js";
import {
  QuestionReport,
  QUESTION_REPORT_REASONS,
} from "../models/QuestionReport.js";
import { AiInteraction } from "../models/AiInteraction.js";
import { SyllabusProgress } from "../models/SyllabusProgress.js";
import { FormulaNote } from "../models/FormulaNote.js";
import { StudyPlan } from "../models/StudyPlan.js";

const router = express.Router();

// Every route inside /api/admin strictly requires valid JWT + admin role on the backend
router.use(requireAuth, requireAdmin);

let lastMlHealthyAt = null;

function validateAnswerKeyForType(qtype, rawKey) {
  const key = String(rawKey || "").trim();
  if (!key) return { ok: false, error: "Answer key is required" };
  if (/mta|marks\s*to\s*all/i.test(key)) return { ok: true, key, natMin: null, natMax: null };
  if (qtype === "MCQ") {
    if (!/^[A-D](\s+OR\s+[A-D])*$/i.test(key)) return { ok: false, error: "MCQ answerKey must be A-D (or 'A OR C')" };
    return { ok: true, key, natMin: null, natMax: null };
  }
  if (qtype === "MSQ") {
    if (!/^[A-D](\s*[;,]\s*[A-D])*$/i.test(key)) return { ok: false, error: "MSQ answerKey must be A-D separated by ';' or ','" };
    return { ok: true, key, natMin: null, natMax: null };
  }
  const rng = parseNatRanges(key);
  if (!rng.ranges.length) return { ok: false, error: "NAT answerKey must be a number or valid range" };
  return {
    ok: true,
    key,
    natMin: Math.min(...rng.ranges.map((r) => r[0])),
    natMax: Math.max(...rng.ranges.map((r) => r[1])),
  };
}

async function computePlatformHealth() {
  const dbReady = mongoose.connection.readyState === 1;
  const mlInfo = await getMlHealthAndMetrics();
  const mlOnline = Boolean(mlInfo?.online && mlInfo?.health?.ok);
  const ragDocs = Number(mlInfo?.health?.rag_documents || 0);
  if (mlOnline) lastMlHealthyAt = new Date().toISOString();

  const mlCompatible = mlInfo?.health?.artifact_status?.compatible !== false;
  const mlStatus = mlOnline ? (mlCompatible ? "online" : "degraded") : "unavailable";
  const ragStatus = mlOnline ? (ragDocs > 0 ? "online" : "degraded") : "fallback";

  return {
    backend: { status: "online" },
    mongodb: { status: dbReady ? "online" : "unavailable" },
    mlService: {
      status: mlStatus,
      modelsLoaded: Boolean(mlInfo?.health?.models_loaded),
      syntheticOnly: Boolean(mlInfo?.health?.artifact_status?.synthetic_only ?? true),
      lastSuccessfulCheck: lastMlHealthyAt,
    },
    ragService: {
      status: ragStatus,
      documentsIndexed: ragDocs,
      corpusVersion: mlInfo?.health?.rag_corpus_version || null,
      embeddingBackend: mlInfo?.health?.embedding_backend || "mongodb-hybrid-fallback",
    },
    aiTutor: {
      status: mlOnline ? "online" : "degraded",
      mode: mlOnline ? "live_rag" : "express_fallback",
    },
    checkedAt: new Date().toISOString(),
  };
}

// 1. GET /api/admin/overview — Live DB statistics + service health + recent audit activity
router.get("/overview", async (req, res, next) => {
  try {
    const thirtyDaysAgo = new Date(Date.now() - 30 * 86400_000);
    const [
      totalStudents,
      activeStudents,
      disabledAccounts,
      totalQuestions,
      eligibleActiveQuestions,
      ineligibleQuestions,
      reviewAgg,
      totalAttempts,
      completedMocks,
      perfAgg,
      recentLogs,
      health,
    ] = await Promise.all([
      User.countDocuments({ role: "student" }),
      User.countDocuments({
        role: "student",
        isActive: { $ne: false },
        $or: [{ lastLoginAt: { $gte: thirtyDaysAgo } }, { createdAt: { $gte: thirtyDaysAgo } }],
      }),
      User.countDocuments({ isActive: false }),
      Question.countDocuments({}),
      Question.countDocuments({ isValidated: true, csSyllabusEligible: true, streams: "CS" }),
      Question.countDocuments({ csSyllabusEligible: false }),
      Question.aggregate([{ $group: { _id: { $ifNull: ["$reviewStatus", "Verified"] }, count: { $sum: 1 } } }]),
      TestAttempt.countDocuments({}),
      TestAttempt.countDocuments({ mode: "FULL_MOCK", status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] } }),
      TestAttempt.aggregate([
        { $match: { status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] } } },
        {
          $group: {
            _id: null,
            avgAccuracy: { $avg: "$summary.accuracy" },
            avgPercentage: { $avg: "$summary.percentage" },
            count: { $sum: 1 },
          },
        },
      ]),
      AdminAuditLog.find({}).sort({ createdAt: -1 }).limit(10).lean(),
      computePlatformHealth(),
    ]);

    const byReviewStatus = Object.fromEntries(reviewAgg.map((r) => [r._id, r.count]));
    const needsAcademicReview =
      (byReviewStatus["Needs Correction"] || 0) +
      (byReviewStatus["Ambiguous"] || 0) +
      (byReviewStatus["Unverified Source"] || 0);

    res.json({
      students: {
        totalRegistered: totalStudents,
        activeLast30d: activeStudents,
        disabledAccounts,
      },
      questions: {
        total: totalQuestions,
        eligibleActive: eligibleActiveQuestions,
        ineligiblePreserved: ineligibleQuestions,
        validated: (byReviewStatus["Verified"] || 0),
        pendingVerification: byReviewStatus["Pending Verification"] || 0,
        rejectedInvalid: byReviewStatus["Invalid"] || 0,
        needsAcademicReview,
        byReviewStatus,
      },
      tests: {
        totalAttempts,
        completedMocks,
        completedTotal: perfAgg[0]?.count || 0,
        avgAccuracy: Number((perfAgg[0]?.avgAccuracy || 0).toFixed(1)),
        avgScorePct: Number((perfAgg[0]?.avgPercentage || 0).toFixed(1)),
      },
      health,
      recentActivity: recentLogs,
    });
  } catch (err) {
    next(err);
  }
});

// 2. GET /api/admin/health — Operational health (zero internal URLs/secrets)
router.get("/health", async (req, res, next) => {
  try {
    res.json(await computePlatformHealth());
  } catch (err) {
    next(err);
  }
});

// 3. GET /api/admin/questions — Full admin search/filter question list (paginated)
router.get("/questions", async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const filter = {};

    if (req.query.subject) filter.subject = String(req.query.subject).trim();
    if (req.query.topic) filter.topic = String(req.query.topic).trim();
    if (req.query.subtopic) filter.subtopic = String(req.query.subtopic).trim();
    if (req.query.qtype) filter.qtype = String(req.query.qtype).trim();
    if (req.query.difficulty) filter.difficulty = String(req.query.difficulty).trim();
    if (req.query.sourceType) filter.sourceType = String(req.query.sourceType).trim();
    if (req.query.reviewStatus && REVIEW_STATUSES.includes(String(req.query.reviewStatus))) {
      filter.reviewStatus = String(req.query.reviewStatus);
    }
    if (req.query.validated === "true") filter.isValidated = true;
    else if (req.query.validated === "false") filter.isValidated = false;
    if (req.query.eligible === "true") filter.csSyllabusEligible = true;
    else if (req.query.eligible === "false") filter.csSyllabusEligible = false;
    if (req.query.year) {
      const y = Number.parseInt(req.query.year, 10);
      if (Number.isFinite(y)) filter.year = y;
    }
    if (req.query.search) {
      const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ uid: rx }, { stemHtml: rx }, { topic: rx }, { subtopic: rx }];
    }

    const [items, total] = await Promise.all([
      Question.find(filter)
        .sort({ isValidated: 1, updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Question.countDocuments(filter),
    ]);

    res.json({
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

// 4. PATCH /api/admin/questions/:id — Validated question edit / archive (never deletes, preserves UID & version history)
const editQuestionSchema = z.object({
  subject: z.string().min(2).max(100).optional(),
  topic: z.string().min(2).max(150).optional(),
  subtopic: z.string().min(2).max(180).optional(),
  difficulty: z.enum(["Easy", "Medium", "Hard"]).optional(),
  difficultySource: z.enum(["Estimated", "Measured"]).optional(),
  stemHtml: z.string().min(5).optional(),
  codeHtml: z.string().optional(),
  explanationHtml: z.string().min(5).optional(),
  answerKey: z.string().min(1).max(120).optional(),
  options: z
    .object({
      A: z.object({ html: z.string().optional().default(""), img: z.string().nullable().optional() }).optional(),
      B: z.object({ html: z.string().optional().default(""), img: z.string().nullable().optional() }).optional(),
      C: z.object({ html: z.string().optional().default(""), img: z.string().nullable().optional() }).optional(),
      D: z.object({ html: z.string().optional().default(""), img: z.string().nullable().optional() }).optional(),
    })
    .optional(),
  archived: z.boolean().optional(),
  reason: z.string().min(4).max(600),
});

router.patch("/questions/:id", async (req, res, next) => {
  try {
    const parsed = editQuestionSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid question edit payload" });
    }
    const q = await Question.findById(req.params.id);
    if (!q) return res.status(404).json({ error: "Question not found" });

    const d = parsed.data;
    const isSelfCreated = q.createdBy && q.createdBy.toString() === req.user._id.toString();
    if (d.answerKey && d.answerKey.trim() !== q.answerKey && isSelfCreated) {
      return res.status(403).json({
        error: "Question creators cannot independently alter the answer key of their own questions.",
      });
    }

    const beforeSummary = {
      subject: q.subject,
      topic: q.topic,
      subtopic: q.subtopic,
      difficulty: q.difficulty,
      answerKey: q.answerKey,
      reviewStatus: q.reviewStatus,
      isValidated: q.isValidated,
      version: q.version,
    };

    const prevKey = q.answerKey;
    let action = "QUESTION_EDIT";

    if (d.answerKey && d.answerKey.trim() !== q.answerKey) {
      const check = validateAnswerKeyForType(q.qtype, d.answerKey);
      if (!check.ok) return res.status(400).json({ error: check.error });
      q.answerKey = check.key;
      q.natMin = check.natMin;
      q.natMax = check.natMax;
      action = "QUESTION_ANSWER_CHANGE";
    }

    if (d.options && q.qtype !== "NAT") {
      for (const k of ["A", "B", "C", "D"]) {
        if (d.options[k]) q.options[k] = { html: d.options[k].html ?? q.options[k]?.html ?? "", img: d.options[k].img ?? q.options[k]?.img ?? null };
      }
    }

    if (d.subject) q.subject = d.subject.trim();
    if (d.topic) q.topic = d.topic.trim();
    if (d.subtopic) q.subtopic = d.subtopic.trim();
    if (d.difficulty) q.difficulty = d.difficulty;
    if (d.difficultySource) q.difficultySource = d.difficultySource;
    if (d.stemHtml) q.stemHtml = d.stemHtml;
    if (d.codeHtml !== undefined) q.codeHtml = d.codeHtml;
    if (d.explanationHtml) q.explanationHtml = d.explanationHtml;

    const inOfficial = isOfficialCs2027Entry(q.subject, q.topic, q.subtopic);
    q.csSyllabusEligible = inOfficial && !d.archived;
    q.streams = q.csSyllabusEligible ? ["CS"] : [];

    if (d.archived === true) {
      q.isValidated = false;
      q.reviewStatus = "Invalid";
      action = "QUESTION_ARCHIVE";
    }

    q.version = Number(q.version || 1) + 1;
    q.adminEdited = true;
    q.reviewReason = d.reason.trim();
    q.reviewedAt = new Date();
    q.correctionHistory.push({
      version: q.version,
      previousStatus: beforeSummary.reviewStatus || "Verified",
      newStatus: q.reviewStatus,
      previousAnswerKey: prevKey,
      newAnswerKey: q.answerKey,
      reason: d.reason.trim(),
      reviewedBy: req.user.name,
      reviewedAt: q.reviewedAt,
    });
    if (q.correctionHistory.length > 30) q.correctionHistory = q.correctionHistory.slice(-30);
    await q.save();

    await recordAdminAuditLog({
      adminUser: req.user,
      action,
      targetType: "QUESTION",
      targetId: q.uid,
      reason: d.reason.trim(),
      beforeSummary,
      afterSummary: {
        subject: q.subject,
        topic: q.topic,
        subtopic: q.subtopic,
        difficulty: q.difficulty,
        answerKey: q.answerKey,
        reviewStatus: q.reviewStatus,
        isValidated: q.isValidated,
        version: q.version,
      },
    });

    res.json({ question: q });
  } catch (err) {
    next(err);
  }
});

// 5. POST /api/admin/questions/import — Bulk JSON import with dry-run preview & safe non-overwriting rules
const bulkImportItemSchema = z.object({
  uid: z.string().min(2).max(120),
  sourceType: z.enum(["MANUAL_VERIFIED", "AI_GENERATED", "PYQ"]).optional().default("MANUAL_VERIFIED"),
  year: z.number().int().min(1980).max(2100).nullable().optional().default(null),
  subject: z.string().min(2).max(100),
  topic: z.string().min(2).max(150),
  subtopic: z.string().min(2).max(180),
  difficulty: z.enum(["Easy", "Medium", "Hard"]).optional().default("Medium"),
  qtype: z.enum(["MCQ", "MSQ", "NAT"]),
  marks: z.union([z.literal(1), z.literal(2)]).optional().default(1),
  stemHtml: z.string().min(5),
  codeHtml: z.string().optional().default(""),
  options: z
    .object({
      A: z.object({ html: z.string().optional().default(""), img: z.string().nullable().optional() }).optional(),
      B: z.object({ html: z.string().optional().default(""), img: z.string().nullable().optional() }).optional(),
      C: z.object({ html: z.string().optional().default(""), img: z.string().nullable().optional() }).optional(),
      D: z.object({ html: z.string().optional().default(""), img: z.string().nullable().optional() }).optional(),
    })
    .optional(),
  answerKey: z.string().min(1).max(120),
  explanationHtml: z.string().min(5),
});

router.post("/questions/import", async (req, res, next) => {
  try {
    const dryRun = req.body?.dryRun !== false;
    const rawItems = Array.isArray(req.body?.questions) ? req.body.questions : null;
    if (!rawItems || rawItems.length === 0) {
      return res.status(400).json({ error: "Provide a non-empty 'questions' array for import." });
    }
    if (rawItems.length > 200) {
      return res.status(400).json({ error: "Bulk import is limited to 200 questions per batch." });
    }

    const incomingUids = rawItems.map((x) => String(x?.uid || "").trim()).filter(Boolean);
    const existingDocs = await Question.find({ uid: { $in: incomingUids } }).select("uid").lean();
    const existingUidSet = new Set(existingDocs.map((d) => d.uid));
    const batchSeen = new Set();

    const toInsert = [];
    const errors = [];
    let skippedDuplicates = 0;

    rawItems.forEach((raw, idx) => {
      const parsed = bulkImportItemSchema.safeParse(raw);
      if (!parsed.success) {
        errors.push({ index: idx, uid: raw?.uid || "", reason: parsed.error.issues[0]?.message || "Schema validation failed" });
        return;
      }
      const d = parsed.data;
      if (existingUidSet.has(d.uid) || batchSeen.has(d.uid)) {
        skippedDuplicates += 1;
        errors.push({ index: idx, uid: d.uid, reason: "Duplicate UID skipped (existing records are never overwritten)" });
        return;
      }
      if (!isOfficialCs2027Entry(d.subject.trim(), d.topic.trim(), d.subtopic.trim())) {
        errors.push({ index: idx, uid: d.uid, reason: "Invalid or out-of-syllabus GATE 2027 CS (subject, topic, subtopic)" });
        return;
      }
      if (d.qtype !== "NAT") {
        const opts = d.options || {};
        if (!opts.A?.html?.trim() || !opts.B?.html?.trim() || !opts.C?.html?.trim() || !opts.D?.html?.trim()) {
          errors.push({ index: idx, uid: d.uid, reason: "All 4 options (A-D) are required for MCQ/MSQ" });
          return;
        }
      }
      const akCheck = validateAnswerKeyForType(d.qtype, d.answerKey);
      if (!akCheck.ok) {
        errors.push({ index: idx, uid: d.uid, reason: akCheck.error });
        return;
      }
      batchSeen.add(d.uid);
      // Imported questions ALWAYS enter as Pending Verification until independently approved
      toInsert.push({
        uid: d.uid,
        streams: ["CS"],
        csSyllabusEligible: true,
        sourceType: d.sourceType === "PYQ" ? "MANUAL_VERIFIED" : d.sourceType, // Never let bulk import impersonate official PYQs silently
        isValidated: false,
        reviewStatus: "Pending Verification",
        reviewReason: "Imported via bulk JSON import — awaiting independent review.",
        year: d.year,
        subject: d.subject.trim(),
        topic: d.topic.trim(),
        subtopic: d.subtopic.trim(),
        difficulty: d.difficulty,
        difficultySource: "Estimated",
        qtype: d.qtype,
        marks: d.marks,
        negativeMarks: computeNegativeMarks(d.qtype, d.marks),
        stemHtml: d.stemHtml,
        codeHtml: d.codeHtml || "",
        options: d.options || { A: { html: "", img: null }, B: { html: "", img: null }, C: { html: "", img: null }, D: { html: "", img: null } },
        answerKey: akCheck.key,
        natMin: akCheck.natMin,
        natMax: akCheck.natMax,
        natTolerance: 0.01,
        explanationHtml: d.explanationHtml,
        createdBy: req.user._id,
      });
    });

    let inserted = 0;
    if (!dryRun && toInsert.length > 0) {
      const insertedDocs = await Question.insertMany(toInsert, { ordered: false });
      inserted = insertedDocs.length;
      await recordAdminAuditLog({
        adminUser: req.user,
        action: "BULK_IMPORT",
        targetType: "BULK_IMPORT",
        targetId: `batch_${Date.now()}`,
        reason: `Imported ${inserted} questions (skippedDuplicates=${skippedDuplicates}, rejected=${errors.length - skippedDuplicates})`,
        afterSummary: { totalReceived: rawItems.length, inserted, skippedDuplicates, rejected: errors.length - skippedDuplicates },
      });
    }

    res.json({
      dryRun,
      totalReceived: rawItems.length,
      readyToInsert: toInsert.length,
      inserted,
      updated: 0,
      skippedDuplicates,
      rejected: errors.length - skippedDuplicates,
      errors,
    });
  } catch (err) {
    next(err);
  }
});

// 6. GET /api/admin/students — Paginated student management list (strictly excludes passwords & tokens)
router.get("/students", async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const filter = {};
    if (req.query.status === "active") filter.isActive = { $ne: false };
    else if (req.query.status === "disabled") filter.isActive = false;
    if (req.query.role === "student" || req.query.role === "admin") filter.role = req.query.role;
    if (req.query.search) {
      const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ name: rx }, { email: rx }];
    }

    const [users, total] = await Promise.all([
      User.find(filter)
        .select("name email role authProvider targetStream isBetaTester betaInvitedAt isActive disabledReason disabledAt lastLoginAt createdAt")
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const userIds = users.map((u) => u._id);
    const attAgg = await TestAttempt.aggregate([
      { $match: { userId: { $in: userIds } } },
      {
        $group: {
          _id: "$userId",
          totalAttempts: { $sum: 1 },
          completedAttempts: {
            $sum: { $cond: [{ $in: ["$status", ["SUBMITTED", "AUTO_SUBMITTED"]] }, 1, 0] },
          },
          avgAccuracy: {
            $avg: { $cond: [{ $in: ["$status", ["SUBMITTED", "AUTO_SUBMITTED"]] }, "$summary.accuracy", null] },
          },
        },
      },
    ]);
    const statsByUid = new Map(attAgg.map((r) => [String(r._id), r]));

    res.json({
      students: users.map((u) => {
        const st = statsByUid.get(String(u._id));
        return {
          ...u,
          isActive: u.isActive !== false,
          totalAttempts: st?.totalAttempts || 0,
          completedAttempts: st?.completedAttempts || 0,
          avgAccuracy: st?.avgAccuracy != null ? Number(st.avgAccuracy.toFixed(1)) : null,
        };
      }),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

// 7. PATCH /api/admin/students/:id/status — Disable/reactivate student account (logged, prevents self-disable)
const studentStatusSchema = z.object({
  isActive: z.boolean(),
  reason: z.string().min(4).max(300),
});

router.patch("/students/:id/status", async (req, res, next) => {
  try {
    const parsed = studentStatusSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid status payload" });
    }
    if (req.params.id === req.user._id.toString()) {
      return res.status(400).json({ error: "Administrators cannot disable their own account." });
    }
    const target = await User.findById(req.params.id).select("name email role isActive disabledReason");
    if (!target) return res.status(404).json({ error: "Account not found" });

    const before = { isActive: target.isActive !== false, disabledReason: target.disabledReason || "" };
    target.isActive = parsed.data.isActive;
    target.disabledReason = parsed.data.isActive ? "" : parsed.data.reason.trim();
    target.disabledAt = parsed.data.isActive ? null : new Date();
    await target.save();

    await recordAdminAuditLog({
      adminUser: req.user,
      action: "STUDENT_STATUS_CHANGE",
      targetType: "USER",
      targetId: target._id.toString(),
      reason: parsed.data.reason.trim(),
      beforeSummary: before,
      afterSummary: { isActive: target.isActive, disabledReason: target.disabledReason },
    });

    res.json({
      student: {
        _id: target._id,
        name: target.name,
        email: target.email,
        role: target.role,
        isActive: target.isActive,
        disabledReason: target.disabledReason,
        disabledAt: target.disabledAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

// 8. GET /api/admin/mock-monitoring — Read-only monitoring overview (zero answer keys exposed)
router.get("/mock-monitoring", async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const now = new Date();

    const [byStatus, expiredActive, avgTimeAgg, recentAttempts, total] = await Promise.all([
      TestAttempt.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      TestAttempt.countDocuments({
        status: "IN_PROGRESS",
        mode: { $in: ["FULL_MOCK", "PYQ_PAPER"] },
        isPracticeMode: { $ne: true },
        deadlineAt: { $lte: now },
      }),
      TestAttempt.aggregate([
        { $match: { status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] } } },
        { $group: { _id: null, avgSeconds: { $avg: "$summary.timeTakenSeconds" } } },
      ]),
      TestAttempt.find({})
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select("title mode status stream isPracticeMode startedAt deadlineAt submittedAt summary.marksObtained summary.maxMarks summary.accuracy summary.timeTakenSeconds proctoring.tabSwitchCount")
        .lean(),
      TestAttempt.countDocuments({}),
    ]);

    const statusCounts = Object.fromEntries(byStatus.map((r) => [r._id, r.count]));
    res.json({
      summary: {
        totalAttempts: total,
        activeAttempts: statusCounts["IN_PROGRESS"] || 0,
        completedAttempts: statusCounts["SUBMITTED"] || 0,
        autoSubmittedAttempts: statusCounts["AUTO_SUBMITTED"] || 0,
        expiredPendingSweep: expiredActive,
        avgCompletionSeconds: Math.round(avgTimeAgg[0]?.avgSeconds || 0),
      },
      attempts: recentAttempts,
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

// 9. GET /api/admin/audit-logs — Read-only immutable audit logs (no PATCH/DELETE endpoints exist)
router.get("/audit-logs", async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 25));
    const filter = {};
    if (req.query.action && ADMIN_ACTIONS.includes(String(req.query.action))) {
      filter.action = String(req.query.action);
    }
    if (req.query.targetType) filter.targetType = String(req.query.targetType);
    if (req.query.adminId && mongoose.Types.ObjectId.isValid(String(req.query.adminId))) {
      filter.adminId = req.query.adminId;
    }

    const [logs, total] = await Promise.all([
      AdminAuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AdminAuditLog.countDocuments(filter),
    ]);

    res.json({
      logs,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

// 10. GET /api/admin/backups — Read-only backup history & safe DB metrics (NO public/admin download endpoint, NO URIs or paths)
router.get("/backups", async (req, res, next) => {
  try {
    const backups = await BackupMetadata.find({})
      .sort({ createdAt: -1 })
      .limit(30)
      .select(
        "backupId status encrypted algorithm sha256Checksum byteSize totalDocuments collectionCounts indexesCaptured startedAt completedAt lastRestoreVerifiedAt restoreVerificationSummary errorMessage createdAt"
      )
      .lean();

    let dbStats = null;
    if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
      try {
        const raw = await mongoose.connection.db.stats();
        dbStats = {
          collections: raw.collections ?? 0,
          objects: raw.objects ?? 0,
          dataSizeBytes: raw.dataSize ?? 0,
          storageSizeBytes: raw.storageSize ?? 0,
          indexes: raw.indexes ?? 0,
          indexSizeBytes: raw.indexSize ?? 0,
        };
      } catch {
        dbStats = null;
      }
    }

    const latestCompleted = backups.find((b) => b.status === "COMPLETED" || b.status === "VERIFIED_RESTORE") || null;
    const latestVerified = backups.find((b) => b.status === "VERIFIED_RESTORE") || null;
    const latestFailed = backups.find((b) => b.status === "FAILED") || null;

    res.json({
      coverage: {
        collectionsBackedUp: BACKUP_COLLECTIONS,
        hasCompletedBackup: Boolean(latestCompleted),
        hasVerifiedRestore: Boolean(latestVerified),
        latestCompletedAt: latestCompleted?.completedAt || null,
        latestVerifiedRestoreAt: latestVerified?.lastRestoreVerifiedAt || null,
        latestFailureAt: latestFailed?.createdAt || null,
        encryptionRequiredInProd: true,
        downloadEndpointExposed: false,
      },
      database: dbStats,
      backups,
    });
  } catch (err) {
    next(err);
  }
});

// 11. GET /api/admin/integrity — Non-destructive database integrity report
router.get("/integrity", async (req, res, next) => {
  try {
    const report = await runDataIntegrityChecks();
    res.json(report);
  } catch (err) {
    next(err);
  }
});

// 12. PATCH /api/admin/students/:id/beta — Manage optional beta cohort access (audited)
const betaAccessSchema = z.object({
  isBetaTester: z.boolean(),
  reason: z.string().trim().min(3).max(300).optional(),
});

router.patch("/students/:id/beta", async (req, res, next) => {
  try {
    const parsed = betaAccessSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid beta access payload" });
    }
    const target = await User.findById(req.params.id).select("name email role isBetaTester betaInvitedAt");
    if (!target) return res.status(404).json({ error: "Account not found" });

    const before = { isBetaTester: Boolean(target.isBetaTester) };
    target.isBetaTester = parsed.data.isBetaTester;
    target.betaInvitedAt = parsed.data.isBetaTester ? target.betaInvitedAt || new Date() : null;
    await target.save();

    await recordAdminAuditLog({
      adminUser: req.user,
      action: "BETA_ACCESS_CHANGE",
      targetType: "USER",
      targetId: target._id.toString(),
      reason: parsed.data.reason || (parsed.data.isBetaTester ? "Invited to beta cohort" : "Removed from beta cohort"),
      beforeSummary: before,
      afterSummary: { isBetaTester: target.isBetaTester },
    });

    res.json({
      student: {
        _id: target._id,
        name: target.name,
        email: target.email,
        isBetaTester: target.isBetaTester,
        betaInvitedAt: target.betaInvitedAt,
      },
    });
  } catch (err) {
    next(err);
  }
});

// 13. GET /api/admin/feedback — Filter/search feedback + recurring category rollup
router.get("/feedback", async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const filter = {};
    if (req.query.category && FEEDBACK_CATEGORIES.includes(String(req.query.category))) {
      filter.category = String(req.query.category);
    }
    if (req.query.status && FEEDBACK_STATUSES.includes(String(req.query.status))) {
      filter.status = String(req.query.status);
    }
    if (req.query.severity && ISSUE_SEVERITIES.includes(String(req.query.severity))) {
      filter.severity = String(req.query.severity);
    }
    if (req.query.search && String(req.query.search).trim()) {
      const rx = new RegExp(String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ description: rx }, { pageRef: rx }, { category: rx }];
    }

    const [items, total, recurring] = await Promise.all([
      Feedback.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("userId", "name isBetaTester")
        .lean(),
      Feedback.countDocuments(filter),
      Feedback.aggregate([
        { $group: { _id: "$category", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 8 },
      ]),
    ]);

    res.json({
      items,
      recurringCategories: recurring.map((r) => ({ category: r._id, count: r.count })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

const adminTriageSchema = z.object({
  status: z.enum(FEEDBACK_STATUSES).optional(),
  severity: z.enum(ISSUE_SEVERITIES).optional(),
  assignedTo: z.string().trim().max(120).optional(),
  internalNotes: z.string().trim().max(1500).optional(),
  adminResponse: z.string().trim().max(1500).optional(),
});

// 14. PATCH /api/admin/feedback/:id — Triage feedback (audited)
router.patch("/feedback/:id", async (req, res, next) => {
  try {
    const parsed = adminTriageSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid triage payload" });
    }
    const doc = await Feedback.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "Feedback item not found" });

    const before = { status: doc.status, severity: doc.severity, assignedTo: doc.assignedTo };
    if (parsed.data.status !== undefined) {
      doc.status = parsed.data.status;
      doc.resolvedAt = parsed.data.status === "Resolved" ? doc.resolvedAt || new Date() : null;
    }
    if (parsed.data.severity !== undefined) doc.severity = parsed.data.severity;
    if (parsed.data.assignedTo !== undefined) doc.assignedTo = parsed.data.assignedTo;
    if (parsed.data.internalNotes !== undefined) doc.internalNotes = parsed.data.internalNotes;
    if (parsed.data.adminResponse !== undefined) doc.adminResponse = parsed.data.adminResponse;
    await doc.save();

    await recordAdminAuditLog({
      adminUser: req.user,
      action: "FEEDBACK_UPDATE",
      targetType: "FEEDBACK",
      targetId: doc._id.toString(),
      reason: `Feedback triaged: ${doc.status} (${doc.severity})`,
      beforeSummary: before,
      afterSummary: { status: doc.status, severity: doc.severity, assignedTo: doc.assignedTo },
    });

    res.json({ item: doc });
  } catch (err) {
    next(err);
  }
});

// 15. GET /api/admin/question-reports — Filter/search reports + recurring UID rollup
router.get("/question-reports", async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const filter = {};
    if (req.query.reason && QUESTION_REPORT_REASONS.includes(String(req.query.reason))) {
      filter.reason = String(req.query.reason);
    }
    if (req.query.status && FEEDBACK_STATUSES.includes(String(req.query.status))) {
      filter.status = String(req.query.status);
    }
    if (req.query.severity && ISSUE_SEVERITIES.includes(String(req.query.severity))) {
      filter.severity = String(req.query.severity);
    }
    if (req.query.search && String(req.query.search).trim()) {
      const rx = new RegExp(String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ questionUid: rx }, { description: rx }, { reason: rx }];
    }

    const [items, total, recurringQuestions] = await Promise.all([
      QuestionReport.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate("reporterId", "name isBetaTester")
        .lean(),
      QuestionReport.countDocuments(filter),
      QuestionReport.aggregate([
        { $group: { _id: "$questionUid", count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 10 },
      ]),
    ]);

    res.json({
      items,
      recurringQuestions: recurringQuestions.map((r) => ({ questionUid: r._id, count: r.count })),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

// 16. PATCH /api/admin/question-reports/:id — Triage question report (NEVER modifies Question automatically)
router.patch("/question-reports/:id", async (req, res, next) => {
  try {
    const parsed = adminTriageSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid report triage payload" });
    }
    const doc = await QuestionReport.findById(req.params.id);
    if (!doc) return res.status(404).json({ error: "Question report not found" });

    const before = { status: doc.status, severity: doc.severity, assignedTo: doc.assignedTo };
    if (parsed.data.status !== undefined) {
      doc.status = parsed.data.status;
      doc.resolvedAt = parsed.data.status === "Resolved" ? doc.resolvedAt || new Date() : null;
    }
    if (parsed.data.severity !== undefined) doc.severity = parsed.data.severity;
    if (parsed.data.assignedTo !== undefined) doc.assignedTo = parsed.data.assignedTo;
    if (parsed.data.internalNotes !== undefined) doc.internalNotes = parsed.data.internalNotes;
    if (parsed.data.adminResponse !== undefined) doc.adminResponse = parsed.data.adminResponse;
    await doc.save();

    await recordAdminAuditLog({
      adminUser: req.user,
      action: "QUESTION_REPORT_UPDATE",
      targetType: "QUESTION_REPORT",
      targetId: doc._id.toString(),
      reason: `Question report ${doc.questionUid}: ${doc.status} (${doc.severity})`,
      beforeSummary: before,
      afterSummary: { status: doc.status, severity: doc.severity, assignedTo: doc.assignedTo },
    });

    res.json({ item: doc });
  } catch (err) {
    next(err);
  }
});

// 17. GET /api/admin/beta-metrics — Strictly real aggregated metrics (zero fabricated values)
router.get("/beta-metrics", async (req, res, next) => {
  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 86400_000);
    const [
      betaCohortCount,
      totalStudents,
      attemptTotals,
      weeklyAttemptUsers,
      weeklyTutorUsers,
      weeklySyllabusUsers,
      weeklyNoteUsers,
      repeatUsersAgg,
      feedbackAgg,
      feedbackRatingAgg,
      feedbackResAgg,
      reportAgg,
      studyPlanCount,
      aiCount,
      noteCount,
      syllabusCount,
    ] = await Promise.all([
      User.countDocuments({ role: "student", isBetaTester: true }),
      User.countDocuments({ role: "student" }),
      TestAttempt.aggregate([
        {
          $group: {
            _id: null,
            totalStarted: { $sum: 1 },
            completedTotal: { $sum: { $cond: [{ $in: ["$status", ["SUBMITTED", "AUTO_SUBMITTED"]] }, 1, 0] } },
            practiceCompleted: {
              $sum: {
                $cond: [
                  { $and: [{ $ne: ["$mode", "FULL_MOCK"] }, { $in: ["$status", ["SUBMITTED", "AUTO_SUBMITTED"]] }] },
                  1,
                  0,
                ],
              },
            },
            mockCompleted: {
              $sum: {
                $cond: [
                  { $and: [{ $eq: ["$mode", "FULL_MOCK"] }, { $in: ["$status", ["SUBMITTED", "AUTO_SUBMITTED"]] }] },
                  1,
                  0,
                ],
              },
            },
            questionsAttempted: {
              $sum: {
                $cond: [
                  { $in: ["$status", ["SUBMITTED", "AUTO_SUBMITTED"]] },
                  { $add: [{ $ifNull: ["$summary.correctCount", 0] }, { $ifNull: ["$summary.incorrectCount", 0] }] },
                  0,
                ],
              },
            },
            totalTimeSec: {
              $sum: { $cond: [{ $in: ["$status", ["SUBMITTED", "AUTO_SUBMITTED"]] }, { $ifNull: ["$summary.timeTakenSeconds", 0] }, 0] },
            },
          },
        },
      ]),
      TestAttempt.distinct("userId", { updatedAt: { $gte: sevenDaysAgo } }),
      AiInteraction.distinct("userId", { createdAt: { $gte: sevenDaysAgo } }),
      SyllabusProgress.distinct("userId", { updatedAt: { $gte: sevenDaysAgo } }),
      FormulaNote.distinct("userId", { updatedAt: { $gte: sevenDaysAgo } }),
      TestAttempt.aggregate([
        { $match: { status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] }, submittedAt: { $ne: null } } },
        {
          $project: {
            userId: 1,
            day: { $dateToString: { format: "%Y-%m-%d", date: "$submittedAt" } },
          },
        },
        { $group: { _id: { userId: "$userId", day: "$day" } } },
        { $group: { _id: "$_id.userId", distinctDays: { $sum: 1 } } },
        { $match: { distinctDays: { $gte: 2 } } },
        { $count: "users" },
      ]),
      Feedback.aggregate([{ $group: { _id: { category: "$category", status: "$status" }, count: { $sum: 1 } } }]),
      Feedback.aggregate([
        { $match: { rating: { $gte: 1, $lte: 5 } } },
        { $group: { _id: null, avgRating: { $avg: "$rating" }, responses: { $sum: 1 } } },
      ]),
      Feedback.aggregate([
        { $match: { status: "Resolved", resolvedAt: { $ne: null } } },
        { $project: { diffMs: { $subtract: ["$resolvedAt", "$createdAt"] } } },
        { $group: { _id: null, avgMs: { $avg: "$diffMs" } } },
      ]),
      QuestionReport.aggregate([{ $group: { _id: "$status", count: { $sum: 1 } } }]),
      StudyPlan.countDocuments({}),
      AiInteraction.countDocuments({}),
      FormulaNote.countDocuments({}),
      SyllabusProgress.countDocuments({}),
    ]);

    const att = attemptTotals[0] || {
      totalStarted: 0,
      completedTotal: 0,
      practiceCompleted: 0,
      mockCompleted: 0,
      questionsAttempted: 0,
      totalTimeSec: 0,
    };

    const wasSet = new Set([
      ...weeklyAttemptUsers.map(String),
      ...weeklyTutorUsers.map(String),
      ...weeklySyllabusUsers.map(String),
      ...weeklyNoteUsers.map(String),
    ]);

    const feedbackTotal = feedbackAgg.reduce((a, r) => a + r.count, 0);
    const openFeedback = feedbackAgg
      .filter((r) => ["New", "Under Review", "Planned", "In Progress"].includes(r._id.status))
      .reduce((a, r) => a + r.count, 0);
    const featureRequestsCount = feedbackAgg
      .filter((r) => r._id.category === "Feature Request")
      .reduce((a, r) => a + r.count, 0);

    const reportTotal = reportAgg.reduce((a, r) => a + r.count, 0);
    const openReports = reportAgg
      .filter((r) => ["New", "Under Review", "Planned", "In Progress"].includes(r._id))
      .reduce((a, r) => a + r.count, 0);

    const avgResolutionHours =
      feedbackResAgg[0]?.avgMs != null ? Number((feedbackResAgg[0].avgMs / 3_600_000).toFixed(2)) : null;

    const featureUsage = [
      { feature: "Practice & Topic Tests", count: att.practiceCompleted },
      { feature: "Full Mock Tests", count: att.mockCompleted },
      { feature: "AI GATE Tutor", count: aiCount },
      { feature: "Study Planner", count: studyPlanCount },
      { feature: "Formula & Notes", count: noteCount },
      { feature: "Syllabus Tracker", count: syllabusCount },
    ].sort((a, b) => b.count - a.count);

    const hasRealActivity = att.completedTotal > 0 || feedbackTotal > 0 || reportTotal > 0;

    res.json({
      dataStatus: hasRealActivity ? "LIVE_DATA" : "NO_REAL_BETA_ACTIVITY_YET",
      participatingStudents: {
        totalRegisteredStudents: totalStudents,
        betaCohortInvited: betaCohortCount,
        weeklyActiveStudents: wasSet.size,
        repeatUsageStudents: repeatUsersAgg[0]?.users || 0,
      },
      activity: {
        practiceSessionsCompleted: att.practiceCompleted,
        mockTestsCompleted: att.mockCompleted,
        totalTestsStarted: att.totalStarted,
        testCompletionRate:
          att.totalStarted > 0 ? Number(((att.completedTotal / att.totalStarted) * 100).toFixed(1)) : null,
        questionsAttempted: att.questionsAttempted,
        avgTimePerQuestionSeconds:
          att.questionsAttempted > 0 ? Number((att.totalTimeSec / att.questionsAttempted).toFixed(1)) : null,
        questionReportFrequencyPer100Attempts:
          att.questionsAttempted > 0 ? Number(((reportTotal / att.questionsAttempted) * 100).toFixed(2)) : null,
      },
      feedback: {
        totalSubmissions: feedbackTotal,
        openSubmissions: openFeedback,
        featureRequestsCount,
        avgSatisfactionRating:
          feedbackRatingAgg[0]?.avgRating != null ? Number(feedbackRatingAgg[0].avgRating.toFixed(2)) : null,
        ratingResponses: feedbackRatingAgg[0]?.responses || 0,
        avgFeedbackResolutionHours: avgResolutionHours,
        totalQuestionReports: reportTotal,
        openQuestionReports: openReports,
      },
      mostUsedFeatures: featureUsage.slice(0, 3),
      leastUsedFeatures: [...featureUsage].reverse().slice(0, 3),
      definitions: {
        weeklyActiveStudents:
          "Distinct users who updated/submitted a test, asked the AI Tutor, updated syllabus progress, or saved a note in the last 7 days. Simple page visits are NOT counted.",
        repeatUsageStudents:
          "Distinct users who completed tests on at least 2 different calendar days.",
        testCompletionRate:
          "(Submitted + Auto-submitted attempts) / (Total started attempts) * 100.",
        questionReportFrequencyPer100Attempts:
          "(Total question reports) / (Total attempted questions in completed tests) * 100.",
        avgFeedbackResolutionHours:
          "Mean elapsed hours between Feedback.createdAt and Feedback.resolvedAt for Resolved items.",
      },
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

export default router;
