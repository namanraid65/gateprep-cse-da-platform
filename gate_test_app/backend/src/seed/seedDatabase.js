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
import { CURATED_QUESTIONS } from "./curatedDaAndLinearAlgebra.js";

dotenv.config();
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.resolve(__dirname, "../../../data/questions_web.json");

function inferStreams() {
  return ["CS"];
}

function inferDifficulty(q) {
  if (q.marks === 1) {
    return q.qtype === "NAT" || q.qtype === "MSQ" ? "Medium" : "Easy";
  }
  return q.qtype === "MCQ" && !q.code_html && !q.stem_img ? "Medium" : "Hard";
}

export async function ensureSeeded() {
  const existingCount = await Question.countDocuments();
  if (existingCount > 0) {
    // Remove legacy DA-only sample items so the bank remains pure GATE CSE
    const delRes = await Question.deleteMany({ uid: { $regex: /^CURATED\|DA\|/ } });
    if (delRes.deletedCount > 0) {
      console.log(`[Seed] Removed ${delRes.deletedCount} non-CS sample items (keeping pure GATE CSE bank).`);
    }
    const existingUids = new Set(await Question.distinct("uid"));
    const missingCurated = CURATED_QUESTIONS.filter((cq) => !existingUids.has(cq.uid)).map((cq, i) => ({
      ...cq,
      qOrder: i + 1,
      isValidated: true,
      validatedBy: "GATEPrep Subject Panel",
      negativeMarks: computeNegativeMarks(cq.qtype, cq.marks),
      natTolerance: 0.01,
    }));
    if (missingCurated.length > 0) {
      await Question.insertMany(missingCurated, { ordered: false });
      console.log(`[Seed] Added ${missingCurated.length} curated CS practice questions.`);
    }

    // Sync upgraded detailed explanations into existing DB documents when needed
    const staleCount = await Question.countDocuments({
      sourceType: { $in: ["PYQ", "MANUAL_VERIFIED"] },
      explanationHtml: { $not: /exp-detailed/ },
    });
    if (staleCount > 0) {
      const raw = JSON.parse(fs.readFileSync(DATA_PATH, "utf-8"));
      const ops = [
        ...raw.questions
          .filter((q) => q.explanation_html && q.explanation_html.includes("exp-detailed"))
          .map((q) => ({
            updateOne: {
              filter: { uid: q.uid },
              update: { $set: { explanationHtml: q.explanation_html } },
            },
          })),
        ...CURATED_QUESTIONS.map((cq) => ({
          updateOne: {
            filter: { uid: cq.uid },
            update: { $set: { explanationHtml: cq.explanationHtml } },
          },
        })),
      ];
      if (ops.length > 0) {
        const bulkRes = await Question.bulkWrite(ops, { ordered: false });
        console.log(`[Seed] Synced ${bulkRes.modifiedCount} detailed explanations.`);
      }
    }

    return { skipped: true, count: await Question.countDocuments() };
  }

  console.log(`[Seed] Reading PYQs from ${DATA_PATH}...`);
  const raw = JSON.parse(fs.readFileSync(DATA_PATH, "utf-8"));
  const pyqDocs = raw.questions.map((q) => {
    let natMin = null;
    let natMax = null;
    if (q.qtype === "NAT") {
      const parsed = parseNatRanges(q.answer_key);
      if (parsed.ranges.length > 0) {
        natMin = parsed.ranges[0][0];
        natMax = parsed.ranges[0][1];
      }
    }
    return {
      uid: q.uid,
      streams: inferStreams(),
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
  });

  const curatedDocs = CURATED_QUESTIONS.map((cq, i) => ({
    ...cq,
    qOrder: i + 1,
    isValidated: true,
    validatedBy: "GATEPrep Subject Panel",
    negativeMarks: computeNegativeMarks(cq.qtype, cq.marks),
    natTolerance: 0.01,
  }));

  await Question.insertMany([...pyqDocs, ...curatedDocs], { ordered: false });
  const totalInserted = await Question.countDocuments();
  console.log(`[Seed] Inserted ${pyqDocs.length} PYQs + ${curatedDocs.length} curated CS practice questions (total: ${totalInserted}).`);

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

    // Helper to create & accurately grade historical demo attempts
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
        // Simulate realistic attempted, correct, and wrong answers using actual official keys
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
          it.selectedOptions = shouldBeRight ? q.answerKey.split(";").map((x) => x.trim()) : ["A"];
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
      title: "Topic Practice: Linear Algebra — Eigenvalues & Subspaces",
      mode: "TOPIC",
      stream: "CS",
      filter: { subject: "Engineering Mathematics", topic: "Linear Algebra" },
      count: 15,
      daysAgo: 6,
      targetRate: 0.65,
    });
    await createDemoAttempt({
      title: "Subject Test: Operating Systems Mastery",
      mode: "SUBJECT",
      stream: "CS",
      filter: { subject: "Operating System" },
      count: 20,
      daysAgo: 4,
      targetRate: 0.72,
    });
    await createDemoAttempt({
      title: "Subject Test: Computer Networks & Routing",
      mode: "SUBJECT",
      stream: "CS",
      filter: { subject: "Computer Networks" },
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

  return { skipped: false, count: totalInserted };
}

// Allow direct invocation `npm run seed`
const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  connectDB()
    .then(() => ensureSeeded())
    .then((res) => {
      console.log("[Seed] Done:", res);
      return disconnectDB();
    })
    .catch((err) => {
      console.error("[Seed] Failed:", err);
      process.exit(1);
    });
}
