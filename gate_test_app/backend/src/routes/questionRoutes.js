import express from "express";
import { z } from "zod";
import { Question, REVIEW_STATUSES } from "../models/Question.js";
import { recordAdminAuditLog } from "../models/AdminAuditLog.js";
import { SyllabusConfig } from "../models/SyllabusConfig.js";
import { User } from "../models/User.js";
import { requireAuth, requireAdmin } from "../middleware/auth.js";
import { computeNegativeMarks } from "../services/testGeneratorService.js";
import {
  buildBlueprintFromConfig,
  getActiveSyllabusConfig,
  getInSyllabusMongoConditions,
  resetSyllabusConfig,
} from "../services/syllabusService.js";
import { parseNatRanges } from "../services/gradingService.js";
import { getActiveHiddenQuestionSets, redactQuestionDoc } from "../services/activeAttemptGuard.js";
import { isOfficialCs2027Entry } from "../services/cs2027SyllabusAllowlist.js";

const router = express.Router();

// Hierarchical Syllabus & PYQ Paper Metadata (driven dynamically by SyllabusConfig)
router.get("/meta/syllabus", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const config = await getActiveSyllabusConfig(stream);
    const inSyllabusClauses =
      req.query.includeOutOfSyllabus === "true" ? [] : getInSyllabusMongoConditions(config);
    const matchStage = {
      isValidated: true,
      streams: stream,
      ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
    };

    const treeAgg = await Question.aggregate([
      { $match: matchStage },
      {
        $group: {
          _id: { subject: "$subject", topic: "$topic", subtopic: "$subtopic" },
          count: { $sum: 1 },
          mcq: { $sum: { $cond: [{ $eq: ["$qtype", "MCQ"] }, 1, 0] } },
          msq: { $sum: { $cond: [{ $eq: ["$qtype", "MSQ"] }, 1, 0] } },
          nat: { $sum: { $cond: [{ $eq: ["$qtype", "NAT"] }, 1, 0] } },
          easy: { $sum: { $cond: [{ $eq: ["$difficulty", "Easy"] }, 1, 0] } },
          medium: { $sum: { $cond: [{ $eq: ["$difficulty", "Medium"] }, 1, 0] } },
          hard: { $sum: { $cond: [{ $eq: ["$difficulty", "Hard"] }, 1, 0] } },
        },
      },
      { $sort: { "_id.subject": 1, "_id.topic": 1, "_id.subtopic": 1 } },
    ]);

    const subjMap = new Map();
    for (const row of treeAgg) {
      const { subject, topic, subtopic } = row._id;
      if (!subjMap.has(subject)) {
        subjMap.set(subject, { subject, count: 0, topics: new Map() });
      }
      const sObj = subjMap.get(subject);
      sObj.count += row.count;
      if (!sObj.topics.has(topic)) {
        sObj.topics.set(topic, { topic, count: 0, subtopics: [] });
      }
      const tObj = sObj.topics.get(topic);
      tObj.count += row.count;
      tObj.subtopics.push({
        subtopic,
        count: row.count,
        mcq: row.mcq,
        msq: row.msq,
        nat: row.nat,
        easy: row.easy,
        medium: row.medium,
        hard: row.hard,
      });
    }

    const orderMap = new Map((config.subjects || []).map((s, idx) => [s.name, s.order ?? idx]));

    const syllabus = [...subjMap.values()]
      .sort((a, b) => {
        const ia = orderMap.has(a.subject) ? orderMap.get(a.subject) : 99;
        const ib = orderMap.has(b.subject) ? orderMap.get(b.subject) : 99;
        return ia - ib || a.subject.localeCompare(b.subject);
      })
      .map((s) => ({
        subject: s.subject,
        count: s.count,
        topics: [...s.topics.values()],
      }));

    const papers = await Question.aggregate([
      {
        $match: {
          sourceType: "PYQ",
          isValidated: true,
          streams: stream,
          paperId: { $ne: "" },
        },
      },
      {
        $group: {
          _id: { paperId: "$paperId", year: "$year", session: "$session" },
          count: { $sum: 1 },
          totalMarks: { $sum: "$marks" },
          mcq: { $sum: { $cond: [{ $eq: ["$qtype", "MCQ"] }, 1, 0] } },
          msq: { $sum: { $cond: [{ $eq: ["$qtype", "MSQ"] }, 1, 0] } },
          nat: { $sum: { $cond: [{ $eq: ["$qtype", "NAT"] }, 1, 0] } },
        },
      },
      { $sort: { "_id.year": -1, "_id.paperId": 1 } },
    ]);

    res.json({
      examYear: config.examYear,
      syllabusTitle: config.title,
      syllabus,
      blueprint: buildBlueprintFromConfig(config),
      papers: papers.map((p) => ({
        paperId: p._id.paperId,
        year: p._id.year,
        session: p._id.session || "Single Session",
        count: p.count,
        totalMarks: p.totalMarks,
        mcq: p.mcq,
        msq: p.msq,
        nat: p.nat,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// Get full editable yearly syllabus configuration (including excluded / legacy subjects & counts)
router.get("/meta/syllabus-config", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const config = await getActiveSyllabusConfig(stream);
    const countsAgg = await Question.aggregate([
      { $match: { isValidated: true, streams: stream } },
      { $group: { _id: { subject: "$subject", topic: "$topic", subtopic: "$subtopic" }, count: { $sum: 1 } } },
    ]);
    const subtopicCounts = {};
    for (const row of countsAgg) {
      subtopicCounts[`${row._id.subject}::${row._id.topic}::${row._id.subtopic}`] = row.count;
    }
    res.json({ config, subtopicCounts });
  } catch (err) {
    next(err);
  }
});

const syllabusConfigSchema = z.object({
  examYear: z.number().int().min(2000).max(2100),
  title: z.string().min(3).max(80).optional(),
  subjects: z.array(
    z.object({
      name: z.string().min(1),
      enabled: z.boolean(),
      order: z.number().int().optional(),
      m1: z.number().int().min(0).max(30).default(0),
      m2: z.number().int().min(0).max(30).default(0),
      topics: z
        .array(
          z.object({
            name: z.string().min(1),
            enabled: z.boolean(),
            subtopics: z
              .array(
                z.object({
                  name: z.string().min(1),
                  enabled: z.boolean(),
                })
              )
              .default([]),
          })
        )
        .default([]),
    })
  ),
});

router.put("/meta/syllabus-config", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    if (req.body?.stream && req.body.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const parsed = syllabusConfigSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid syllabus configuration" });
    }
    const { examYear, subjects } = parsed.data;
    const title = parsed.data.title?.trim() || `GATE CSE ${examYear}`;
    const normalizedSubjects = subjects.map((s, idx) => ({
      ...s,
      order: s.order ?? idx,
    }));
    const updated = await SyllabusConfig.findOneAndUpdate(
      { stream },
      { stream, examYear, title, subjects: normalizedSubjects, updatedBy: req.user.name || "User" },
      { upsert: true, new: true }
    ).lean();
    res.json({ config: updated });
  } catch (err) {
    next(err);
  }
});

router.post("/meta/syllabus-config/reset", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    if (req.body?.stream && req.body.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const config = await resetSyllabusConfig(stream, req.user.name || "User");
    res.json({ config });
  } catch (err) {
    next(err);
  }
});

// 5-Year / 10-Year Historical PYQ Subject Marks & Subtopic Probability Analysis
router.get("/meta/weightage-analysis", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const windowYears = Math.min(20, Math.max(1, Number(req.query.years) || 5));
    const config = await getActiveSyllabusConfig(stream);
    const inSyllabusClauses = getInSyllabusMongoConditions(config);
    const disabledSubjects = new Set((config.subjects || []).filter((s) => !s.enabled).map((s) => s.name));
    const disabledSubtopics = new Set();
    for (const s of config.subjects || []) {
      for (const t of s.topics || []) {
        for (const sb of t.subtopics || []) {
          if (!s.enabled || !t.enabled || !sb.enabled) disabledSubtopics.add(sb.name);
        }
      }
    }

    const rawPyqs = await Question.find({
      sourceType: "PYQ",
      isValidated: true,
      streams: stream,
      paperId: { $ne: "" },
      year: { $ne: null },
    })
      .select("paperId year subject topic subtopic marks qtype")
      .lean();

    const byPaperAll = new Map();
    for (const q of rawPyqs) {
      const pk = `${q.year}::${q.paperId}`;
      if (!byPaperAll.has(pk)) byPaperAll.set(pk, { year: q.year, paperId: q.paperId, items: [] });
      byPaperAll.get(pk).items.push(q);
    }

    // Prefer full-length 100-mark GATE papers (>= 60 Qs); fallback to all papers if tiny test DB
    const allPapers = [...byPaperAll.values()];
    const fullPapers = allPapers.filter((p) => p.items.length >= 60);
    const candidatePapers = fullPapers.length ? fullPapers : allPapers;

    if (!candidatePapers.length) {
      return res.json({
        years: windowYears,
        fromYear: null,
        toYear: null,
        paperCount: 0,
        papers: [],
        subjects: [],
        highProbabilitySubtopics: [],
      });
    }

    const toYear = Math.max(...candidatePapers.map((p) => p.year));
    const fromYear = toYear - windowYears + 1;
    const winPapers = candidatePapers
      .filter((p) => p.year >= fromYear && p.year <= toYear)
      .sort((a, b) => a.year - b.year || a.paperId.localeCompare(b.paperId));
    const paperCount = winPapers.length || 1;

    // Also compute 10-year comparison baseline when viewing 5-year window
    const fromYear10 = toYear - 10 + 1;
    const win10Papers = candidatePapers.filter((p) => p.year >= fromYear10 && p.year <= toYear);
    const tenYearSubjAvg = new Map();
    if (win10Papers.length) {
      const sSum10 = new Map();
      for (const p of win10Papers) {
        for (const q of p.items) {
          if (disabledSubjects.has(q.subject) || disabledSubtopics.has(q.subtopic)) continue;
          sSum10.set(q.subject, (sSum10.get(q.subject) || 0) + (q.marks || 0));
        }
      }
      for (const [subj, m] of sSum10.entries()) {
        tenYearSubjAvg.set(subj, Number((m / win10Papers.length).toFixed(2)));
      }
    }

    const activeSubjectNames = new Set(
      (config.subjects || []).filter((s) => s.enabled).map((s) => s.name)
    );
    const subjPaperMarks = new Map();
    const subjTotalQs = new Map();
    const subtopicAgg = new Map();

    for (const sName of activeSubjectNames) {
      subjPaperMarks.set(sName, []);
      subjTotalQs.set(sName, 0);
    }

    for (let pIdx = 0; pIdx < winPapers.length; pIdx++) {
      const p = winPapers[pIdx];
      const paperSubjMarks = new Map();
      for (const q of p.items) {
        if (disabledSubjects.has(q.subject) || disabledSubtopics.has(q.subtopic)) continue;
        if (!subjPaperMarks.has(q.subject)) {
          subjPaperMarks.set(q.subject, new Array(pIdx).fill(0));
          subjTotalQs.set(q.subject, 0);
        }
        const m = q.marks || 0;
        paperSubjMarks.set(q.subject, (paperSubjMarks.get(q.subject) || 0) + m);
        subjTotalQs.set(q.subject, (subjTotalQs.get(q.subject) || 0) + 1);

        const stKey = `${q.subject}::${q.topic}::${q.subtopic}`;
        if (!subtopicAgg.has(stKey)) {
          subtopicAgg.set(stKey, {
            subject: q.subject,
            topic: q.topic,
            subtopic: q.subtopic,
            papers: new Set(),
            totalQs: 0,
            totalMarks: 0,
          });
        }
        const entry = subtopicAgg.get(stKey);
        entry.papers.add(p.paperId);
        entry.totalQs += 1;
        entry.totalMarks += m;
      }

      for (const sName of subjPaperMarks.keys()) {
        subjPaperMarks.get(sName).push(paperSubjMarks.get(sName) || 0);
      }
    }

    const subtopicsBySubj = new Map();
    const allSubtopicStats = [];
    for (const d of subtopicAgg.values()) {
      const paperHits = d.papers.size;
      const appearancePct = Number(((paperHits / paperCount) * 100).toFixed(1));
      const avgMarks = Number((d.totalMarks / paperCount).toFixed(2));
      const row = {
        subject: d.subject,
        topic: d.topic,
        subtopic: d.subtopic,
        paperHits,
        paperCount,
        appearancePct,
        avgMarks,
        totalQs: d.totalQs,
        totalMarks: d.totalMarks,
      };
      allSubtopicStats.push(row);
      if (!subtopicsBySubj.has(d.subject)) subtopicsBySubj.set(d.subject, []);
      subtopicsBySubj.get(d.subject).push(row);
    }

    for (const list of subtopicsBySubj.values()) {
      list.sort((a, b) => b.appearancePct - a.appearancePct || b.avgMarks - a.avgMarks);
    }

    const subjects = [];
    for (const [sName, marksArr] of subjPaperMarks.entries()) {
      if (!marksArr.length) continue;
      const sumM = marksArr.reduce((a, b) => a + b, 0);
      const avgMarks = Number((sumM / paperCount).toFixed(2));
      if (avgMarks === 0 && (subtopicsBySubj.get(sName) || []).length === 0) continue;
      const minMarks = Math.min(...marksArr);
      const maxMarks = Math.max(...marksArr);
      const avgQs = Number(((subjTotalQs.get(sName) || 0) / paperCount).toFixed(1));
      const avg10 = tenYearSubjAvg.get(sName) ?? avgMarks;
      const diff = Number((avgMarks - avg10).toFixed(2));
      const trend = sName === "General Aptitude" ? "Fixed" : diff >= 0.35 ? "Rising" : diff <= -0.35 ? "Lower" : "Steady";
      const estLow = sName === "General Aptitude" ? 15 : Math.max(minMarks, Math.floor(avgMarks));
      const estHigh = sName === "General Aptitude" ? 15 : Math.min(maxMarks, Math.max(estLow + 1, Math.ceil(avgMarks) + 1));

      subjects.push({
        subject: sName,
        avgMarks,
        tenYearAvgMarks: avg10,
        minMarks,
        maxMarks,
        avgQs,
        estLow,
        estHigh,
        estMarksRange: estLow === estHigh ? `${estLow}M` : `${estLow}–${estHigh}M`,
        trend,
        subtopics: subtopicsBySubj.get(sName) || [],
      });
    }

    subjects.sort((a, b) => b.avgMarks - a.avgMarks);

    const highProbabilitySubtopics = allSubtopicStats
      .filter((s) => s.appearancePct >= 60)
      .sort((a, b) => b.appearancePct - a.appearancePct || b.avgMarks - a.avgMarks);

    res.json({
      years: windowYears,
      fromYear,
      toYear,
      paperCount,
      papers: winPapers.map((p) => p.paperId),
      subjects,
      highProbabilitySubtopics,
      inSyllabusApplied: inSyllabusClauses.length > 0,
    });
  } catch (err) {
    next(err);
  }
});

// Admin academic audit summary by reviewStatus, difficultySource, and CS eligibility
router.get("/meta/audit-summary", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const [byReview, byDifficultySource, bySourceType, eligibleCount, ineligibleCount] = await Promise.all([
      Question.aggregate([{ $group: { _id: { $ifNull: ["$reviewStatus", "Verified"] }, count: { $sum: 1 } } }]),
      Question.aggregate([{ $group: { _id: { $ifNull: ["$difficultySource", "Estimated"] }, count: { $sum: 1 } } }]),
      Question.aggregate([{ $group: { _id: "$sourceType", count: { $sum: 1 } } }]),
      Question.countDocuments({ csSyllabusEligible: true, isValidated: true }),
      Question.countDocuments({ csSyllabusEligible: false }),
    ]);
    res.json({
      byReviewStatus: Object.fromEntries(byReview.map((r) => [r._id, r.count])),
      byDifficultySource: Object.fromEntries(byDifficultySource.map((r) => [r._id, r.count])),
      bySourceType: Object.fromEntries(bySourceType.map((r) => [r._id, r.count])),
      eligibleActiveCount: eligibleCount,
      ineligiblePreservedCount: ineligibleCount,
      note: "Structural/automated checks do not replace academic subject-matter verification.",
    });
  } catch (err) {
    next(err);
  }
});

// Count matching questions for Custom Test preview
router.get("/meta/count", requireAuth, async (req, res, next) => {
  try {
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const config = await getActiveSyllabusConfig(stream);
    const inSyllabusClauses =
      req.query.includeOutOfSyllabus === "true" ? [] : getInSyllabusMongoConditions(config);
    const query = {
      isValidated: true,
      streams: "CS",
      ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
    };
    if (req.query.subjects) query.subject = { $in: String(req.query.subjects).split("|").filter(Boolean) };
    if (req.query.topics) query.topic = { $in: String(req.query.topics).split("|").filter(Boolean) };
    if (req.query.subtopics) query.subtopic = { $in: String(req.query.subtopics).split("|").filter(Boolean) };
    if (req.query.difficulties) query.difficulty = { $in: String(req.query.difficulties).split("|").filter(Boolean) };
    if (req.query.qtypes) query.qtype = { $in: String(req.query.qtypes).split("|").filter(Boolean) };
    if (req.query.sourceTypes) query.sourceType = { $in: String(req.query.sourceTypes).split("|").filter(Boolean) };

    const count = await Question.countDocuments(query);
    res.json({ available: count });
  } catch (err) {
    next(err);
  }
});

// Bookmarked questions list (paginated, must appear before /:id routes)
router.get("/bookmarks/list", requireAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 50));
    const isAdmin = req.user?.role === "admin";
    const [userDoc, { idSet }] = await Promise.all([
      User.findById(req.user._id).select("bookmarks").lean(),
      getActiveHiddenQuestionSets(req.user._id),
    ]);
    const bookmarkIds = userDoc?.bookmarks || [];
    const totalIds = bookmarkIds.length;
    if (totalIds === 0) {
      return res.json({ bookmarks: [], total: 0, page, limit, totalPages: 1 });
    }
    const qFilter = {
      _id: { $in: bookmarkIds },
      ...(isAdmin ? {} : { isValidated: true }),
    };
    const [docs, total] = await Promise.all([
      Question.find(qFilter)
        .sort({ year: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Question.countDocuments(qFilter),
    ]);
    const bookmarks = docs.map((q) => redactQuestionDoc(q, idSet));
    res.json({
      bookmarks,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

// Browse Question Bank (paginated, filterable, respects active syllabus & stream by default)
router.get("/", requireAuth, async (req, res, next) => {
  try {
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    if (req.query.stream && req.query.stream !== "CS") {
      return res.status(400).json({ error: "Only GATE CSE ('CS') stream is supported" });
    }
    const stream = "CS";
    const config = await getActiveSyllabusConfig(stream);
    const includeOos = req.query.includeOutOfSyllabus === "true";
    const inSyllabusClauses = includeOos ? [] : getInSyllabusMongoConditions(config);
    const query = {
      ...(includeOos ? {} : { streams: stream }),
      ...(inSyllabusClauses.length ? { $and: [...inSyllabusClauses] } : {}),
    };
    if (req.query.subject) query.subject = req.query.subject;
    if (req.query.topic) query.topic = req.query.topic;
    if (req.query.subtopic) query.subtopic = req.query.subtopic;
    if (req.query.difficulty) query.difficulty = req.query.difficulty;
    if (req.query.qtype) query.qtype = req.query.qtype;
    if (req.query.sourceType) query.sourceType = req.query.sourceType;
    if (req.query.year) query.year = Number(req.query.year);
    const isAdmin = req.user?.role === "admin";
    if (!isAdmin && (req.query.validated === "false" || req.query.validated === "all")) {
      return res.status(403).json({ error: "Unvalidated questions are restricted to administrators." });
    }
    if (isAdmin) {
      if (req.query.validated === "false") query.isValidated = false;
      else if (req.query.validated === "true") query.isValidated = true;
      else if (req.query.validated !== "all") query.isValidated = true;
    } else {
      query.isValidated = true;
    }

    if (req.query.search) {
      const rx = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$or = [{ stemHtml: rx }, { topic: rx }, { subtopic: rx }, { uid: rx }];
    }

    const [items, total, { idSet }] = await Promise.all([
      Question.find(query)
        .sort({ isValidated: 1, year: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Question.countDocuments(query),
      getActiveHiddenQuestionSets(req.user._id),
    ]);

    res.json({
      items: items.map((q) => redactQuestionDoc(q, idSet)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    });
  } catch (err) {
    next(err);
  }
});

const createQuestionSchema = z.object({
  streams: z.array(z.enum(["CS"])).min(1).default(["CS"]),
  sourceType: z.enum(["MANUAL_VERIFIED", "AI_GENERATED"]).default("MANUAL_VERIFIED"),
  subject: z.string().min(2),
  topic: z.string().min(2),
  subtopic: z.string().min(2),
  difficulty: z.enum(["Easy", "Medium", "Hard"]).default("Medium"),
  qtype: z.enum(["MCQ", "MSQ", "NAT"]),
  marks: z.union([z.literal(1), z.literal(2)]).default(1),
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
  answerKey: z.string().min(1),
  natTolerance: z.number().min(0).max(10).optional().default(0.01),
  explanationHtml: z.string().min(5),
});

// Add question (Manual verified or AI-generated awaiting validation; NEVER labeled PYQ)
router.post("/", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const parsed = createQuestionSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid question payload" });
    }
    const d = parsed.data;
    if (d.qtype !== "NAT") {
      const opts = d.options || {};
      if (!opts.A?.html?.trim() || !opts.B?.html?.trim() || !opts.C?.html?.trim() || !opts.D?.html?.trim()) {
        return res.status(400).json({ error: "All 4 options (A, B, C, D) are required for MCQ and MSQ questions" });
      }
      const keyNorm = d.answerKey.trim();
      const isMta = /mta|marks\s*to\s*all/i.test(keyNorm);
      if (!isMta) {
        if (d.qtype === "MCQ" && !/^[A-D](\s+OR\s+[A-D])*$/i.test(keyNorm)) {
          return res.status(400).json({ error: "MCQ answerKey must be A-D (or 'A OR C')" });
        }
        if (d.qtype === "MSQ" && !/^[A-D](\s*[;,]\s*[A-D])*$/i.test(keyNorm)) {
          return res.status(400).json({ error: "MSQ answerKey must contain option letters A-D separated by ';' or ',' (e.g. 'A; C')" });
        }
      }
    }

    let natMin = null;
    let natMax = null;
    if (d.qtype === "NAT") {
      const rng = parseNatRanges(d.answerKey);
      if (!rng.isMTA && !rng.ranges.length) {
        return res.status(400).json({ error: "NAT answerKey must be a number or range (e.g. '42' or '1.2 to 1.4')" });
      }
      if (rng.ranges.length) {
        natMin = Math.min(...rng.ranges.map((r) => r[0]));
        natMax = Math.max(...rng.ranges.map((r) => r[1]));
      }
    }

    const uid = `${d.sourceType === "AI_GENERATED" ? "AI" : "MAN"}|${Date.now()}|${Math.floor(Math.random() * 9000 + 1000)}`;
    const isAi = d.sourceType === "AI_GENERATED";
    const inOfficialSyllabus = isOfficialCs2027Entry(d.subject.trim(), d.topic.trim(), d.subtopic.trim());

    const doc = await Question.create({
      uid,
      streams: inOfficialSyllabus ? d.streams : [],
      csSyllabusEligible: inOfficialSyllabus,
      eligibilityNote: inOfficialSyllabus
        ? ""
        : "Flagged: (subject, topic, subtopic) is outside the official GATE 2027 CS syllabus allowlist.",
      sourceType: d.sourceType,
      // Enforce requirement: AI-generated OR non-allowlisted questions must NOT silently become validated & live
      isValidated: !isAi && inOfficialSyllabus,
      validatedBy: isAi
        ? "Pending Independent Review"
        : inOfficialSyllabus
        ? req.user.name
        : "Pending Syllabus Classification Review",
      validationNotes: isAi
        ? "Awaiting independent verification before live test eligibility"
        : inOfficialSyllabus
        ? "Manually added and verified"
        : "Flagged outside official GATE 2027 CS syllabus allowlist",
      subject: d.subject.trim(),
      topic: d.topic.trim(),
      subtopic: d.subtopic.trim(),
      difficulty: d.difficulty,
      qtype: d.qtype,
      marks: d.marks,
      negativeMarks: computeNegativeMarks(d.qtype, d.marks),
      stemHtml: d.stemHtml.includes("<") ? d.stemHtml : `<p>${d.stemHtml}</p>`,
      codeHtml: d.codeHtml,
      options: d.options || {
        A: { html: "", img: null },
        B: { html: "", img: null },
        C: { html: "", img: null },
        D: { html: "", img: null },
      },
      answerKey: d.answerKey.trim(),
      natMin,
      natMax,
      natTolerance: d.natTolerance,
      explanationHtml: d.explanationHtml.includes("<") ? d.explanationHtml : `<p>${d.explanationHtml}</p>`,
      createdBy: req.user._id,
    });

    await recordAdminAuditLog({
      adminUser: req.user,
      action: "QUESTION_CREATE",
      targetType: "QUESTION",
      targetId: doc.uid,
      reason: isAi ? "AI-generated question queued for independent review" : "Manual question created",
      afterSummary: { sourceType: doc.sourceType, isValidated: doc.isValidated, subject: doc.subject, subtopic: doc.subtopic },
    });

    res.status(201).json({ question: doc });
  } catch (err) {
    next(err);
  }
});

// Independent validation endpoint for AI-generated practice questions
router.post("/:id/validate", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const q = await Question.findById(req.params.id);
    if (!q) return res.status(404).json({ error: "Question not found" });
    if (q.createdBy && q.createdBy.toString() === req.user._id.toString()) {
      return res.status(403).json({
        error: "Administrators cannot validate questions they created. Independent review by another administrator is required.",
      });
    }
    const checks = [];
    if (q.stemHtml.trim().length < 10) checks.push("Stem too short");
    if (q.explanationHtml.trim().length < 10) checks.push("Explanation too short");
    if (q.qtype !== "NAT") {
      if (!["A", "B", "C", "D"].every((k) => q.options?.[k]?.html?.trim())) {
        checks.push("Missing options A-D");
      }
      const keyNorm = q.answerKey.trim();
      const isMta = /mta|marks\s*to\s*all/i.test(keyNorm);
      if (!isMta) {
        if (q.qtype === "MCQ" && !/^[A-D](\s+OR\s+[A-D])*$/i.test(keyNorm)) {
          checks.push("MCQ answer must be letter A-D (or 'A OR C')");
        }
        if (q.qtype === "MSQ" && !/^[A-D](\s*[;,]\s*[A-D])*$/i.test(keyNorm)) {
          checks.push("MSQ answer must contain letters A-D separated by ';' or ','");
        }
      }
    } else {
      const rng = parseNatRanges(q.answerKey);
      if (!rng.isMTA && rng.ranges.length === 0) {
        checks.push("Invalid NAT numerical range");
      }
    }
    if (checks.length > 0) {
      return res.status(400).json({ error: `Validation checks failed: ${checks.join(", ")}` });
    }
    const inOfficial = isOfficialCs2027Entry(q.subject, q.topic, q.subtopic);
    q.isValidated = true;
    q.csSyllabusEligible = inOfficial;
    q.streams = inOfficial ? ["CS"] : [];
    q.eligibilityNote = inOfficial
      ? ""
      : "Validated for reference only; outside official GATE 2027 CS syllabus allowlist.";
    q.validatedBy = req.user.name;
    q.adminEdited = true;
    q.reviewStatus = "Verified";
    q.reviewedAt = new Date();
    q.validationNotes = req.body?.notes || "Independently verified and promoted to active practice bank";
    await q.save();
    await recordAdminAuditLog({
      adminUser: req.user,
      action: "QUESTION_VALIDATE",
      targetType: "QUESTION",
      targetId: q.uid,
      reason: q.validationNotes,
      afterSummary: { isValidated: q.isValidated, csSyllabusEligible: q.csSyllabusEligible, reviewStatus: q.reviewStatus },
    });

    res.json({ question: q });
  } catch (err) {
    next(err);
  }
});

const reviewSchema = z.object({
  reviewStatus: z.enum(REVIEW_STATUSES),
  reason: z.string().min(5).max(600),
  newAnswerKey: z.string().min(1).max(120).optional(),
  difficulty: z.enum(["Easy", "Medium", "Hard"]).optional(),
  difficultySource: z.enum(["Estimated", "Measured"]).optional(),
});

// Academic verification & traceable correction workflow (requires independent admin reviewer)
router.patch("/:id/review", requireAuth, requireAdmin, async (req, res, next) => {
  try {
    const parsed = reviewSchema.safeParse(req.body || {});
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || "Invalid review payload" });
    }
    const q = await Question.findById(req.params.id);
    if (!q) return res.status(404).json({ error: "Question not found" });

    // Prevent question creator from approving or modifying review status of their own content
    if (q.createdBy && q.createdBy.toString() === req.user._id.toString()) {
      return res.status(403).json({
        error: "Question creators cannot independently verify or change the answer key of their own questions.",
      });
    }

    const d = parsed.data;
    const prevStatus = q.reviewStatus || "Verified";
    const prevKey = q.answerKey;
    let nextKey = prevKey;

    if (d.newAnswerKey && d.newAnswerKey.trim() !== prevKey) {
      nextKey = d.newAnswerKey.trim();
      const isMta = /mta|marks\s*to\s*all/i.test(nextKey);
      if (!isMta) {
        if (q.qtype === "MCQ" && !/^[A-D](\s+OR\s+[A-D])*$/i.test(nextKey)) {
          return res.status(400).json({ error: "Invalid MCQ answerKey format" });
        }
        if (q.qtype === "MSQ" && !/^[A-D](\s*[;,]\s*[A-D])*$/i.test(nextKey)) {
          return res.status(400).json({ error: "Invalid MSQ answerKey format" });
        }
        if (q.qtype === "NAT") {
          const rng = parseNatRanges(nextKey);
          if (!rng.ranges.length) return res.status(400).json({ error: "Invalid NAT range format" });
          q.natMin = Math.min(...rng.ranges.map((r) => r[0]));
          q.natMax = Math.max(...rng.ranges.map((r) => r[1]));
        }
      }
      q.answerKey = nextKey;
    }

    q.version = Number(q.version || 1) + 1;
    q.reviewStatus = d.reviewStatus;
    q.reviewReason = d.reason.trim();
    q.reviewedAt = new Date();
    q.validatedBy = req.user.name;
    q.adminEdited = true;
    // Automatically pull non-Verified items out of live standard tests (preserve record!)
    q.isValidated = d.reviewStatus === "Verified";
    if (d.difficulty) q.difficulty = d.difficulty;
    if (d.difficultySource) q.difficultySource = d.difficultySource;

    q.correctionHistory.push({
      version: q.version,
      previousStatus: prevStatus,
      newStatus: d.reviewStatus,
      previousAnswerKey: prevKey,
      newAnswerKey: nextKey,
      reason: d.reason.trim(),
      reviewedBy: req.user.name,
      reviewedAt: q.reviewedAt,
    });
    if (q.correctionHistory.length > 30) {
      q.correctionHistory = q.correctionHistory.slice(-30);
    }
    await q.save();

    await recordAdminAuditLog({
      adminUser: req.user,
      action: "QUESTION_REVIEW",
      targetType: "QUESTION",
      targetId: q.uid,
      reason: d.reason.trim(),
      beforeSummary: { reviewStatus: prevStatus, answerKey: prevKey },
      afterSummary: { reviewStatus: q.reviewStatus, answerKey: q.answerKey, version: q.version, isValidated: q.isValidated },
    });

    res.json({ question: q });
  } catch (err) {
    next(err);
  }
});

// Toggle question bookmark atomically (avoids lost updates under concurrent clicks)
router.post("/:id/bookmark", requireAuth, async (req, res, next) => {
  try {
    const q = await Question.findById(req.params.id).select("_id").lean();
    if (!q) return res.status(404).json({ error: "Question not found" });

    const idStr = q._id.toString();
    const exists = (req.user.bookmarks || []).some((b) => b.toString() === idStr);
    const updatedUser = await User.findByIdAndUpdate(
      req.user._id,
      exists ? { $pull: { bookmarks: q._id } } : { $addToSet: { bookmarks: q._id } },
      { returnDocument: "after", select: "bookmarks" }
    ).lean();
    res.json({ bookmarked: !exists, bookmarks: updatedUser?.bookmarks || [] });
  } catch (err) {
    next(err);
  }
});

export default router;
