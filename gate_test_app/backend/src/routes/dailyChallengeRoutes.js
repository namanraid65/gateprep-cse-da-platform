import crypto from "crypto";
import express from "express";
import { requireAuth } from "../middleware/auth.js";
import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { getActiveSyllabusConfig, getInSyllabusMongoConditions } from "../services/syllabusService.js";
import { mapQuestionsToAttemptItems } from "../services/testGeneratorService.js";
import { isQuestionEligibleForCs2027 } from "../services/cs2027SyllabusAllowlist.js";

const router = express.Router();

const DAILY_COUNT = 5;

function seededScore(dateIso, userSalt, uid) {
  return crypto.createHash("sha256").update(`${dateIso}:${userSalt}:${uid}`).digest("hex");
}

function getIsoDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return d.toISOString().slice(0, 10);
}

async function selectDailyChallengeQuestions(userId, dateIso = getIsoDate(0)) {
  const config = await getActiveSyllabusConfig("CS");
  const inSyllabusClauses = getInSyllabusMongoConditions(config);
  const rawPool = await Question.find({
    isValidated: true,
    streams: "CS",
    csSyllabusEligible: { $ne: false },
    ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
  })
    .select("_id uid subject topic subtopic difficulty qtype marks year sourceType")
    .lean();

  const pool = rawPool.filter((q) => isQuestionEligibleForCs2027(q));
  if (pool.length === 0) return [];

  const yestIso = getIsoDate(-1);
  const userKey = String(userId || "anon");

  // Compute yesterday's challenge UIDs so consecutive days never repeat the exact same set
  const yestSorted = [...pool]
    .sort((a, b) => seededScore(yestIso, userKey, a.uid).localeCompare(seededScore(yestIso, userKey, b.uid)))
    .slice(0, DAILY_COUNT);
  const yestUids = new Set(yestSorted.map((q) => q.uid));

  const candidates = pool.filter((q) => !yestUids.has(q.uid));
  const effectivePool = candidates.length >= DAILY_COUNT ? candidates : pool;
  const ranked = [...effectivePool].sort((a, b) =>
    seededScore(dateIso, userKey, a.uid).localeCompare(seededScore(dateIso, userKey, b.uid))
  );

  // Pick 5 diverse CS questions spanning distinct subjects & mixing Easy/Medium/Hard
  const targetDiffs = ["Easy", "Medium", "Medium", "Hard", "Easy"];
  const picked = [];
  const usedUids = new Set();
  const usedSubjects = new Set();

  for (const diff of targetDiffs) {
    const match = ranked.find(
      (q) => !usedUids.has(q.uid) && !usedSubjects.has(q.subject) && q.difficulty === diff
    );
    if (match) {
      picked.push(match);
      usedUids.add(match.uid);
      usedSubjects.add(match.subject);
    }
  }
  for (const q of ranked) {
    if (picked.length >= DAILY_COUNT) break;
    if (!usedUids.has(q.uid) && !usedSubjects.has(q.subject)) {
      picked.push(q);
      usedUids.add(q.uid);
      usedSubjects.add(q.subject);
    }
  }
  for (const q of ranked) {
    if (picked.length >= DAILY_COUNT) break;
    if (!usedUids.has(q.uid)) {
      picked.push(q);
      usedUids.add(q.uid);
    }
  }
  return picked;
}

// GET /api/daily-challenge — metadata preview only (NEVER exposes answerKey or explanations)
router.get("/", requireAuth, async (req, res, next) => {
  try {
    const dateIso = getIsoDate(0);
    const titlePrefix = `Daily CS Challenge (${dateIso})`;
    const [picked, existingAttempt] = await Promise.all([
      selectDailyChallengeQuestions(req.user._id, dateIso),
      TestAttempt.findOne({ userId: req.user._id, title: titlePrefix })
        .sort({ createdAt: -1 })
        .select("_id status summary.marksObtained summary.maxMarks summary.accuracy submittedAt")
        .lean(),
    ]);

    res.json({
      date: dateIso,
      title: titlePrefix,
      questionCount: picked.length,
      totalMarks: picked.reduce((a, q) => a + (q.marks || 1), 0),
      completedToday: Boolean(existingAttempt && existingAttempt.status !== "IN_PROGRESS"),
      inProgressAttemptId: existingAttempt && existingAttempt.status === "IN_PROGRESS" ? existingAttempt._id : null,
      lastAttempt: existingAttempt || null,
      preview: picked.map((q) => ({
        uid: q.uid,
        subject: q.subject,
        topic: q.topic,
        subtopic: q.subtopic,
        difficulty: q.difficulty,
        qtype: q.qtype,
        marks: q.marks,
        year: q.year,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/daily-challenge/start — launches today's 5-Q CS challenge in untimed instant-check Practice Mode
router.post("/start", requireAuth, async (req, res, next) => {
  try {
    const dateIso = getIsoDate(0);
    const title = `Daily CS Challenge (${dateIso})`;

    const existingActive = await TestAttempt.findOne({
      userId: req.user._id,
      mode: "CUSTOM",
      status: "IN_PROGRESS",
    }).select("_id title");
    if (existingActive) {
      if (existingActive.title === title) {
        return res.status(200).json({ attemptId: existingActive._id, resumed: true });
      }
      if (!req.body?.replacePrevious) {
        return res.status(409).json({
          error: `You already have an active practice/custom session ("${existingActive.title}"). Resume or replace it.`,
          activeAttemptId: existingActive._id,
        });
      }
      await TestAttempt.deleteOne({ _id: existingActive._id, userId: req.user._id, status: "IN_PROGRESS" });
    }

    const pickedMeta = await selectDailyChallengeQuestions(req.user._id, dateIso);
    if (!pickedMeta.length) {
      return res.status(400).json({ error: "No eligible CS 2027 questions available for today's challenge." });
    }
    const qs = await Question.find({ _id: { $in: pickedMeta.map((p) => p._id) } }).lean();
    const byId = new Map(qs.map((q) => [String(q._id), q]));
    const orderedQs = pickedMeta.map((p) => byId.get(String(p._id))).filter(Boolean);
    const items = mapQuestionsToAttemptItems(orderedQs, true);
    const totalMarks = items.reduce((a, b) => a + b.marks, 0);
    const startedAt = new Date();
    const deadlineAt = new Date(startedAt.getTime() + 15 * 60_000);

    const attempt = await TestAttempt.create({
      userId: req.user._id,
      title,
      mode: "CUSTOM",
      stream: "CS",
      isPracticeMode: true,
      config: {
        durationMinutes: 15,
        totalMarks,
        questionCount: items.length,
        negativeMarkingEnabled: true,
        subjects: [...new Set(items.map((i) => i.subject))],
      },
      status: "IN_PROGRESS",
      startedAt,
      deadlineAt,
      items,
    });

    res.status(201).json({
      attemptId: attempt._id,
      status: attempt.status,
      isPracticeMode: true,
      questionCount: items.length,
      totalMarks,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
