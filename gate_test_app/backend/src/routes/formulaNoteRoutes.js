import express from "express";
import { z } from "zod";
import { requireAuth } from "../middleware/auth.js";
import { FormulaNote, NOTE_KINDS } from "../models/FormulaNote.js";
import { GATE_CS_STUDY_NOTES } from "../data/gateStudyNotes.js";
import { isOfficialCs2027Subject } from "../services/cs2027SyllabusAllowlist.js";

const router = express.Router();

const noteSchema = z.object({
  subject: z.string().min(2).max(100),
  topic: z.string().max(150).optional().default(""),
  subtopic: z.string().max(180).optional().default(""),
  title: z.string().min(2).max(140),
  kind: z.enum(NOTE_KINDS).optional().default("FORMULA"),
  formulaLatex: z.string().max(1500).optional().default(""),
  content: z.string().min(3).max(4000),
  tags: z.array(z.string().max(40)).max(12).optional().default([]),
  pinnedForMock: z.boolean().optional().default(false),
});

const patchNoteSchema = noteSchema.partial();

// Read-only verified GATE 2027 CS reference formulas (zero answer keys exposed — safe pre-mock review)
router.get("/reference", requireAuth, (req, res) => {
  const subjectFilter = String(req.query.subject || "").trim().toLowerCase();
  const q = String(req.query.search || "").trim().toLowerCase();
  const notes = GATE_CS_STUDY_NOTES.filter((n) => {
    if (subjectFilter && n.subject.toLowerCase() !== subjectFilter) return false;
    if (q) {
      const hay = `${n.subject} ${n.topic} ${n.subtopic} ${n.concept || ""} ${n.text || ""} ${n.trap || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }).map((n) => ({
    uid: n.uid,
    subject: n.subject,
    topic: n.topic,
    subtopic: n.subtopic,
    concept: n.concept || n.text || "",
    steps: n.steps || "",
    variants: n.variants || "",
    trap: n.trap || "",
  }));
  res.json({ referenceNotes: notes, count: notes.length });
});

// List current student's private formulas & notes (strictly userId-scoped, paginated)
router.get("/", requireAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 30));
    const filter = { userId: req.user._id, stream: "CS" };

    if (req.query.subject) filter.subject = String(req.query.subject).trim();
    if (req.query.topic) filter.topic = String(req.query.topic).trim();
    if (req.query.kind && NOTE_KINDS.includes(String(req.query.kind))) filter.kind = String(req.query.kind);
    if (req.query.pinned === "true") filter.pinnedForMock = true;
    if (req.query.search) {
      const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      filter.$or = [{ title: rx }, { content: rx }, { formulaLatex: rx }, { topic: rx }, { subtopic: rx }, { tags: rx }];
    }

    const [notes, total, pinnedCount] = await Promise.all([
      FormulaNote.find(filter)
        .sort({ pinnedForMock: -1, updatedAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      FormulaNote.countDocuments(filter),
      FormulaNote.countDocuments({ userId: req.user._id, stream: "CS", pinnedForMock: true }),
    ]);

    res.json({
      notes,
      total,
      pinnedCount,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

// Create a private formula or concept note (CS-only subjects)
router.post("/", requireAuth, async (req, res, next) => {
  try {
    const parsed = noteSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid note payload" });
    }
    const d = parsed.data;
    if (!isOfficialCs2027Subject(d.subject)) {
      return res.status(400).json({ error: "Please choose an official GATE 2027 CS subject." });
    }
    const cleanTags = [...new Set(d.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 12);
    const created = await FormulaNote.create({
      userId: req.user._id,
      stream: "CS",
      subject: d.subject.trim(),
      topic: d.topic.trim(),
      subtopic: d.subtopic.trim(),
      title: d.title.trim(),
      kind: d.kind,
      formulaLatex: d.formulaLatex.trim(),
      content: d.content.trim(),
      tags: cleanTags,
      pinnedForMock: d.pinnedForMock,
    });
    res.status(201).json({ note: created });
  } catch (err) {
    next(err);
  }
});

// Update student-owned note (strict ownership check)
router.patch("/:id", requireAuth, async (req, res, next) => {
  try {
    const parsed = patchNoteSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid update payload" });
    }
    const d = parsed.data;
    if (d.subject !== undefined && !isOfficialCs2027Subject(d.subject)) {
      return res.status(400).json({ error: "Please choose an official GATE 2027 CS subject." });
    }
    const patch = { ...d };
    if (Array.isArray(d.tags)) {
      patch.tags = [...new Set(d.tags.map((t) => t.trim()).filter(Boolean))].slice(0, 12);
    }
    const updated = await FormulaNote.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: patch },
      { returnDocument: "after" }
    );
    if (!updated) {
      return res.status(404).json({ error: "Note not found" });
    }
    res.json({ note: updated });
  } catch (err) {
    next(err);
  }
});

// Delete student-owned note (strict ownership check)
router.delete("/:id", requireAuth, async (req, res, next) => {
  try {
    const deleted = await FormulaNote.findOneAndDelete({ _id: req.params.id, userId: req.user._id });
    if (!deleted) {
      return res.status(404).json({ error: "Note not found" });
    }
    res.json({ deleted: true, id: req.params.id });
  } catch (err) {
    next(err);
  }
});

export default router;
