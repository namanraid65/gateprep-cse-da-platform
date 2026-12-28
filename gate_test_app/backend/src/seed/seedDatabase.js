import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";
import bcrypt from "bcryptjs";
import { connectDB, disconnectDB } from "../utils/db.js";
import { User } from "../models/User.js";
import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { parseNatRanges } from "../services/gradingService.js";
import { computeNegativeMarks, generateFullMockQuestions, mapQuestionsToAttemptItems } from "../services/testGeneratorService.js";
import { finalizeAttempt } from "../services/timerService.js";
import { CURATED_QUESTIONS } from "./curatedCsLinearAlgebra.js";
import {
  isQuestionEligibleForCs2027,
  OUT_OF_SYLLABUS_LA_PYQ_UIDS,
  OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS,
} from "../services/cs2027SyllabusAllowlist.js";

dotenv.config();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.resolve(__dirname, "../../../data/questions_web.json");

function resolveCs2027Eligibility(q) {
  const eligible = isQuestionEligibleForCs2027(q);
  if (eligible) {
    return { streams: ["CS"], csSyllabusEligible: true, eligibilityNote: "" };
  }
  const note = OUT_OF_SYLLABUS_LA_PYQ_UIDS.has(q.uid)
    ? "Out of GATE 2027 CS syllabus (vector spaces, subspaces, span, basis, dimension). Preserved for historical reference."
    : OUT_OF_SYLLABUS_NUMERICAL_INTEGRATION_UIDS.has(q.uid)
    ? "Out of GATE 2027 CS syllabus (numerical integration: trapezoidal/Simpson rule). Preserved for historical reference."
    : "Out of GATE 2027 CS official syllabus allowlist. Preserved for historical reference.";
  return { streams: [], csSyllabusEligible: false, eligibilityNote: note };
}

function inferDifficulty(q) {
  if (q.difficulty === "Easy" || q.difficulty === "Medium" || q.difficulty === "Hard") {
    return q.difficulty;
  }
  if (q.marks === 1) {
    return q.qtype === "NAT" || q.qtype === "MSQ" ? "Medium" : "Easy";
  }
  return q.qtype === "MCQ" && !q.code_html && !q.stem_img ? "Medium" : "Hard";
}

function extractNatBounds(qtype, answerKey) {
  if (qtype !== "NAT") return { natMin: null, natMax: null };
  const parsed = parseNatRanges(answerKey);
  if (!parsed.ranges.length) return { natMin: null, natMax: null };
  return {
    natMin: Math.min(...parsed.ranges.map((r) => r[0])),
    natMax: Math.max(...parsed.ranges.map((r) => r[1])),
  };
}

function buildPyqDoc(q) {
  const { natMin, natMax } = extractNatBounds(q.qtype, q.answer_key);
  const elig = resolveCs2027Eligibility(q);
  return {
    uid: q.uid,
    ...elig,
    sourceType: "PYQ",
    isValidated: true,
    validatedBy: "Official GATE Key & Audit",
    year: q.year,
    session: q.session || "",
    paperId: q.paper_id,
    qnum: q.qnum,
    qOrder: q.q_order || 0,
    subject: q.subject,
    topic: q.topic,
    subtopic: q.subtopic,
    difficulty: inferDifficulty(q),
    qtype: q.qtype,
    marks: q.marks === 2 ? 2 : 1,
    negativeMarks: computeNegativeMarks(q.qtype, q.marks),
    stemHtml: q.stem_html,
    codeHtml: q.code_html || "",
    tablesHtml: q.tables_html || [],
    stemImg: q.stem_img || null,
    options: q.options || {
      A: { html: "", img: null },
      B: { html: "", img: null },
      C: { html: "", img: null },
      D: { html: "", img: null },
    },
    answerKey: String(q.answer_key),
    natMin,
    natMax,
    natTolerance: 0.005,
    explanationHtml: q.explanation_html,
  };
}

function buildCuratedDoc(cq, i) {
  return {
    ...cq,
    qOrder: i + 1,
    isValidated: true,
    validatedBy: "GATEPrep Subject Panel",
    negativeMarks: computeNegativeMarks(cq.qtype, cq.marks),
    natTolerance: 0.01,
  };
}

function arraysEqual(a = [], b = []) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function needsFieldUpdate(existing, desiredPatch) {
  for (const [key, val] of Object.entries(desiredPatch)) {
    const cur = existing[key];
    if (Array.isArray(val)) {
      if (!arraysEqual(Array.isArray(cur) ? cur : [], val)) return true;
    } else if (cur !== val) {
      return true;
    }
  }
  return false;
}

/**
 * Idempotent question bank seeding and synchronization.
 * - Inserts ANY missing raw PYQs and curated CS questions by stable `uid` (never creates duplicates).
 * - Updates changed metadata/explanations safely while respecting `adminEdited: true` unless `forceSync: true`.
 * - Never deletes existing questions or historical student attempts.
 * - Reports exact `{ inserted, updated, unchanged, skipped, count }`.
 */
export async function ensureSeeded(options = {}) {
  const forceSync = Boolean(options.forceSync);
  const existingCount = await Question.countDocuments();

  if (existingCount > 0) {
    const raw = JSON.parse(fs.readFileSync(DATA_PATH, "utf-8"));
    const sourcePyqs = (raw.questions || []).map((q) => buildPyqDoc(q));
    const sourceCurated = CURATED_QUESTIONS.map((cq, i) => buildCuratedDoc(cq, i));

    // Fetch existing question snapshots in one projection query for fast idempotent diffing
    const existingDocs = await Question.find(
      {},
      "uid streams csSyllabusEligible eligibilityNote subject topic subtopic difficulty answerKey natMin natMax explanationHtml adminEdited"
    ).lean();
    const existingByUid = new Map(existingDocs.map((d) => [d.uid, d]));

    const toInsert = [];
    const updateOps = [];
    let unchanged = 0;
    let skipped = 0;

    // 1. Check all raw PYQs (inserts any missing PYQ, updates changed records safely)
    for (const doc of sourcePyqs) {
      const existing = existingByUid.get(doc.uid);
      if (!existing) {
        toInsert.push(doc);
        continue;
      }
      if (existing.adminEdited && !forceSync) {
        skipped += 1;
        continue;
      }
      const patch = {
        streams: doc.streams,
        csSyllabusEligible: doc.csSyllabusEligible,
        eligibilityNote: doc.eligibilityNote,
        subject: doc.subject,
        topic: doc.topic,
        subtopic: doc.subtopic,
        difficulty: doc.difficulty,
        answerKey: doc.answerKey,
        natMin: doc.natMin,
        natMax: doc.natMax,
      };
      if (doc.explanationHtml && doc.explanationHtml.includes("exp-detailed")) {
        patch.explanationHtml = doc.explanationHtml;
      }
      if (needsFieldUpdate(existing, patch)) {
        updateOps.push({
          updateOne: {
            filter: { uid: doc.uid, ...(forceSync ? {} : { adminEdited: { $ne: true } }) },
            update: { $set: patch },
          },
        });
      } else {
        unchanged += 1;
      }
    }

    // 2. Check all curated CS questions
    for (const cq of sourceCurated) {
      const existing = existingByUid.get(cq.uid);
      if (!existing) {
        toInsert.push(cq);
        continue;
      }
      if (existing.adminEdited && !forceSync) {
        skipped += 1;
        continue;
      }
      const patch = {
        streams: cq.streams,
        csSyllabusEligible: cq.csSyllabusEligible !== false,
        eligibilityNote: cq.eligibilityNote || "",
        explanationHtml: cq.explanationHtml,
      };
      if (needsFieldUpdate(existing, patch)) {
        updateOps.push({
          updateOne: {
            filter: { uid: cq.uid, ...(forceSync ? {} : { adminEdited: { $ne: true } }) },
            update: { $set: patch },
          },
        });
      } else {
        unchanged += 1;
      }
    }

    let inserted = 0;
    if (toInsert.length > 0) {
      try {
        const res = await Question.insertMany(toInsert, { ordered: false });
        inserted = res.length;
      } catch (err) {
        if (err?.insertedDocs) inserted = err.insertedDocs.length;
        else if (err?.result?.insertedCount != null) inserted = err.result.insertedCount;
        else if (err?.code !== 11000) throw err;
      }
    }

    let updated = 0;
    if (updateOps.length > 0) {
      const bulkRes = await Question.bulkWrite(updateOps, { ordered: false });
      updated = bulkRes.modifiedCount || 0;
    }

    // Safely strip legacy DA stream tag without deleting any question records
    await Question.updateMany({ streams: "DA" }, { $pull: { streams: "DA" } });

    const finalCount = await Question.countDocuments();
    if (inserted > 0 || updated > 0) {
      console.log(
        `[Seed] Synced question bank: inserted=${inserted}, updated=${updated}, unchanged=${unchanged}, skipped=${skipped}, total=${finalCount}`
      );
    }
    return { skipped: inserted === 0 && updated === 0, inserted, updated, unchanged, skippedAdmin: skipped, count: finalCount };
  }

  console.log(`[Seed] Reading PYQs from ${DATA_PATH}...`);
  const raw = JSON.parse(fs.readFileSync(DATA_PATH, "utf-8"));
  const pyqDocs = raw.questions.map((q) => buildPyqDoc(q));
  const curatedDocs = CURATED_QUESTIONS.map((cq, i) => buildCuratedDoc(cq, i));

  await Question.insertMany([...pyqDocs, ...curatedDocs], { ordered: false });
  const totalInserted = await Question.countDocuments();
  console.log(`[Seed] Inserted ${pyqDocs.length} PYQs + ${curatedDocs.length} curated CS practice questions (total: ${totalInserted}).`);

  // Never seed a demo account with a hardcoded password in production
  if (process.env.NODE_ENV === "production") {
    console.log("[Seed] Skipping demo account seeding in production.");
    return {
      skipped: false,
      inserted: totalInserted,
      updated: 0,
      unchanged: 0,
      skippedAdmin: 0,
      count: totalInserted,
    };
  }

  // Seed Demo User + 4 sample historical attempts so Dashboard/Analytics showcase live persisted data
  let demo = await User.findOne({ email: "demo@gateprep.in" });
  if (!demo) {
    const passwordHash = await bcrypt.hash("GatePrep@2027", 10);
    const sampleBookmarks = await Question.find({ subject: { $in: ["Algorithms", "Engineering Mathematics"] } })
      .limit(4)
      .select("_id");

    demo = await User.create({
      name: "Aarav Sharma (Demo)",
      email: "demo@gateprep.in",
      passwordHash,
      targetStream: "CS",
      role: "student",
      bookmarks: sampleBookmarks.map((b) => b._id),
    });

    const createDemoAttempt = async ({ title, mode, stream, filter, count, daysAgo, targetRate, durationMins = 60 }) => {
      const qs =
        mode === "FULL_MOCK"
          ? await generateFullMockQuestions({ stream })
          : await Question.find({ isValidated: true, ...filter }).limit(count).lean();
      if (!qs.length) return;
      const items = mapQuestionsToAttemptItems(qs, true);
      items.forEach((it, idx) => {
        const q = qs[idx];
        it.timeSpentSeconds = 45 + ((idx * 19) % 85);
        if (idx % 7 === 6) {
          it.status = "NOT_ANSWERED";
          return;
        }
        const shouldBeRight = ((idx * 3 + daysAgo) % 10) < Math.round(targetRate * 10);
        if (it.qtype === "MCQ") {
          const right = q.answerKey.split(/\s+OR\s+/i)[0].trim();
          const wrong = ["A", "B", "C", "D"].find((c) => c !== right) || "A";
          it.selectedOption = shouldBeRight ? right : wrong;
          it.status = idx % 5 === 0 ? "ANSWERED_AND_MARKED" : "ANSWERED";
        } else if (it.qtype === "MSQ") {
          const rightSet = q.answerKey.split(";").map((x) => x.trim().toUpperCase()).filter(Boolean);
          const wrongChoice = ["A", "B", "C", "D"].find((c) => !rightSet.includes(c)) || "D";
          it.selectedOptions = shouldBeRight ? rightSet : [wrongChoice];
          it.status = "ANSWERED";
        } else {
          it.natAnswer = shouldBeRight ? String(q.natMin ?? q.answerKey).split(" ")[0] : "999";
          it.status = "ANSWERED";
        }
      });

      const started = new Date(Date.now() - daysAgo * 86400000 - 40 * 60000);
      const deadline = new Date(started.getTime() + durationMins * 60000);
      const att = await TestAttempt.create({
        userId: demo._id,
        title,
        mode,
        stream,
        config: {
          durationMinutes: durationMins,
          totalMarks: items.reduce((a, b) => a + b.marks, 0),
          questionCount: items.length,
          negativeMarkingEnabled: true,
          subjects: [...new Set(items.map((i) => i.subject))],
        },
        status: "IN_PROGRESS",
        startedAt: started,
        deadlineAt: deadline,
        items,
      });
      await finalizeAttempt(att, "SUBMITTED", new Date(started.getTime() + 28 * 60000));
    };

    await createDemoAttempt({
      title: "Topic Practice: Linear Algebra — Eigenvalues & LU",
      mode: "TOPIC",
      stream: "CS",
      filter: { subject: "Engineering Mathematics", topic: "Linear Algebra", csSyllabusEligible: { $ne: false } },
      count: 15,
      daysAgo: 6,
      targetRate: 0.65,
    });
    await createDemoAttempt({
      title: "Subject Test: Operating Systems Mastery",
      mode: "SUBJECT",
      stream: "CS",
      filter: { subject: "Operating System", csSyllabusEligible: { $ne: false } },
      count: 20,
      daysAgo: 4,
      targetRate: 0.72,
    });
    await createDemoAttempt({
      title: "Subject Test: Computer Networks & Routing",
      mode: "SUBJECT",
      stream: "CS",
      filter: { subject: "Computer Networks", csSyllabusEligible: { $ne: false } },
      count: 20,
      daysAgo: 2,
      targetRate: 0.58,
    });
    await createDemoAttempt({
      title: "Full GATE CS Mock Test #1 (65 Qs · 100 Marks)",
      mode: "FULL_MOCK",
      stream: "CS",
      filter: {},
      count: 65,
      daysAgo: 1,
      targetRate: 0.78,
      durationMins: 180,
    });
    console.log("[Seed] Created demo user (demo@gateprep.in / GatePrep@2027) with 4 graded tests.");
  }

  return {
    skipped: false,
    inserted: totalInserted,
    updated: 0,
    unchanged: 0,
    skippedAdmin: 0,
    count: totalInserted,
  };
}

// Allow direct invocation `npm run seed` (supports `--force-sync`)
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const forceSync = process.argv.includes("--force-sync");
  connectDB()
    .then(() => ensureSeeded({ forceSync }))
    .then((res) => {
      console.log("[Seed] Done:", res);
      return disconnectDB();
    })
    .catch((err) => {
      console.error("[Seed] Failed:", err);
      process.exit(1);
    });
}
