import express from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { SYLLABUS_STATUSES } from "../models/SyllabusProgress.js";
import { getActiveSyllabusConfig } from "../services/syllabusService.js";
import {
  computeStudentSyllabusProgress,
  getOrCreateSyllabusProgress,
  makeSubtopicKey,
  normalizeCompletionRule,
} from "../services/syllabusProgressService.js";

const router = express.Router();

function findActiveSubtopicSet(config) {
  const active = new Set();
  for (const s of config.subjects || []) {
    if (!s.enabled) continue;
    for (const t of s.topics || []) {
      if (!t.enabled) continue;
      for (const sb of t.subtopics || []) {
        if (sb.enabled) active.add(makeSubtopicKey(s.name, t.name, sb.name));
      }
    }
  }
  return active;
}

// GET full CS or DA official syllabus with per-subtopic progress, stats, and rule summary
router.get("/", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const data = await computeStudentSyllabusProgress(req.user._id, stream);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

const subtopicPatchSchema = z.object({
  stream: z.enum(["CS"]).default("CS"),
  subject: z.string().min(1),
  topic: z.string().min(1),
  subtopic: z.string().min(1),
  lectureWatched: z.boolean().optional(),
  conceptCompleted: z.boolean().optional(),
  pyqPracticed: z.boolean().optional(),
  topicTestCompleted: z.boolean().optional(),
  status: z.enum(SYLLABUS_STATUSES).optional(),
  targetDate: z.string().nullable().optional(),
  revisionDueAt: z.string().nullable().optional(),
  markRevisedNow: z.boolean().optional(),
  notes: z.string().max(400).optional(),
});

router.patch("/subtopic", requireAuth, async (req, res, next) => {
  try {
    const parsed = subtopicPatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid subtopic update payload" });
    }
    const d = parsed.data;
    const config = await getActiveSyllabusConfig(d.stream);
    const activeKeys = findActiveSubtopicSet(config);
    const key = makeSubtopicKey(d.subject, d.topic, d.subtopic);
    if (!activeKeys.has(key)) {
      return res.status(400).json({ error: "Out-of-syllabus or invalid subtopic cannot be counted in official syllabus progress." });
    }

    const doc = await getOrCreateSyllabusProgress(req.user._id, d.stream);
    const rule = normalizeCompletionRule(doc.completionRule);
    let idx = (doc.entries || []).findIndex((e) => e.key === key);
    if (idx === -1) {
      doc.entries.push({
        key,
        subject: d.subject,
        topic: d.topic,
        subtopic: d.subtopic,
      });
      idx = doc.entries.length - 1;
    }

    const entry = doc.entries[idx];
    if (d.lectureWatched !== undefined) entry.lectureWatched = d.lectureWatched;
    if (d.conceptCompleted !== undefined) entry.conceptCompleted = d.conceptCompleted;
    if (d.pyqPracticed !== undefined) entry.pyqPracticed = d.pyqPracticed;
    if (d.topicTestCompleted !== undefined) entry.topicTestCompleted = d.topicTestCompleted;
    if (d.notes !== undefined) entry.notes = d.notes.trim();

    if (d.targetDate !== undefined) {
      if (!d.targetDate) {
        entry.targetDate = null;
      } else {
        const dt = new Date(d.targetDate);
        if (Number.isNaN(dt.getTime())) return res.status(400).json({ error: "Invalid targetDate" });
        entry.targetDate = dt;
      }
    }

    if (d.revisionDueAt !== undefined) {
      if (!d.revisionDueAt) {
        entry.revisionDueAt = null;
      } else {
        const rdt = new Date(d.revisionDueAt);
        if (Number.isNaN(rdt.getTime())) return res.status(400).json({ error: "Invalid revisionDueAt" });
        entry.revisionDueAt = rdt;
      }
    }

    if (d.markRevisedNow) {
      entry.revisionRequired = false;
      entry.revisionDueAt = null;
      entry.lastRevisedAt = new Date();
    }

    if (d.status !== undefined) {
      if (d.status === "Revision Required") {
        entry.revisionRequired = true;
      } else if (d.status === "Not Started") {
        entry.lectureWatched = false;
        entry.conceptCompleted = false;
        entry.pyqPracticed = false;
        entry.topicTestCompleted = false;
        entry.revisionRequired = false;
        entry.revisionDueAt = null;
      } else if (d.status === "Learning") {
        entry.revisionRequired = false;
        entry.revisionDueAt = null;
        entry.lectureWatched = true;
        // Ensure status stays in Learning by not forcing completion
        if (
          (!rule.requireConcept || entry.conceptCompleted) &&
          (!rule.requirePyq || entry.pyqPracticed) &&
          (!rule.requireTopicTest || entry.topicTestCompleted)
        ) {
          if (rule.requireTopicTest) entry.topicTestCompleted = false;
          else if (rule.requirePyq) entry.pyqPracticed = false;
          else entry.conceptCompleted = false;
        }
      } else if (d.status === "Completed") {
        entry.revisionRequired = false;
        entry.revisionDueAt = null;
        if (rule.requireConcept) entry.conceptCompleted = true;
        if (rule.requirePyq) entry.pyqPracticed = true;
        if (rule.requireTopicTest) entry.topicTestCompleted = true;
      }
    }

    entry.updatedAt = new Date();
    await doc.save();

    const refreshed = await computeStudentSyllabusProgress(req.user._id, d.stream);
    res.json(refreshed);
  } catch (err) {
    next(err);
  }
});

const bulkPatchSchema = z.object({
  stream: z.enum(["CS"]).default("CS"),
  keys: z.array(z.string().min(3)).min(1).max(120),
  lectureWatched: z.boolean().optional(),
  conceptCompleted: z.boolean().optional(),
  pyqPracticed: z.boolean().optional(),
  topicTestCompleted: z.boolean().optional(),
  status: z.enum(SYLLABUS_STATUSES).optional(),
  targetDate: z.string().nullable().optional(),
});

router.patch("/bulk", requireAuth, async (req, res, next) => {
  try {
    const parsed = bulkPatchSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid bulk update payload" });
    }
    const d = parsed.data;
    const config = await getActiveSyllabusConfig(d.stream);
    const activeKeys = findActiveSubtopicSet(config);

    const doc = await getOrCreateSyllabusProgress(req.user._id, d.stream);
    const rule = normalizeCompletionRule(doc.completionRule);

    for (const key of d.keys) {
      if (!activeKeys.has(key)) continue;
      const [subject, topic, subtopic] = key.split("::");
      let idx = (doc.entries || []).findIndex((e) => e.key === key);
      if (idx === -1) {
        doc.entries.push({ key, subject, topic, subtopic });
        idx = doc.entries.length - 1;
      }
      const entry = doc.entries[idx];
      if (d.lectureWatched !== undefined) entry.lectureWatched = d.lectureWatched;
      if (d.conceptCompleted !== undefined) entry.conceptCompleted = d.conceptCompleted;
      if (d.pyqPracticed !== undefined) entry.pyqPracticed = d.pyqPracticed;
      if (d.topicTestCompleted !== undefined) entry.topicTestCompleted = d.topicTestCompleted;
      if (d.targetDate !== undefined) {
        entry.targetDate = d.targetDate ? new Date(d.targetDate) : null;
      }
      if (d.status === "Completed") {
        entry.revisionRequired = false;
        entry.revisionDueAt = null;
        if (rule.requireConcept) entry.conceptCompleted = true;
        if (rule.requirePyq) entry.pyqPracticed = true;
        if (rule.requireTopicTest) entry.topicTestCompleted = true;
      } else if (d.status === "Revision Required") {
        entry.revisionRequired = true;
      } else if (d.status === "Not Started") {
        entry.lectureWatched = false;
        entry.conceptCompleted = false;
        entry.pyqPracticed = false;
        entry.topicTestCompleted = false;
        entry.revisionRequired = false;
        entry.revisionDueAt = null;
      }
      entry.updatedAt = new Date();
    }

    await doc.save();
    const refreshed = await computeStudentSyllabusProgress(req.user._id, d.stream);
    res.json(refreshed);
  } catch (err) {
    next(err);
  }
});

const settingsSchema = z.object({
  stream: z.enum(["CS"]).default("CS"),
  overallTargetDate: z.string().nullable().optional(),
  subjectTarget: z
    .object({
      subject: z.string().min(1),
      targetDate: z.string().nullable(),
    })
    .optional(),
  completionRule: z
    .object({
      requireConcept: z.boolean().optional(),
      requirePyq: z.boolean().optional(),
      requireTopicTest: z.boolean().optional(),
      minPyqsRequired: z.number().int().min(1).max(50).optional(),
      minTestAccuracy: z.number().min(0).max(100).optional(),
    })
    .optional(),
});

router.put("/settings", requireAuth, async (req, res, next) => {
  try {
    const parsed = settingsSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid settings payload" });
    }
    const d = parsed.data;
    const doc = await getOrCreateSyllabusProgress(req.user._id, d.stream);

    if (d.overallTargetDate !== undefined) {
      if (!d.overallTargetDate) {
        doc.overallTargetDate = null;
      } else {
        const dt = new Date(d.overallTargetDate);
        if (Number.isNaN(dt.getTime())) return res.status(400).json({ error: "Invalid overallTargetDate" });
        doc.overallTargetDate = dt;
      }
    }

    if (d.subjectTarget) {
      const { subject, targetDate } = d.subjectTarget;
      if (!targetDate) {
        doc.subjectTargets.delete(subject);
      } else {
        const dt = new Date(targetDate);
        if (Number.isNaN(dt.getTime())) return res.status(400).json({ error: "Invalid subject targetDate" });
        doc.subjectTargets.set(subject, dt);
      }
    }

    if (d.completionRule) {
      const mergedRule = normalizeCompletionRule({
        ...(doc.completionRule?.toObject ? doc.completionRule.toObject() : doc.completionRule),
        ...d.completionRule,
      });
      doc.completionRule = mergedRule;
    }

    await doc.save();
    const refreshed = await computeStudentSyllabusProgress(req.user._id, d.stream);
    res.json(refreshed);
  } catch (err) {
    next(err);
  }
});

export default router;
