import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { getActiveSyllabusConfig, getInSyllabusMongoConditions } from "./syllabusService.js";
import { computeStudentSyllabusProgress } from "./syllabusProgressService.js";
import { getMistakeNotebookData } from "./mistakeService.js";
import { GATE_CS_STUDY_NOTES } from "../data/gateStudyNotes.js";
import { isQuestionEligibleForCs2027, OUT_OF_SYLLABUS_LA_SUBTOPICS } from "./cs2027SyllabusAllowlist.js";

export const MODEL_FEATURE_COLUMNS = [
  "prev_accuracy",
  "topic_accuracy",
  "avg_response_time",
  "difficulty_code",
  "num_attempts",
  "recent_accuracy_trend",
  "qtype_code",
  "marks",
];

export const DIFFICULTY_CODES = { Easy: 0, Medium: 1, Hard: 2 };
export const QTYPE_CODES = { MCQ: 0, NAT: 1, MSQ: 2 };

export function buildOnlinePredictionFeatures(profile, { subject = "", topic = "", difficulty = "Medium", qtype = "MCQ", marks = 1 } = {}) {
  const stats = profile?.topic_stats || {};
  const tInfo =
    (subject && topic && stats[`${subject}::${topic}`]) ||
    (topic && stats[topic]) ||
    null;
  const prevAcc = Math.max(0, Math.min(1, Number(profile?.prev_accuracy ?? 0.55)));
  const topicAcc = tInfo ? Math.max(0, Math.min(1, Number(tInfo.accuracy) / 100)) : prevAcc;
  const avgResp = Math.max(5, Math.min(300, Number(tInfo?.avg_time ?? profile?.avg_response_time ?? 60)));
  const trend = Math.max(-0.5, Math.min(0.5, Number(profile?.recent_accuracy_trend ?? 0)));
  const numAtt = Math.max(0, Math.floor(Number(tInfo?.attempts ?? 0)));
  const normMarks = Number(marks) === 2 ? 2 : 1;
  return {
    prev_accuracy: Number(prevAcc.toFixed(4)),
    topic_accuracy: Number(topicAcc.toFixed(4)),
    avg_response_time: Number(avgResp.toFixed(1)),
    difficulty,
    difficulty_code: DIFFICULTY_CODES[difficulty] ?? 1,
    num_attempts: numAtt,
    recent_accuracy_trend: Number(trend.toFixed(4)),
    qtype,
    qtype_code: QTYPE_CODES[qtype] ?? 0,
    marks: normMarks,
  };
}

function normalizeStemFingerprint(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .slice(0, 22)
    .join(" ");
}

function isNearDuplicateStem(fp, seenFps) {
  if (!fp) return false;
  const cTokens = new Set(fp.split(" ").filter(Boolean));
  if (cTokens.size < 6) return false;
  for (const prev of seenFps) {
    if (fp === prev) return true;
    const pTokens = new Set(prev.split(" ").filter(Boolean));
    let inter = 0;
    for (const tok of cTokens) if (pTokens.has(tok)) inter += 1;
    const overlap = inter / Math.max(1, Math.min(cTokens.size, pTokens.size));
    if (overlap >= 0.88) return true;
  }
  return false;
}

function dedupeQuestionResults(items) {
  const seenUids = new Set();
  const seenFps = [];
  const out = [];
  for (const item of items || []) {
    const uid = String(item?.uid || "");
    if (uid && seenUids.has(uid)) continue;
    const fp = normalizeStemFingerprint(item?.stem_text || item?.text || "");
    if (item?.kind !== "study_note" && isNearDuplicateStem(fp, seenFps)) continue;
    if (uid) seenUids.add(uid);
    if (fp) seenFps.push(fp);
    out.push(item);
  }
  return out;
}

const ML_SERVICE_URL = () => (process.env.ML_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

async function callMlService(path, method = "GET", body = null, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { "Content-Type": "application/json" };
    const apiKey = (process.env.ML_SERVICE_API_KEY || "").trim();
    if (apiKey) {
      headers["X-ML-API-Key"] = apiKey;
    }
    const res = await fetch(`${ML_SERVICE_URL()}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`ML service HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Compute student feature profile from historical submitted TestAttempts.
 */
export async function buildStudentMlProfile(userId) {
  const attempts = await TestAttempt.find({
    userId,
    status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
  })
    .select(
      "summary.correctCount summary.incorrectCount summary.accuracy summary.timeTakenSeconds summary.topicStats summary.subjectStats items.status items.timeSpentSeconds"
    )
    .sort({ submittedAt: 1, createdAt: 1 })
    .lean();

  if (!attempts.length) {
    return {
      prev_accuracy: 0.55,
      avg_response_time: 65,
      recent_accuracy_trend: 0,
      total_attempts: 0,
      topic_stats: {},
      topic_performance: [],
      subject_performance: [],
    };
  }

  let correct = 0;
  let incorrect = 0;
  let attemptedTimeSum = 0;
  let attemptedTimeCount = 0;
  let outlierCount = 0;
  const recentAccs = [];
  const topicAgg = new Map();
  const subjAgg = new Map();
  const seenAttemptIds = new Set();

  for (const att of attempts) {
    const attId = att._id ? String(att._id) : "";
    if (attId && seenAttemptIds.has(attId)) continue;
    if (attId) seenAttemptIds.add(attId);

    const sm = att.summary || {};
    correct += sm.correctCount || 0;
    incorrect += sm.incorrectCount || 0;
    recentAccs.push(Number(sm.accuracy || 0) / 100);

    // Calculate response time strictly from ATTEMPTED questions (exclude unanswered)
    let attItemTimeCount = 0;
    for (const it of att.items || []) {
      const isAttempted = it.status === "ANSWERED" || it.status === "ANSWERED_AND_MARKED";
      if (!isAttempted) continue;
      const sec = Number(it.timeSpentSeconds);
      if (!Number.isFinite(sec) || sec < 0) continue;
      attItemTimeCount += 1;
      attemptedTimeCount += 1;
      attemptedTimeSum += sec;
      if (sec > 300) outlierCount += 1;
    }
    if (attItemTimeCount === 0) {
      const smAttempted = (sm.correctCount || 0) + (sm.incorrectCount || 0);
      const smSec = Number(sm.timeTakenSeconds);
      if (smAttempted > 0 && Number.isFinite(smSec) && smSec > 0) {
        attemptedTimeCount += smAttempted;
        attemptedTimeSum += smSec;
      }
    }

    for (const t of sm.topicStats || []) {
      const tKey = `${t.subject || "General"}::${t.topic || "General"}`;
      const cur = topicAgg.get(tKey) || {
        subject: t.subject,
        topic: t.topic,
        correct: 0,
        incorrect: 0,
        attempts: 0,
        timeSum: 0,
      };
      cur.correct += t.correct || 0;
      cur.incorrect += t.incorrect || 0;
      cur.attempts += (t.correct || 0) + (t.incorrect || 0);
      const tSec = Number(t.timeSpentSeconds);
      cur.timeSum += Number.isFinite(tSec) && tSec >= 0 ? tSec : 0;
      topicAgg.set(tKey, cur);
    }

    for (const s of sm.subjectStats || []) {
      const cur = subjAgg.get(s.subject) || {
        subject: s.subject,
        correct: 0,
        incorrect: 0,
        attempts: 0,
      };
      cur.correct += s.correct || 0;
      cur.incorrect += s.incorrect || 0;
      cur.attempts += (s.correct || 0) + (s.incorrect || 0);
      subjAgg.set(s.subject, cur);
    }
  }

  const prevAccuracy = correct + incorrect > 0 ? correct / (correct + incorrect) : 0.55;
  const avgResponseTime =
    attemptedTimeCount > 0 ? Math.max(15, Math.min(240, attemptedTimeSum / attemptedTimeCount)) : 65;

  let trend = 0;
  if (recentAccs.length >= 2) {
    const last = recentAccs[recentAccs.length - 1];
    const prior = recentAccs.slice(0, -1).reduce((a, b) => a + b, 0) / (recentAccs.length - 1);
    trend = Math.max(-0.5, Math.min(0.5, last - prior));
  }

  const topicStatsObj = {};
  const topicPerformance = [];
  for (const t of topicAgg.values()) {
    const denom = t.correct + t.incorrect;
    if (denom === 0) continue; // Skip topics that were only seen/unattempted so they aren't mislabeled as weak with prevAccuracy
    const accPct = Number(((t.correct / denom) * 100).toFixed(1));
    const avgTime = t.attempts > 0 ? Number((t.timeSum / t.attempts).toFixed(1)) : avgResponseTime;
    const entry = { accuracy: accPct, attempts: denom, avg_time: avgTime };
    topicStatsObj[`${t.subject}::${t.topic}`] = entry;
    if (!topicStatsObj[t.topic] || denom > topicStatsObj[t.topic].attempts) {
      topicStatsObj[t.topic] = entry;
    }
    topicPerformance.push({
      subject: t.subject,
      topic: t.topic,
      accuracy: accPct,
      incorrect: t.incorrect,
      attempts: denom,
      avgTime,
    });
  }

  const subjectPerformance = [...subjAgg.values()].map((s) => {
    const denom = s.correct + s.incorrect;
    return {
      subject: s.subject,
      accuracy: denom > 0 ? Number(((s.correct / denom) * 100).toFixed(1)) : 55,
      attempts: s.attempts,
    };
  });

  return {
    prev_accuracy: Number(prevAccuracy.toFixed(4)),
    avg_response_time: Number(avgResponseTime.toFixed(1)),
    attempted_timing_count: attemptedTimeCount,
    timing_outlier_count: outlierCount,
    recent_accuracy_trend: Number(trend.toFixed(4)),
    total_attempts: attempts.length,
    topic_stats: topicStatsObj,
    topic_performance: topicPerformance,
    subject_performance: subjectPerformance,
  };
}

// Graceful local statistical fallback when Python FastAPI ML service is offline
function heuristicPredict(feat) {
  const diffPenalty = feat.difficulty === "Hard" ? -0.16 : feat.difficulty === "Easy" ? 0.12 : 0;
  const qtypePenalty = feat.qtype === "MSQ" ? -0.07 : feat.qtype === "NAT" ? -0.04 : 0;
  const timePenalty = feat.avg_response_time > 140 ? -0.06 : feat.avg_response_time < 18 ? -0.08 : 0.02;
  const base = 0.45 * Number(feat.topic_accuracy ?? 0.55) + 0.45 * Number(feat.prev_accuracy ?? 0.55) + 0.1;
  const p = Math.max(0.08, Math.min(0.95, base + diffPenalty + qtypePenalty + timePenalty + 0.25 * Number(feat.recent_accuracy_trend || 0)));
  return {
    predicted_success_prob: Number(p.toFixed(4)),
    rf_probability: Number(p.toFixed(4)),
    lr_probability: Number(p.toFixed(4)),
    predicted_label: p >= 0.5 ? 1 : 0,
    readiness_band: p >= 0.72 ? "High Mastery" : p >= 0.45 ? "Optimal Challenge" : "Needs Practice",
    experimental: true,
    is_synthetic_model: true,
    prediction_label: "experimental_estimate",
    fallback: true,
  };
}

export async function getMlHealthAndMetrics() {
  try {
    const [health, metrics] = await Promise.all([
      callMlService("/health", "GET", null, 3000),
      callMlService("/model-metrics", "GET", null, 3000),
    ]);
    return { online: true, health, metrics };
  } catch {
    return {
      online: false,
      error: "ML service is currently unavailable. Local heuristic fallback is active.",
      health: { ok: false, service: "Offline (Graceful Fallback Active)", rag_documents: 0 },
      metrics: null,
    };
  }
}

export async function predictQuestionPerformance(features) {
  try {
    const res = await callMlService("/predict", "POST", features, 4000);
    return {
      ...res,
      modelUsed: res.model_used || "random_forest",
      experimental: true,
      is_synthetic_model: Boolean(res.is_synthetic_model ?? true),
      prediction_label: "experimental_estimate",
      fallback: false,
    };
  } catch {
    return { ...heuristicPredict(features), modelUsed: "heuristic_fallback", fallback: true };
  }
}

export async function selectAdaptiveQuestions({ userId, subjects = [], subtopics = [], count = 15, targetProb = 0.58 }) {
  const [profile, config, pastAttempts] = await Promise.all([
    buildStudentMlProfile(userId),
    getActiveSyllabusConfig("CS"),
    TestAttempt.find({
      userId,
      status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
    })
      .sort({ submittedAt: 1, createdAt: 1 })
      .select("items.questionId items.uid detailedResults.questionId detailedResults.order detailedResults.isAttempted detailedResults.isCorrect")
      .lean(),
  ]);

  // Track latest outcome per question UID so correctly answered items aren't repeated
  // while previously incorrect items are boosted for targeted revision.
  const latestOutcomeByUid = new Map();
  const latestOutcomeByQid = new Map();
  for (const att of pastAttempts) {
    const uidByOrder = new Map();
    const uidByQid = new Map();
    for (const it of att.items || []) {
      if (it.order != null && it.uid) uidByOrder.set(it.order, it.uid);
      if (it.questionId && it.uid) uidByQid.set(String(it.questionId), it.uid);
    }
    for (const r of att.detailedResults || []) {
      if (!r.isAttempted) continue;
      const uid = uidByOrder.get(r.order) || (r.questionId ? uidByQid.get(String(r.questionId)) : null);
      if (uid) latestOutcomeByUid.set(uid, Boolean(r.isCorrect));
      if (r.questionId) latestOutcomeByQid.set(String(r.questionId), Boolean(r.isCorrect));
    }
  }

  const inSyllabusClauses = getInSyllabusMongoConditions(config);
  const query = {
    isValidated: true,
    streams: "CS",
    csSyllabusEligible: { $ne: false },
    ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
  };
  if (subjects.length > 0) {
    query.subject = { $in: subjects };
  }
  if (subtopics.length > 0) {
    query.subtopic = { $in: subtopics };
  }

  const rawCandidates = await Question.find(query)
    .select("_id uid subject topic subtopic difficulty qtype marks stemHtml codeHtml tablesHtml stemImg options answerKey")
    .lean();

  const allCandidates = rawCandidates.filter((q) => isQuestionEligibleForCs2027(q));

  const correctUidSet = new Set();
  const incorrectUidSet = new Set();
  for (const q of allCandidates) {
    const outcome = latestOutcomeByUid.has(q.uid)
      ? latestOutcomeByUid.get(q.uid)
      : latestOutcomeByQid.get(String(q._id));
    if (outcome === true) correctUidSet.add(q.uid);
    else if (outcome === false) incorrectUidSet.add(q.uid);
  }

  // Deterministic smart pre-ranking over ALL eligible candidates (fixes blind random 240-slice bug):
  // Always keep previously incorrect questions, weak-topic questions, and low-coverage topics first.
  const preRanked = allCandidates.map((q) => {
    const tInfo =
      profile.topic_stats[`${q.subject}::${q.subtopic}`] ||
      profile.topic_stats[`${q.subject}::${q.topic}`] ||
      profile.topic_stats[q.subtopic] ||
      profile.topic_stats[q.topic];
    const isIncorrectRetry = incorrectUidSet.has(q.uid);
    const isAlreadyCorrect = correctUidSet.has(q.uid);
    const tAcc = tInfo ? tInfo.accuracy / 100 : null;
    const tAttempts = tInfo ? tInfo.attempts : 0;
    const preScore =
      (isIncorrectRetry ? 2.5 : 0) +
      (isAlreadyCorrect ? -2.0 : 0) +
      (tAcc === null ? 1.1 : (1 - tAcc) * 1.8) +
      (tAttempts < 3 ? 0.4 : 0) +
      Math.random() * 0.08;
    return { q, preScore };
  });
  preRanked.sort((a, b) => b.preScore - a.preScore);

  const freshOrRetryCount = allCandidates.filter((q) => !correctUidSet.has(q.uid)).length;
  const basePool =
    freshOrRetryCount >= count
      ? preRanked.filter((x) => !correctUidSet.has(x.q.uid)).map((x) => x.q)
      : preRanked.map((x) => x.q);

  // Build a balanced pool (up to 450 items) preserving top priority items while spanning subjects/difficulties
  const candidates = basePool.slice(0, Math.min(450, basePool.length));

  try {
    const mlRes = await callMlService(
      "/adaptive-select",
      "POST",
      {
        student_profile: profile,
        candidates: candidates.map((q) => ({
          id: q._id.toString(),
          uid: q.uid,
          subject: q.subject,
          topic: q.topic,
          subtopic: q.subtopic,
          difficulty: q.difficulty,
          qtype: q.qtype,
          marks: q.marks,
        })),
        count,
        target_prob: targetProb,
        incorrect_uids: [...incorrectUidSet].slice(0, 500),
        correct_uids: [...correctUidSet].slice(0, 1500),
      },
      7000
    );
    const byId = new Map(candidates.map((q) => [q._id.toString(), q]));
    const picked = [];
    for (const item of mlRes.selected || []) {
      const q = byId.get(item.id);
      if (q) picked.push({ question: q, prediction: item });
    }
    if (picked.length > 0) {
      return {
        profile,
        items: picked,
        fallback: false,
        experimental: true,
        isSyntheticModel: Boolean(mlRes.is_synthetic_model ?? true),
      };
    }
  } catch {
    // Fall through to graceful local adaptive selection
  }

  // Synchronized local fallback adaptive ranking (retry incorrect, skip correct, weak-topic & difficulty balance)
  const scored = candidates.map((q) => {
    const tInfo =
      profile.topic_stats[`${q.subject}::${q.subtopic}`] ||
      profile.topic_stats[`${q.subject}::${q.topic}`] ||
      profile.topic_stats[q.subtopic] ||
      profile.topic_stats[q.topic];
    const tAcc = tInfo ? tInfo.accuracy / 100 : profile.prev_accuracy;
    const isRetryWrong = incorrectUidSet.has(q.uid);
    const isAlreadyCorrect = correctUidSet.has(q.uid);
    const pred = heuristicPredict({
      prev_accuracy: profile.prev_accuracy,
      topic_accuracy: tAcc,
      avg_response_time: tInfo?.avg_time || profile.avg_response_time,
      difficulty: q.difficulty,
      recent_accuracy_trend: profile.recent_accuracy_trend,
      qtype: q.qtype,
      marks: q.marks,
    });
    const unexploredBonus = (tInfo?.attempts || 0) < 3 ? 0.08 : 0;
    const retryBoost = isRetryWrong ? 0.28 : 0;
    const repeatPenalty = isAlreadyCorrect ? -0.35 : 0;
    const priority =
      0.52 * (1 - tAcc) +
      0.28 * (1 - Math.min(1, Math.abs(pred.predicted_success_prob - targetProb) / 0.55)) +
      unexploredBonus +
      retryBoost +
      repeatPenalty;

    let reason;
    if (isRetryWrong) {
      reason = `Revision: previously incorrect in ${q.subtopic || q.topic}`;
    } else if (!tInfo) {
      reason = `Insufficiently practiced topic (${q.difficulty} · experimental est. ${Math.round(pred.predicted_success_prob * 100)}%)`;
    } else if (tAcc < 0.65) {
      reason = `Weak topic focus (${Math.round(tAcc * 100)}% acc, ${tInfo.attempts} attempts)`;
    } else {
      reason = `Balanced ${q.difficulty} challenge (experimental est. ${Math.round(pred.predicted_success_prob * 100)}%)`;
    }

    return {
      question: q,
      prediction: {
        uid: q.uid,
        id: q._id.toString(),
        subject: q.subject,
        topic: q.topic,
        subtopic: q.subtopic,
        difficulty: q.difficulty,
        qtype: q.qtype,
        marks: q.marks,
        predicted_success_prob: pred.predicted_success_prob,
        lr_probability: pred.lr_probability,
        rf_probability: pred.rf_probability,
        readiness_band: pred.readiness_band,
        experimental: true,
        is_synthetic_model: true,
        prediction_label: "experimental_estimate",
        priority_score: Number(priority.toFixed(4)),
        is_retry_wrong: isRetryWrong,
        reason,
      },
    };
  });
  scored.sort((a, b) => b.prediction.priority_score - a.prediction.priority_score);

  const easyCap = Math.max(1, Math.ceil(count * 0.35));
  const medCap = Math.max(1, Math.ceil(count * 0.5));
  const hardCap = Math.max(1, Math.ceil(count * 0.35));
  const diffCaps = { Easy: easyCap, Medium: medCap, Hard: hardCap };
  const diffCounts = { Easy: 0, Medium: 0, Hard: 0 };
  const topicCounts = new Map();
  const maxPerTopic = Math.max(3, Math.ceil(count / 3));
  const chosen = [];
  const chosenUids = new Set();

  for (const item of scored) {
    const tKey = `${item.question.subject}::${item.question.subtopic || item.question.topic}`;
    const dKey = item.question.difficulty || "Medium";
    if ((topicCounts.get(tKey) || 0) < maxPerTopic && (diffCounts[dKey] || 0) < (diffCaps[dKey] || count)) {
      chosen.push(item);
      chosenUids.add(item.question.uid);
      topicCounts.set(tKey, (topicCounts.get(tKey) || 0) + 1);
      diffCounts[dKey] = (diffCounts[dKey] || 0) + 1;
    }
    if (chosen.length >= count) break;
  }
  if (chosen.length < count) {
    for (const item of scored) {
      if (chosenUids.has(item.question.uid)) continue;
      const tKey = `${item.question.subject}::${item.question.subtopic || item.question.topic}`;
      if ((topicCounts.get(tKey) || 0) < maxPerTopic) {
        chosen.push(item);
        chosenUids.add(item.question.uid);
        topicCounts.set(tKey, (topicCounts.get(tKey) || 0) + 1);
      }
      if (chosen.length >= count) break;
    }
  }
  if (chosen.length < count) {
    for (const item of scored) {
      if (!chosenUids.has(item.question.uid)) {
        chosen.push(item);
        chosenUids.add(item.question.uid);
      }
      if (chosen.length >= count) break;
    }
  }

  return { profile, items: chosen, fallback: true, experimental: true, isSyntheticModel: true };
}

const SEARCH_STOPWORDS = new Set([
  "what", "which", "where", "when", "who", "whom", "whose", "why", "how",
  "is", "are", "was", "were", "be", "been", "being", "am", "do", "does", "did",
  "can", "could", "will", "would", "shall", "should", "may", "might", "must",
  "the", "and", "for", "with", "from", "into", "onto", "upon", "about", "over",
  "under", "between", "among", "through", "during", "before", "after", "this",
  "that", "these", "those", "there", "here", "then", "than", "also", "only",
  "explain", "define", "definition", "meaning", "mean", "describe", "discuss",
  "compare", "difference", "differences", "example", "examples", "please",
  "give", "tell", "show", "help", "solve", "find", "calculate", "compute",
  "determine", "evaluate", "following", "statement", "statements", "correct",
  "incorrect", "true", "false", "gate", "cse", "question", "questions", "answer",
  "topic", "concept", "step", "steps", "method", "used", "use", "using", "make",
]);

const SHORT_DOMAIN_TOKENS = new Set([
  "lu", "dp", "os", "cn", "db", "er", "ip", "io", "tm", "np", "fk", "pk",
  "l1", "l2", "c", "p", "r",
]);

const DOMAIN_SYNONYMS = {
  lu: ["lu decomposition", "doolittle", "crout", "lower triangular", "upper triangular"],
  decomposition: ["lu decomposition", "lossless", "bcnf", "3nf", "factorization"],
  doolittle: ["lu decomposition", "crout"],
  crout: ["lu decomposition", "doolittle"],
  dp: ["dynamic programming", "memoization", "optimal substructure"],
  tlb: ["translation lookaside", "emat", "paging", "page table"],
  emat: ["effective memory access time", "tlb", "cache"],
  bcnf: ["boyce-codd", "3nf", "functional dependency", "normalization"],
  cfl: ["context-free", "pda", "pushdown", "chomsky"],
  cfg: ["context-free grammar", "ambiguous", "ll(1)"],
  mst: ["minimum spanning tree", "kruskal", "prim"],
  cidr: ["subnet", "subnetting", "ip addressing"],
  tcp: ["congestion", "slow start", "cwnd", "3-way"],
  pipeline: ["pipelining", "hazard", "forwarding", "cpi"],
  pipelining: ["pipeline", "hazard", "forwarding", "cpi"],
  deadlock: ["coffman", "banker", "circular wait"],
  paging: ["page table", "tlb", "virtual memory", "page fault"],
  hashing: ["hash", "linear probing", "chaining", "collision"],
};

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripHtmlClean(html) {
  return String(html || "")
    .replace(/<img[^>]*alt=["']([^"']+)["'][^>]*>/gi, (_, alt) => {
      const a = String(alt || "").trim().toLowerCase();
      if (!a || a === "formula" || a === "math" || a === "equation") return " (equation in linked question) ";
      return ` [${alt.trim()}] `;
    })
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;|&#x0*27;/gi, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Truncates plain/LaTeX text at a word/sentence boundary and avoids leaving unclosed $...$ spans.
 */
function smartTruncateMathSafe(text, maxLen = 400) {
  const s = String(text || "").replace(/\s+/g, " ").trim();
  if (s.length <= maxLen) return s;

  let cut = s.slice(0, maxLen);
  const lastSpace = cut.lastIndexOf(" ");
  if (lastSpace > Math.floor(maxLen * 0.6)) {
    cut = cut.slice(0, lastSpace);
  }

  // Ensure inline/display $ delimiters stay balanced so KaTeX never breaks
  const singleDollars = (cut.match(/(?<!\\)\$/g) || []).length;
  if (singleDollars % 2 === 1) {
    const lastDollar = cut.lastIndexOf("$");
    if (lastDollar > 0) {
      cut = cut.slice(0, lastDollar).trim();
    }
  }
  return `${cut.replace(/[,:;\\-]+$/, "").trim()}...`;
}

function extractExplanationParts(explanationHtml) {
  const raw = String(explanationHtml || "");
  const conceptMatch = raw.match(/Concept\s*(?:&amp;|&)\s*Key Idea<\/div>\s*([\s\S]*?)<\/div>/i);
  const stepsMatch = raw.match(/Step-by-Step Solution<\/div>\s*([\s\S]*?)<\/div>/i);
  const fullText = stripHtmlClean(raw);
  return {
    conceptText: conceptMatch ? stripHtmlClean(conceptMatch[1]) : "",
    stepsText: stepsMatch ? stripHtmlClean(stepsMatch[1]) : "",
    fullText,
  };
}

function tokenizeDomainQuery(query) {
  const rawTokens = String(query || "")
    .toLowerCase()
    .replace(/[^a-z0-9_+-]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const tokens = [];
  const seen = new Set();
  for (const t of rawTokens) {
    if (SEARCH_STOPWORDS.has(t)) continue;
    if (t.length < 3 && !SHORT_DOMAIN_TOKENS.has(t)) continue;
    if (!seen.has(t)) {
      seen.add(t);
      tokens.push(t);
    }
  }

  const phrases = [];
  for (let i = 0; i < tokens.length - 1; i++) {
    phrases.push(`${tokens[i]} ${tokens[i + 1]}`);
  }
  const expanded = new Set(tokens);
  for (const t of tokens) {
    for (const syn of DOMAIN_SYNONYMS[t] || []) {
      expanded.add(syn.toLowerCase());
    }
  }

  return { tokens, phrases, expanded: [...expanded] };
}

function buildTokenRegex(tok) {
  const esc = escapeRegex(tok);
  if (tok.length <= 3 && /^[a-z0-9]+$/i.test(tok)) {
    return new RegExp(`\\b${esc}\\b`, "i");
  }
  return new RegExp(esc, "i");
}

function searchStudyNotes(query, subject = null, limit = 2) {
  const { tokens, phrases, expanded } = tokenizeDomainQuery(query);
  if (!tokens.length && !subject) return [];

  const subjLower = (subject || "").trim().toLowerCase();
  const scored = [];
  for (const note of GATE_CS_STUDY_NOTES) {
    if (subjLower && note.subject.toLowerCase() !== subjLower) continue;
    const kwBlob = (note.keywords || []).join(" ").toLowerCase();
    const titleBlob = `${note.subject} ${note.topic} ${note.subtopic}`.toLowerCase();
    const fullBlob = `${titleBlob} ${kwBlob} ${note.concept || ""} ${note.text || ""}`.toLowerCase();

    let score = 0;
    for (const p of phrases) {
      if (titleBlob.includes(p)) score += 24;
      else if (kwBlob.includes(p)) score += 18;
      else if (fullBlob.includes(p)) score += 10;
    }

    let matchedCount = 0;
    for (const t of tokens) {
      const rx = buildTokenRegex(t);
      if (rx.test(titleBlob)) {
        score += 9;
        matchedCount += 1;
      } else if (rx.test(kwBlob)) {
        score += 7;
        matchedCount += 1;
      } else if (rx.test(fullBlob)) {
        score += 3;
        matchedCount += 1;
      }
    }

    for (const ex of expanded) {
      if (!tokens.includes(ex) && fullBlob.includes(ex)) {
        score += 2.5;
      }
    }

    if (tokens.length > 0 && matchedCount > 0) {
      score += (matchedCount / tokens.length) * 10;
    }
    if (subjLower && note.subject.toLowerCase() === subjLower && score === 0) {
      score += 1;
    }

    if (score > 0) {
      scored.push({
        ...note,
        similarity: Number(Math.min(0.98, Math.max(0.25, score / 28)).toFixed(4)),
        _score: score,
      });
    }
  }

  scored.sort((a, b) => b._score - a._score);
  if (scored.length > 1 && scored[0]._score >= 22) {
    const topSubj = scored[0].subject;
    const minScore = scored[0]._score * 0.55;
    const focused = scored.filter((item) => item.subject === topSubj || item._score >= minScore);
    return focused.slice(0, limit).map(({ _score, ...rest }) => rest);
  }
  return scored.slice(0, limit).map(({ _score, ...rest }) => rest);
}

function isConceptualDoubtQuery(question, questionUid = null) {
  if (questionUid) return false;
  const q = String(question || "").trim();
  const qLower = q.toLowerCase();
  const looksLikeExamItem =
    /\(\s*[a-d]\s*\)/i.test(q) ||
    /\boptions\s*:/i.test(q) ||
    /\bwhich (?:one )?of the following\b/i.test(qLower) ||
    /\[paste question/i.test(qLower);
  if (looksLikeExamItem) return false;

  return (
    /^(?:what\s+(?:is|are)|define|explain|how\s+(?:does|do|is|are)|why\s+(?:is|are|do|does)|compare|difference\s+between|overview\s+of|tell\s+me\s+about)\b/i.test(
      qLower
    ) ||
    (q.length <= 80 && !/\?.*\b(?:a|b|c|d)\b/i.test(qLower) && !/\bfind\s+the\s+value\b/i.test(qLower))
  );
}

export async function semanticQuestionSearch({ query, topK = 8, subject = null, stream = "CS", excludeUids = [] }) {
  const activeStream = "CS";
  const config = await getActiveSyllabusConfig(activeStream);
  const disabledSubjects = new Set((config.subjects || []).filter((s) => !s.enabled).map((s) => s.name));
  const disabledSubtopics = new Set();
  for (const s of config.subjects || []) {
    for (const t of s.topics || []) {
      for (const sb of t.subtopics || []) {
        if (!s.enabled || !t.enabled || !sb.enabled) disabledSubtopics.add(sb.name);
      }
    }
  }
  const inSyllabusClauses = getInSyllabusMongoConditions(config);
  const excludedSet = new Set(excludeUids || []);

  try {
    const res = await callMlService(
      "/semantic-search",
      "POST",
      {
        query,
        top_k: Math.min(30, topK * 2),
        subject: subject || null,
        stream: activeStream,
        only_questions: true,
        exclude_uids: [...excludedSet].slice(0, 300),
      },
      6000
    );
    const filtered = dedupeQuestionResults(
      (res.results || []).filter(
        (r) =>
          !excludedSet.has(r.uid) &&
          !disabledSubjects.has(r.subject) &&
          !disabledSubtopics.has(r.subtopic) &&
          isQuestionEligibleForCs2027(r)
      )
    ).slice(0, topK);
    const maxSim = filtered.length ? Math.max(...filtered.map((r) => Number(r.similarity || 0))) : 0;
    return {
      results: filtered,
      embeddingBackend: res.embedding_backend || "sentence-transformers",
      lowConfidence: filtered.length === 0 || maxSim < 0.14,
      fallback: false,
    };
  } catch {
    // Word-boundary + phrase-ranked MongoDB hybrid search fallback when Python ML service is unavailable
    const { tokens, phrases, expanded } = tokenizeDomainQuery(query);
    if (!tokens.length && !subject) {
      return { results: [], embeddingBackend: "mongodb-hybrid-fallback", lowConfidence: true, fallback: true };
    }

    const filter = {
      isValidated: true,
      streams: activeStream,
      csSyllabusEligible: { $ne: false },
      ...(excludedSet.size ? { uid: { $nin: [...excludedSet] } } : {}),
      ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
    };
    if (subject) filter.subject = subject;

    const regexPatterns = [];
    for (const t of tokens.slice(0, 8)) {
      const esc = escapeRegex(t);
      regexPatterns.push(t.length <= 3 && /^[a-z0-9]+$/i.test(t) ? `\\b${esc}\\b` : esc);
    }
    for (const p of phrases.slice(0, 4)) {
      regexPatterns.push(escapeRegex(p));
    }

    if (regexPatterns.length > 0) {
      const combinedRx = regexPatterns.join("|");
      filter.$or = [
        { subtopic: { $regex: combinedRx, $options: "i" } },
        { topic: { $regex: combinedRx, $options: "i" } },
        { subject: { $regex: combinedRx, $options: "i" } },
        { stemHtml: { $regex: combinedRx, $options: "i" } },
        { explanationHtml: { $regex: combinedRx, $options: "i" } },
      ];
    }

    const docs = await Question.find(filter)
      .limit(120)
      .select("uid sourceType subject topic subtopic year qtype marks difficulty stemHtml answerKey explanationHtml")
      .lean();

    const tokenRxs = tokens.map((t) => ({ tok: t, rx: buildTokenRegex(t) }));
    const scoredDocs = [];

    for (const d of docs) {
      if (!isQuestionEligibleForCs2027(d)) continue;
      const stemPlain = stripHtmlClean(d.stemHtml);
      const { conceptText, stepsText, fullText: expPlain } = extractExplanationParts(d.explanationHtml);
      const subtopicLow = (d.subtopic || "").toLowerCase();
      const topicLow = (d.topic || "").toLowerCase();
      const subjectLow = (d.subject || "").toLowerCase();
      const stemLow = stemPlain.toLowerCase();
      const expLow = expPlain.toLowerCase();

      let score = 0;
      let matchedTokens = 0;

      for (const p of phrases) {
        if (subtopicLow.includes(p)) score += 22;
        else if (topicLow.includes(p)) score += 16;
        if (stemLow.includes(p)) score += 12;
        if (expLow.includes(p)) score += 7;
      }

      for (const { rx } of tokenRxs) {
        let hitHere = false;
        if (rx.test(subtopicLow)) {
          score += 7;
          hitHere = true;
        }
        if (rx.test(topicLow)) {
          score += 5;
          hitHere = true;
        }
        if (rx.test(subjectLow)) {
          score += 3;
          hitHere = true;
        }
        if (rx.test(stemLow)) {
          score += 3;
          hitHere = true;
        }
        if (rx.test(expLow)) {
          score += 1.5;
          hitHere = true;
        }
        if (hitHere) matchedTokens += 1;
      }

      for (const ex of expanded) {
        if (!tokens.includes(ex)) {
          if (subtopicLow.includes(ex) || topicLow.includes(ex)) score += 4;
          else if (stemLow.includes(ex) || expLow.includes(ex)) score += 1.5;
        }
      }

      if (tokens.length > 0 && matchedTokens > 0) {
        score += (matchedTokens / tokens.length) * 8;
      } else if (subject && score === 0) {
        score += 1;
      }

      if (score > 0) {
        scoredDocs.push({
          uid: d.uid,
          kind: "question",
          source_type: d.sourceType,
          subject: d.subject,
          topic: d.topic,
          subtopic: d.subtopic,
          year: d.year,
          qtype: d.qtype,
          marks: d.marks,
          difficulty: d.difficulty,
          stem_text: smartTruncateMathSafe(stemPlain, 380),
          answer_key: d.answerKey,
          concept_text: smartTruncateMathSafe(conceptText, 480),
          steps_text: smartTruncateMathSafe(stepsText, 520),
          explanation_text: smartTruncateMathSafe(expPlain, 480),
          source_classification:
            d.sourceType === "PYQ" && d.year
              ? "VERIFIED_OFFICIAL_PYQ"
              : d.sourceType === "MANUAL_VERIFIED" || d.sourceType === "CURATED"
              ? "VERIFIED_CURATED_PRACTICE"
              : "VERIFIED_QUESTION_BANK",
          similarity: Number(Math.min(0.97, Math.max(0.15, score / 28)).toFixed(4)),
          _score: score,
        });
      }
    }

    scoredDocs.sort((a, b) => b._score - a._score || (b.year || 0) - (a.year || 0));
    let finalDocs = scoredDocs;
    if (scoredDocs.length > 1 && scoredDocs[0]._score >= 22) {
      const minKeep = Math.max(scoredDocs[0]._score * 0.45, 9.8);
      finalDocs = scoredDocs.filter((doc) => doc._score >= minKeep);
    }

    const deduped = dedupeQuestionResults(finalDocs.map(({ _score, ...rest }) => rest)).slice(0, topK);
    const maxSim = deduped.length ? Math.max(...deduped.map((r) => Number(r.similarity || 0))) : 0;
    return {
      results: deduped,
      embeddingBackend: "mongodb-hybrid-fallback",
      lowConfidence: deduped.length === 0 || maxSim < 0.22,
      fallback: true,
    };
  }
}

export async function buildStudentTutorContext(userId, stream = "CS") {
  const [profile, recentAttempts] = await Promise.all([
    buildStudentMlProfile(userId),
    TestAttempt.find({
      userId,
      status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
    })
      .sort({ submittedAt: -1, createdAt: -1 })
      .limit(5)
      .lean(),
  ]);

  const weakTopics = [...(profile.topic_performance || [])]
    .filter((t) => (t.attempts || 0) > 0 && (t.accuracy < 70 || t.incorrect > 0))
    .sort((a, b) => a.accuracy - b.accuracy || b.incorrect - a.incorrect)
    .slice(0, 4);

  const completedTopics = [...(profile.topic_performance || [])]
    .filter((t) => t.accuracy >= 70 && (t.attempts || 0) >= 2)
    .sort((a, b) => b.accuracy - a.accuracy)
    .slice(0, 6)
    .map((t) => t.topic);

  const recentMistakes = [];
  const wrongQIds = [];
  for (const att of recentAttempts) {
    for (const r of att.detailedResults || []) {
      if (r.isAttempted && !r.isCorrect && wrongQIds.length < 5) {
        wrongQIds.push({ qid: r.questionId, userAnswer: r.userAnswerDisplay, correctAnswer: r.correctAnswerDisplay });
      }
    }
  }
  if (wrongQIds.length > 0) {
    const qDocs = await Question.find({ _id: { $in: wrongQIds.map((w) => w.qid) } })
      .select("uid subject topic subtopic year sourceType")
      .lean();
    const qMap = new Map(qDocs.map((q) => [q._id.toString(), q]));
    for (const w of wrongQIds) {
      const q = qMap.get(w.qid.toString());
      if (q) {
        recentMistakes.push({
          uid: q.uid,
          subject: q.subject,
          subtopic: q.subtopic || q.topic,
          userAnswer: w.userAnswer,
          correctAnswer: w.correctAnswer,
        });
      }
    }
  }

  const mockTests = recentAttempts.filter((a) => a.mode === "FULL_MOCK" || a.mode === "PYQ_PAPER");
  return {
    stream,
    overall_accuracy: Number((profile.prev_accuracy * 100).toFixed(1)),
    mock_tests_count: mockTests.length,
    weak_topics: weakTopics,
    completed_topics: completedTopics,
    recent_mistakes: recentMistakes,
  };
}

const EXPRESS_MISCONCEPTION_RULES = [
  {
    keys: ["cfl", "context-free", "intersection", "complement"],
    msg: "CFL Closure Trap: Context-Free Languages are NOT closed under intersection or complementation (only union, concatenation, Kleene star, reversal, and intersection with Regular languages).",
  },
  {
    keys: ["a*", "admissible", "consistent", "graph"],
    msg: "A* Search Trap: Admissibility guarantees optimality in Tree Search; Graph Search with a closed set requires Consistency (monotonicity).",
  },
  {
    keys: ["bcnf", "3nf", "dependency", "lossless"],
    msg: "Normalization Trap: 3NF always preserves both lossless join and dependencies; BCNF guarantees lossless join but may lose dependency preservation.",
  },
  {
    keys: ["dijkstra", "negative"],
    msg: "Dijkstra Negative Weight Trap: Dijkstra fails on negative edges because greedy node finalization assumes non-decreasing paths; use Bellman-Ford.",
  },
  {
    keys: ["ridge", "lasso", "l2", "sparsity"],
    msg: "Regularization Trap: L2 (Ridge) shrinks weights toward zero smoothly; L1 (Lasso) induces exact zero sparsity.",
  },
  {
    keys: ["tlb", "level", "page table", "emat"],
    msg: "Multi-Level Paging Trap: A k-level page table TLB miss costs TLB + (k + 1) * Mem accesses (k page lookups + 1 data access).",
  },
  {
    keys: ["msq", "partial"],
    msg: "GATE MSQ Rule: Zero partial credit is awarded in MSQs—all and only correct options must be selected.",
  },
  {
    keys: ["lu", "doolittle", "crout", "decomposition"],
    msg: "LU Convention Trap: Doolittle sets Lᵢᵢ = 1, whereas Crout sets Uᵢᵢ = 1. Always check which triangular matrix has unit diagonal first.",
  },
];

async function tryNodeLlmTutor({ question, subject, topic, mode, userWrongAnswer, studentContext, contextBlocks }) {
  const groqKey = (process.env.GROQ_API_KEY || "").trim();
  const openaiKey = (process.env.OPENAI_API_KEY || "").trim();
  if (!groqKey && !openaiKey) return null;

  const isGroq = Boolean(groqKey);
  const url = isGroq
    ? "https://api.groq.com/openai/v1/chat/completions"
    : "https://api.openai.com/v1/chat/completions";
  const apiKey = isGroq ? groqKey : openaiKey;
  const model = isGroq
    ? process.env.GROQ_MODEL || "llama-3.3-70b-versatile"
    : process.env.OPENAI_MODEL || "gpt-4o-mini";

  const systemPrompt =
    "You are GATEPrep Tutor — an expert GATE CSE coach (CS focus). " +
    "Use clear, simple language, short paragraphs, and LaTeX ($...$ / $$...$$).\n" +
    "Always structure answers in 5 sections:\n" +
    "#### 1. Concept & Key Idea\n" +
    "#### 2. Step-by-step Solution\n" +
    "#### 3. Why Other Options Are Wrong (or Key Variants & Rules for conceptual doubts)\n" +
    "#### 4. Common Trap / Shortcut\n" +
    "#### 5. Final Answer\n" +
    "Never fabricate official GATE PYQs or invent PYQ years/UIDs; cite ONLY retrieved UIDs.\n" +
    `Mode: ${mode}`;

  const userPrompt =
    `Student Query: ${question}\n` +
    `Subject/Topic: ${subject || "Any"} / ${topic || "Any"}\n` +
    `Wrong Answer: ${userWrongAnswer || "None"}\n` +
    `Weak Topics: ${(studentContext?.weak_topics || []).map((w) => w.topic).join(", ") || "None"}\n\n` +
    `Verified Grounding Context:\n${contextBlocks.join("\n\n")}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt },
        ],
        temperature: 0.25,
        max_tokens: 900,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    const content = data?.choices?.[0]?.message?.content?.trim();
    if (!content) return null;
    return { answer: content, provider: isGroq ? "groq" : "openai", model };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function detectExpressMisconceptions(question, wrongAnswer) {
  const blob = `${question} ${wrongAnswer || ""}`.toLowerCase();
  const hits = [];
  for (const r of EXPRESS_MISCONCEPTION_RULES) {
    if (r.keys.filter((k) => blob.includes(k)).length >= 2) hits.push(r.msg);
  }
  return hits.slice(0, 3);
}

export async function askAiTutor({
  userId = null,
  question,
  subject = null,
  topic = null,
  topK = 5,
  mode = "explain",
  stream = "CS",
  questionUid = null,
  userWrongAnswer = null,
  excludeUids = [],
}) {
  const studentContext = userId ? await buildStudentTutorContext(userId, stream).catch(() => ({ stream })) : { stream };

  // If referencing a specific bank question (e.g. from ResultReviewPage), fetch it directly so grounding is 100% exact
  let pinnedQuestion = null;
  if (questionUid) {
    pinnedQuestion = await Question.findOne({ uid: questionUid })
      .select("uid sourceType subject topic subtopic year qtype marks difficulty stemHtml options answerKey explanationHtml")
      .lean();
  }

  // For practice_question mode, draw an actual verified practice/PYQ from the student's topic & stream first
  let practiceQuestion = null;
  if (mode === "practice_question") {
    const config = await getActiveSyllabusConfig(stream);
    const inSyllabusClauses = getInSyllabusMongoConditions(config);
    const pFilter = {
      isValidated: true,
      streams: stream,
      ...(excludeUids.length ? { uid: { $nin: excludeUids } } : {}),
      ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
    };
    if (subject) pFilter.subject = subject;
    if (topic) pFilter.$or = [{ topic: new RegExp(topic, "i") }, { subtopic: new RegExp(topic, "i") }];
    const pool = await Question.find(pFilter).limit(20).lean();
    if (pool.length > 0) {
      const picked = pool[Math.floor(Math.random() * pool.length)];
      practiceQuestion = {
        uid: picked.uid,
        sourceType: picked.sourceType,
        isOfficialPyq: picked.sourceType === "PYQ",
        year: picked.year,
        subject: picked.subject,
        topic: picked.topic,
        subtopic: picked.subtopic,
        qtype: picked.qtype,
        marks: picked.marks,
        difficulty: picked.difficulty,
        stemHtml: picked.stemHtml,
        options: picked.options,
        answerKey: picked.answerKey,
        explanationHtml: picked.explanationHtml,
      };
    }
  }

  const enrichedQuery = pinnedQuestion
    ? `${pinnedQuestion.subject} ${pinnedQuestion.subtopic} ${pinnedQuestion.stemHtml.replace(/<[^>]+>/g, " ").slice(0, 260)} | Student doubt: ${question}`
    : question;

  try {
    const res = await callMlService(
      "/tutor/ask",
      "POST",
      {
        question: enrichedQuery,
        subject: subject || pinnedQuestion?.subject || null,
        topic: topic || pinnedQuestion?.subtopic || null,
        top_k: topK,
        mode,
        stream,
        student_context: studentContext,
        user_wrong_answer: userWrongAnswer || null,
        exclude_uids: excludeUids.slice(0, 300),
      },
      25000
    );
    return {
      ...res,
      student_context: studentContext,
      practice_question: practiceQuestion,
      fallback: false,
    };
  } catch {
    const searchQuery = [subject || pinnedQuestion?.subject || "", topic || pinnedQuestion?.subtopic || "", question]
      .filter(Boolean)
      .join(" ");

    const [matchedNotes, searchRes] = await Promise.all([
      Promise.resolve(searchStudyNotes(searchQuery, subject || pinnedQuestion?.subject || null, 2)),
      semanticQuestionSearch({
        query: searchQuery,
        topK,
        subject: subject || pinnedQuestion?.subject || null,
        stream,
        excludeUids,
      }),
    ]);

    const { results, embeddingBackend } = searchRes;

    const topNote = matchedNotes[0] || null;
    const filteredQuestions =
      topNote && Number(topNote.similarity || 0) >= 0.78 && !subject
        ? results.filter((r) => r.subject === topNote.subject || Number(r.similarity || 0) >= 0.75)
        : results;
    const effectiveQuestions = filteredQuestions.length > 0 ? filteredQuestions : results;

    const mergedQuestions = pinnedQuestion
      ? [
          {
            uid: pinnedQuestion.uid,
            kind: "question",
            source_type: pinnedQuestion.sourceType,
            subject: pinnedQuestion.subject,
            topic: pinnedQuestion.topic,
            subtopic: pinnedQuestion.subtopic,
            year: pinnedQuestion.year,
            qtype: pinnedQuestion.qtype,
            marks: pinnedQuestion.marks,
            stem_text: smartTruncateMathSafe(stripHtmlClean(pinnedQuestion.stemHtml), 380),
            answer_key: pinnedQuestion.answerKey,
            ...(() => {
              const parts = extractExplanationParts(pinnedQuestion.explanationHtml);
              return {
                concept_text: smartTruncateMathSafe(parts.conceptText, 480),
                steps_text: smartTruncateMathSafe(parts.stepsText, 520),
                explanation_text: smartTruncateMathSafe(parts.fullText, 500),
              };
            })(),
            similarity: 1.0,
          },
          ...effectiveQuestions.filter((r) => r.uid !== pinnedQuestion.uid),
        ].slice(0, topK)
      : effectiveQuestions;

    const mergedResults = [...matchedNotes, ...mergedQuestions].slice(0, topK + 2);

    const isSprintReq = /7-day|7 day|study plan|micro-drill/i.test(question);
    const topMatchScore = Math.max(
      ...mergedResults.map((r) => Number(r.similarity || 0)),
      0
    );

    if (!subject && !pinnedQuestion && !isSprintReq && (mergedResults.length === 0 || topMatchScore < 0.25)) {
      return {
        answer:
          "### Clarification Needed — Low Retrieval Confidence\n\n" +
          "I could not find a sufficiently reliable **GATE 2027 CSE (CS)** syllabus note, study concept, or verified PYQ " +
          `matching your query (highest match score: \`${Math.round(topMatchScore * 100)}%\`).\n\n` +
          "Please clarify the **subject and concept** (e.g., **LU Decomposition, Eigenvalues, BCNF, Deadlocks, TLB EMAT, Pipelining, Dijkstra, Context-Free Languages, or TCP Congestion Control**) or paste the complete problem statement.",
        provider: "relevance_guard",
        model: "domain-scope-check",
        embedding_backend: embeddingBackend,
        explanation_origin: "low_confidence_guard",
        low_confidence: true,
        confidence_score: Number(topMatchScore.toFixed(4)),
        mode,
        hints: [],
        misconceptions: [],
        recommended_topics: [],
        student_context: studentContext,
        practice_question: practiceQuestion,
        retrieved_context: [],
        fallback: true,
      };
    }

    const misconceptions = detectExpressMisconceptions(question, userWrongAnswer);
    if (userWrongAnswer && mergedQuestions[0] && String(mergedQuestions[0].answer_key).toUpperCase() !== userWrongAnswer.toUpperCase()) {
      misconceptions.push(
        `Your choice \`${userWrongAnswer}\` does not match the verified key \`${mergedQuestions[0].answer_key}\` for \`${mergedQuestions[0].uid}\`—check boundary conditions or option-by-option constraints below.`
      );
    }

    const topQ = mergedQuestions[0] || null;

    const hints = [
      topNote
        ? `Hint 1 (Concept & Formula): ${topNote.concept || topNote.text.split(". ")[0]}`
        : topQ
        ? `Hint 1 (Concept & Formula): Focus on **${topQ.subject} -> ${topQ.subtopic}**. Write down the governing definition or invariant before plugging numbers.`
        : "Hint 1: Identify the exact GATE CSE subject formula and constraints before evaluating options.",
      topQ?.concept_text
        ? `Hint 2 (Method Clue): ${smartTruncateMathSafe(topQ.concept_text, 220)}`
        : topQ?.explanation_text
        ? `Hint 2 (First Step): ${smartTruncateMathSafe(topQ.explanation_text.split(".")[0], 200)}.`
        : "Hint 2: Test a minimal $2\\times 2$ or $n=1$ case to verify invariants.",
    ];

    const recommendedTopics = (studentContext.weak_topics || []).slice(0, 3).map((wt) => ({
      subject: wt.subject,
      topic: wt.topic,
      reason: `Weak area (${wt.accuracy}% accuracy, ${wt.incorrect} wrong)`,
    }));
    if (topQ && recommendedTopics.length < 3) {
      recommendedTopics.push({
        subject: topQ.subject,
        topic: topQ.subtopic || topQ.topic,
        reason: "Direct PYQ drill for this topic",
      });
    }

    const isConceptDoubt = isConceptualDoubtQuery(question, questionUid);
    const contextBlocks = mergedResults.slice(0, 5).map((item, idx) =>
      item.kind === "study_note"
        ? `[Verified Note ${idx + 1} | ${item.subject} / ${item.subtopic}]: ${item.concept || item.text}\nSteps: ${item.steps || ""}`
        : `[Verified Question ${item.uid} | ${item.subject} -> ${item.subtopic}]: ${item.stem_text}\nAnswer: ${item.answer_key}\nExplanation: ${item.explanation_text}`
    );

    const llmRes = await tryNodeLlmTutor({
      question,
      subject: subject || topNote?.subject || topQ?.subject || null,
      topic: topic || topNote?.subtopic || topQ?.subtopic || null,
      mode,
      userWrongAnswer,
      studentContext,
      contextBlocks,
    });

    let answerText;
    let usedProvider = "express_rag";
    let usedModel = "grounded-faculty-rag";

    if (llmRes?.answer) {
      answerText = llmRes.answer;
      usedProvider = llmRes.provider;
      usedModel = llmRes.model;
    } else if (mode === "hint_first") {
      answerText =
        `### Guided Faculty Hints (Attempt Before Full Solution)\n\n` +
        hints.map((h) => `- **${h}**`).join("\n") +
        `\n\n*Try solving using these two hints first, then switch to **Full Faculty Explanation** to verify your solution and option analysis.*`;
    } else if (mode === "practice_question" && practiceQuestion) {
      const srcTag = practiceQuestion.isOfficialPyq
        ? `Official GATE ${practiceQuestion.year} PYQ (${practiceQuestion.uid})`
        : `Verified Practice Question — Non-PYQ (${practiceQuestion.uid})`;
      answerText =
        `### Topic Practice Challenge (${practiceQuestion.subject} · ${practiceQuestion.subtopic})\n\n` +
        `**Source:** ${srcTag} · **Type:** ${practiceQuestion.qtype} (${practiceQuestion.marks}M)\n\n` +
        `Solve the interactive question card below, then reveal the verified answer and step-by-step explanation!`;
    } else {
      const focusSubject = subject || topNote?.subject || topQ?.subject || "GATE CSE";
      const focusTopic = topNote?.subtopic || topQ?.subtopic || topQ?.topic || "Core Concept";
      const miscSection = misconceptions.length
        ? `#### Misconception Check\n${misconceptions.map((m) => `- ${m}`).join("\n")}\n\n`
        : "";

      if (isConceptDoubt && topNote) {
        const refList = mergedQuestions
          .slice(0, 3)
          .map((r) => {
            const badge = r.year ? `Official GATE ${r.year} PYQ` : "Verified Practice";
            return `- **\`${r.uid}\` (${badge} · ${r.subtopic || r.topic}):** ${smartTruncateMathSafe(r.stem_text, 180)} *(Key: \`${r.answer_key}\`)*`;
          })
          .join("\n");

        answerText =
          `### GATEPrep Tutor — ${focusSubject}: ${focusTopic}\n\n` +
          miscSection +
          `#### 1. Concept & Key Idea\n${topNote.concept}\n\n` +
          `#### 2. Step-by-Step Method & Worked Example\n${topNote.steps}\n\n` +
          `#### 3. Key Variants, Rules & Complexity\n${topNote.variants || topNote.text}\n\n` +
          `#### 4. Common Trap / Shortcut\n- ${topNote.trap}\n\n` +
          `#### 5. Final Takeaway & Practice Anchor\n` +
          `Master the core invariant for **${focusTopic}** above and immediately test yourself on the verified GATE CSE questions matched in the Sources panel` +
          (refList ? `:\n${refList}` : ".");
      } else {
        const conceptBody =
          topNote?.concept ||
          topQ?.concept_text ||
          (topQ ? `This problem tests **${topQ.subject} -> ${topQ.subtopic || topQ.topic}**.` : "Identify the governing theorem and constraints first.");
        const stepsBody =
          topQ?.steps_text ||
          topQ?.explanation_text ||
          topNote?.steps ||
          "Apply the relevant GATE CSE formula step-by-step and verify edge cases.";
        const citations = mergedQuestions
          .slice(0, 3)
          .map((r, i) => {
            const badge =
              r.source_type === "MANUAL_VERIFIED"
                ? "Verified Practice (Non-PYQ)"
                : r.year
                ? `Official GATE ${r.year} PYQ`
                : "Official GATE PYQ";
            return (
              `**Reference ${i + 1} (\`${r.uid}\` · ${badge} · ${r.topic} / ${r.subtopic}):**\n` +
              `- **Problem:** ${smartTruncateMathSafe(r.stem_text, 240)}\n` +
              `- **Verified Answer:** \`${r.answer_key}\`\n` +
              `- **Solution Note:** ${smartTruncateMathSafe(r.concept_text || r.explanation_text, 340)}`
            );
          })
          .join("\n\n");

        answerText =
          `### GATEPrep Tutor — Structured GATE CSE Breakdown (${focusSubject})\n\n` +
          miscSection +
          `#### 1. Concept & Key Idea\n${conceptBody}\n\n` +
          `#### 2. Step-by-Step Solution\n${stepsBody}\n\n` +
          `#### 3. Why Other Options Are Wrong\n` +
          (topQ?.qtype === "MCQ" || topQ?.qtype === "MSQ"
            ? `Check each option against the invariants in Step 2—distractors typically violate boundary conditions, strict inequalities, or closure assumptions.`
            : `For NAT or open questions, verify sign, unit diagonal conventions, and boundary constraints ($n=0, 1$).`) +
          `\n\n#### 4. Common Trap / Shortcut\n- ${topNote?.trap || misconceptions[0] || "Double-check edge cases and conventions before finalizing."}\n\n` +
          `#### 5. Final Answer\n` +
          (isConceptDoubt
            ? `Use the verified derivation above and practice the matched **${focusTopic}** references below.`
            : topQ
            ? `**\`${topQ.answer_key}\`** *(verified key for \`${topQ.uid}\`)*`
            : "Review the verified references below.") +
          (citations ? `\n\n#### Verified GATE CSE References\n\n${citations}` : "");
      }
    }

    return {
      answer: answerText,
      provider: usedProvider,
      model: usedModel,
      embedding_backend: embeddingBackend,
      explanation_origin:
        usedProvider === "groq" || usedProvider === "openai"
          ? "ai_generated_from_verified_context"
          : "grounded_verified_template",
      low_confidence: false,
      confidence_score: Number(topMatchScore.toFixed(4)),
      mode,
      hints,
      misconceptions,
      recommended_topics: recommendedTopics,
      student_context: studentContext,
      practice_question: practiceQuestion,
      retrieved_context: mergedResults,
      fallback: usedProvider === "express_rag",
    };
  }
}

async function buildFiveYearSubtopicCatalog(stream = "CS") {
  const config = await getActiveSyllabusConfig(stream);
  const inSyllabusClauses = getInSyllabusMongoConditions(config);
  const rawPyqs = await Question.find({
    sourceType: "PYQ",
    isValidated: true,
    streams: stream,
    paperId: { $ne: "" },
    year: { $ne: null },
    ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
  })
    .select("uid paperId year subject topic subtopic marks")
    .lean();

  if (!rawPyqs.length) return [];

  const maxYear = Math.max(...rawPyqs.map((q) => q.year));
  const recent = rawPyqs.filter((q) => q.year >= maxYear - 4);
  const paperIds = new Set(recent.map((q) => q.paperId));
  const paperCount = Math.max(1, paperIds.size);

  const agg = new Map();
  for (const q of recent) {
    const key = `${q.subject}::${q.subtopic || q.topic}`;
    if (!agg.has(key)) {
      agg.set(key, {
        subject: q.subject,
        group_topic: q.topic || "",
        topic: q.subtopic || q.topic,
        subtopic: q.subtopic || q.topic,
        papers: new Set(),
        marks: 0,
      });
    }
    const cur = agg.get(key);
    cur.papers.add(q.paperId);
    cur.marks += q.marks || 0;
    if (!cur.samples) cur.samples = [];
    if (cur.samples.length < 3 && q.uid) {
      cur.samples.push({ uid: q.uid, year: q.year, marks: q.marks });
    }
  }

  return [...agg.values()]
    .map((d) => ({
      subject: d.subject,
      group_topic: d.group_topic,
      topic: d.topic,
      subtopic: d.subtopic,
      avg_marks: Number((d.marks / paperCount).toFixed(2)),
      appearance_pct: Number(((d.papers.size / paperCount) * 100).toFixed(1)),
      sample_questions: d.samples || [],
    }))
    .sort((a, b) => b.avg_marks * b.appearance_pct - a.avg_marks * a.appearance_pct);
}

export async function generateStudyPlanFromMl({
  userId,
  stream = "CS",
  days = 14,
  dailyMinutes = 90,
  studyDaysPerWeek = 7,
  prioritySubjects = [],
  subjectConfidence = {},
  strategy = "auto",
}) {
  const validStream = "CS";
  const [profile, highYieldCatalog, syllabusData, mistakeData] = await Promise.all([
    buildStudentMlProfile(userId),
    buildFiveYearSubtopicCatalog(validStream).catch(() => []),
    computeStudentSyllabusProgress(userId, validStream).catch(() => null),
    getMistakeNotebookData(userId, { stream: validStream, status: "unresolved" }).catch(() => null),
  ]);

  const syllabusStatusMap = {};
  for (const s of syllabusData?.subjects || []) {
    for (const t of s.topics || []) {
      for (const sb of t.subtopics || []) {
        syllabusStatusMap[sb.subtopic.toLowerCase()] = sb.status;
        syllabusStatusMap[`${s.subject}::${sb.subtopic}`.toLowerCase()] = sb.status;
      }
    }
  }

  const mistakeCountMap = {};
  for (const mt of mistakeData?.stats?.byTopic || []) {
    const tName = (mt.topic || "").toLowerCase();
    if (tName) mistakeCountMap[tName] = (mistakeCountMap[tName] || 0) + (mt.unresolved || mt.count || 0);
  }

  try {
    const res = await callMlService(
      "/study-plan",
      "POST",
      {
        topic_performance: profile.topic_performance,
        days,
        daily_minutes: dailyMinutes,
        study_days_per_week: studyDaysPerWeek,
        high_yield_catalog: highYieldCatalog,
        priority_subjects: prioritySubjects,
        subject_confidence: subjectConfidence,
        strategy,
        syllabus_status: syllabusStatusMap,
        mistake_counts: mistakeCountMap,
      },
      15000
    );
    return { ...res, fallback: false };
  } catch {
    const isPlanTopicEligible = (subj, tName) => {
      const sLow = String(subj || "").trim().toLowerCase();
      const tRaw = String(tName || "").trim();
      if (!sLow || !tRaw) return false;
      if (sLow.includes("legacy") || sLow.includes("out of gate")) return false;
      if (sLow === "engineering mathematics" && OUT_OF_SYLLABUS_LA_SUBTOPICS.has(tRaw)) return false;
      return true;
    };
    const confAccMap = {
      beginner: 30,
      weak: 30,
      moderate: 55,
      medium: 55,
      strong: 82,
      confident: 82,
    };
    const confMapLower = Object.fromEntries(
      Object.entries(subjectConfidence || {}).map(([k, v]) => [String(k).toLowerCase(), String(v || "moderate").toLowerCase()])
    );
    const prioSet = new Set(prioritySubjects.map((s) => String(s).toLowerCase()));
    const prioOrderMap = new Map(
      prioritySubjects.map((s, idx) => [String(s).toLowerCase(), idx])
    );
    const getPrioRank = (subj) => {
      const k = String(subj || "").toLowerCase();
      return prioOrderMap.has(k) ? prioOrderMap.get(k) : Number.POSITIVE_INFINITY;
    };
    const resolvedStrategy =
      !strategy || String(strategy).toLowerCase() === "auto"
        ? prioSet.size > 0
          ? "interest_first"
          : "max_marks"
        : String(strategy).toLowerCase();

    const getSylStatus = (subj, tName) =>
      syllabusStatusMap[`${subj}::${tName}`.toLowerCase()] ||
      syllabusStatusMap[String(tName || "").toLowerCase()] ||
      "Not Started";
    const getMistakeCount = (subj, tName) =>
      mistakeCountMap[`${subj}::${tName}`.toLowerCase()] ||
      mistakeCountMap[String(tName || "").toLowerCase()] ||
      0;

    const fallbackDefaults = [
      { subject: "General Aptitude", topic: "Quantitative Aptitude", accuracy: 55, avg_marks: 5.38, appearance_pct: 100 },
      { subject: "Compiler Design", topic: "Lexical analysis, parsing, syntax-directed translation", accuracy: 50, avg_marks: 4.12, appearance_pct: 100 },
      { subject: "Algorithms", topic: "Graph traversals, minimum spanning trees, shortest paths", accuracy: 52, avg_marks: 4.0, appearance_pct: 100 },
      { subject: "Operating System", topic: "Memory management and virtual memory", accuracy: 52, avg_marks: 3.25, appearance_pct: 100 },
      { subject: "Computer Organization and Architecture", topic: "Memory interfacing and hierarchy: performance, cache memory mapping", accuracy: 50, avg_marks: 3.5, appearance_pct: 87.5 },
      { subject: "Programming and Data Structures", topic: "Trees, binary search trees, binary heaps", accuracy: 55, avg_marks: 3.38, appearance_pct: 100 },
    ];
    const catalog = (highYieldCatalog.length ? highYieldCatalog : fallbackDefaults).filter((c) =>
      isPlanTopicEligible(c.subject, c.subtopic || c.topic)
    );
    const weightMap = new Map(catalog.map((c) => [(c.subtopic || c.topic || "").toLowerCase(), c]));
    const weakOnly = [];
    const seen = new Set();

    for (const t of profile.topic_performance || []) {
      if (!isPlanTopicEligible(t.subject, t.topic)) continue;
      const sylStat = getSylStatus(t.subject, t.topic);
      const mCnt = getMistakeCount(t.subject, t.topic);
      // Respect completed syllabus topics unless unresolved mistakes exist
      if (sylStat === "Completed" && mCnt === 0) continue;
      if (t.accuracy < 75 || (t.incorrect || 0) >= 2 || mCnt > 0 || sylStat === "Revision Required") {
        const w = weightMap.get((t.topic || "").toLowerCase());
        const avgM = w?.avg_marks || 1.8;
        const appPct = w?.appearance_pct || 70;
        const potential = Number((avgM * (appPct / 100) * Math.max(0.25, 1 - t.accuracy / 100)).toFixed(2));
        const key = `${t.subject}::${t.topic}`.toLowerCase();
        if (!seen.has(key)) {
          seen.add(key);
          weakOnly.push({
            ...t,
            attempted: true,
            syllabus_status: sylStat,
            mistake_count: mCnt,
            avg_marks: avgM,
            appearance_pct: appPct,
            potential_gain: potential,
            roi_score: potential + 0.9 * Math.min(mCnt, 4) + (sylStat === "Revision Required" ? 1.2 : 0),
          });
        }
      }
    }

    const strong = new Set(
      (profile.topic_performance || [])
        .filter((t) => t.accuracy >= 75 && (t.incorrect || 0) < 2)
        .map((t) => `${t.subject}::${t.topic}`.toLowerCase())
    );
    for (const c of catalog) {
      if (weakOnly.length >= (prioOrderMap.size > 0 ? 48 : 16)) break;
      const tName = c.subtopic || c.topic;
      const k = `${c.subject}::${tName}`.toLowerCase();
      const sylStat = getSylStatus(c.subject, tName);
      const mCnt = getMistakeCount(c.subject, tName);
      const confLvl = confMapLower[String(c.subject || "").toLowerCase()] || "moderate";
      // Respect completed syllabus & strong non-priority subjects
      if (sylStat === "Completed" && mCnt === 0) continue;
      if (
        (confLvl === "strong" || confLvl === "confident") &&
        !prioSet.has(String(c.subject || "").toLowerCase()) &&
        mCnt === 0 &&
        sylStat !== "Revision Required"
      ) {
        continue;
      }
      if (!seen.has(k) && (!strong.has(k) || mCnt > 0 || sylStat === "Revision Required")) {
        const weightPriorAcc = confAccMap[confLvl] ?? 54;
        const potential = Number(((c.avg_marks || 2.5) * ((c.appearance_pct || 85) / 100) * (1 - weightPriorAcc / 100)).toFixed(2));
        weakOnly.push({
          subject: c.subject,
          topic: tName,
          accuracy: null,
          attempted: false,
          syllabus_status: sylStat,
          mistake_count: mCnt,
          confidence: confLvl,
          avg_marks: c.avg_marks || 2.5,
          appearance_pct: c.appearance_pct || 85,
          potential_gain: potential,
          roi_score: potential + 0.9 * Math.min(mCnt, 4) + (sylStat === "Revision Required" ? 1.2 : 0),
        });
        seen.add(k);
      }
    }

    const targetCount = Math.max(
      3,
      Math.min(prioOrderMap.size > 0 ? 24 : 12, Math.floor((days * dailyMinutes * 0.78) / 110))
    );
    const weakTopics = weakOnly
      .sort((a, b) => {
        if (resolvedStrategy === "weakest_first") {
          const accA = a.accuracy ?? confAccMap[a.confidence] ?? 55;
          const accB = b.accuracy ?? confAccMap[b.confidence] ?? 55;
          if (accA !== accB) return accA - accB;
        } else if (resolvedStrategy === "interest_first") {
          const ra = getPrioRank(a.subject);
          const rb = getPrioRank(b.subject);
          if (ra !== rb) return ra - rb;
        }
        return (b.roi_score || b.potential_gain || 0) - (a.roi_score || a.potential_gain || 0);
      })
      .slice(0, targetCount);
    const today = new Date();
    const blockMins = Math.min(dailyMinutes, dailyMinutes >= 120 ? 45 : dailyMinutes >= 90 ? 40 : 35);
    const secondMins = Math.min(dailyMinutes - blockMins, 35);
    const SR_STAGES = [
      { key: "INITIAL", label: "Initial Learning & Guided PYQs", type: "CONCEPT_REVIEW", diff: "Easy", waitDays: 0 },
      { key: "DAY_1", label: "Day 1 Revision (Timed Drill)", type: "TIMED_DRILL", diff: "Medium", waitDays: 1 },
      { key: "DAY_3", label: "Day 3 Revision (Mixed PYQs)", type: "SPACED_REVISION", diff: "Medium", waitDays: 2 },
      { key: "DAY_7", label: "Day 7 Revision (Mixed PYQs)", type: "SPACED_REVISION", diff: "Hard", waitDays: 4 },
      { key: "DAY_15", label: "Day 15 Revision (Mixed PYQs)", type: "SPACED_REVISION", diff: "Hard", waitDays: 8 },
      { key: "DAY_30", label: "Day 30 Revision (Retention Check)", type: "SPACED_REVISION", diff: "Hard", waitDays: 15 },
    ];
    const topicProgress = weakTopics.map((t) => ({ topic: t, stageIdx: 0, nextDay: 1 }));
    const tasks = [];
    const buildTopicReason = (t, isRevision = false) => {
      const mCnt = mistakeCountMap[(t.topic || "").toLowerCase()] || 0;
      const mPart = mCnt ? `, ${mCnt} mistake(s)` : "";
      if (isRevision) return `Spaced repetition recall to lock formula retention${mPart}`;
      if (t.attempted && t.accuracy != null) return `Weak topic (${Math.round(t.accuracy)}% acc${mPart})`;
      return `Unattempted high-yield topic (~${t.avg_marks || 2.5}M avg in GATE${mPart})`;
    };
    const pickNextTask = (dayNum, usedTopics, preferRevision = false) => {
      const dueRevisions = topicProgress
        .filter((tp) => tp.stageIdx > 0 && tp.stageIdx < SR_STAGES.length && tp.nextDay <= dayNum && !usedTopics.has(tp.topic.topic))
        .sort((a, b) => {
          if (resolvedStrategy === "interest_first") {
            const ra = getPrioRank(a.topic.subject);
            const rb = getPrioRank(b.topic.subject);
            if (ra !== rb) return ra - rb;
          }
          return a.nextDay - b.nextDay || (b.topic.potential_gain || 0) - (a.topic.potential_gain || 0);
        });
      const unstarted = topicProgress
        .filter((tp) => tp.stageIdx === 0 && !usedTopics.has(tp.topic.topic));

      let chosen = null;
      if (preferRevision && dueRevisions.length > 0) chosen = dueRevisions[0];
      else if (!preferRevision && unstarted.length > 0) chosen = unstarted[0];
      else if (dueRevisions.length > 0) chosen = dueRevisions[0];
      else if (unstarted.length > 0) chosen = unstarted[0];
      else {
        const anyRev = topicProgress
          .filter((tp) => tp.stageIdx > 0 && !usedTopics.has(tp.topic.topic))
          .sort((a, b) => a.nextDay - b.nextDay)[0];
        chosen = anyRev || null;
      }
      if (!chosen) return null;
      const stIdx = Math.min(chosen.stageIdx, SR_STAGES.length - 1);
      const st = SR_STAGES[stIdx];
      usedTopics.add(chosen.topic.topic);
      const nextIdx = Math.min(stIdx + 1, SR_STAGES.length - 1);
      chosen.stageIdx = nextIdx;
      chosen.nextDay = dayNum + SR_STAGES[nextIdx].waitDays;
      return { tp: chosen, st, isRevision: stIdx > 0 };
    };
    for (let d = 1; d <= days; d++) {
      if (((d - 1) % 7) >= studyDaysPerWeek) continue;
      const dt = new Date(today.getTime() + (d - 1) * 86400000).toISOString().slice(0, 10);
      if (((d - 1) % 7) === studyDaysPerWeek - 1) {
        tasks.push({
          task_id: `day${d}_fallback_mock`,
          day: d,
          scheduled_date: dt,
          subject: "All Subjects",
          topic: "Cumulative Mock & Error-Log Audit",
          current_accuracy: null,
          avg_marks: Number(weakTopics.reduce((a, w) => a + (w.avg_marks || 0), 0).toFixed(1)),
          appearance_pct: 100,
          potential_gain: Number(weakTopics.reduce((a, w) => a + (w.potential_gain || 0), 0).toFixed(1)),
          activity_type: "MOCK_CHECKPOINT",
          revision_stage: "MOCK",
          title: `Day ${d} Checkpoint: Timed Mock & Error-Log Audit`,
          reason: "Scheduled mock checkpoint to benchmark speed, accuracy, and negative-marking control.",
          target_difficulty: "Medium",
          estimated_minutes: Math.min(90, dailyMinutes),
          recommended_questions: [],
          completed: false,
        });
        continue;
      }
      const usedToday = new Set();
      const firstPick = pickNextTask(d, usedToday, false);
      if (firstPick) {
        const t1 = firstPick.tp.topic;
        tasks.push({
          task_id: `day${d}_fallback_1`,
          day: d,
          scheduled_date: dt,
          subject: t1.subject,
          topic: t1.topic,
          current_accuracy: t1.accuracy,
          avg_marks: t1.avg_marks || 0,
          appearance_pct: t1.appearance_pct || 0,
          potential_gain: t1.potential_gain || 0,
          activity_type: firstPick.st.type,
          revision_stage: firstPick.st.key,
          title: `${t1.topic}: ${firstPick.st.label}`,
          reason: buildTopicReason(t1, firstPick.isRevision),
          mistake_count: mistakeCountMap[(t1.topic || "").toLowerCase()] || 0,
          target_difficulty: firstPick.st.diff,
          estimated_minutes: blockMins,
          recommended_questions: [],
          completed: false,
        });
      }
      if (secondMins >= 25 && weakTopics.length > 1) {
        const secondPick = pickNextTask(d, usedToday, true);
        if (secondPick) {
          const t2 = secondPick.tp.topic;
          tasks.push({
            task_id: `day${d}_fallback_2`,
            day: d,
            scheduled_date: dt,
            subject: t2.subject,
            topic: t2.topic,
            current_accuracy: t2.accuracy,
            avg_marks: t2.avg_marks || 0,
            appearance_pct: t2.appearance_pct || 0,
            potential_gain: t2.potential_gain || 0,
            activity_type: secondPick.st.type,
            revision_stage: secondPick.st.key,
            title: `${t2.topic}: ${secondPick.st.label}`,
            reason: buildTopicReason(t2, secondPick.isRevision),
            mistake_count: mistakeCountMap[(t2.topic || "").toLowerCase()] || 0,
            target_difficulty: secondPick.st.diff,
            estimated_minutes: secondMins,
            recommended_questions: [],
            completed: false,
          });
        }
      }
    }
    const dayTotals = new Map();
    const dayCounts = new Map();
    for (const t of tasks) {
      dayTotals.set(t.day, (dayTotals.get(t.day) || 0) + (t.estimated_minutes || 0));
      dayCounts.set(t.day, (dayCounts.get(t.day) || 0) + 1);
    }
    return {
      duration_days: days,
      daily_minutes: dailyMinutes,
      strategy_used: resolvedStrategy,
      priority_subjects: prioritySubjects,
      subject_confidence: subjectConfidence,
      weak_topics: weakTopics,
      estimated_marks_coverage: Number(weakTopics.reduce((a, w) => a + (w.avg_marks || 0), 0).toFixed(1)),
      expected_score_boost: Number(weakTopics.reduce((a, w) => a + (w.potential_gain || 0), 0).toFixed(1)),
      max_daily_minutes_scheduled: dayTotals.size ? Math.max(...dayTotals.values()) : 0,
      max_topics_per_day: dayCounts.size ? Math.max(...dayCounts.values()) : 0,
      roadmap_phases: [],
      total_tasks: tasks.length,
      tasks,
      fallback: true,
    };
  }
}

/**
 * Generates contextual, non-duplicate, non-generic personalized recommendations combining:
 * weak topics, recent/repeated mistakes, low coverage, syllabus status, attempted time, and mock performance.
 */
export async function buildPersonalizedRecommendations(userId, stream = "CS") {
  const [profile, syllabusData, mistakeData, recentMocks] = await Promise.all([
    buildStudentMlProfile(userId),
    computeStudentSyllabusProgress(userId, stream).catch(() => null),
    getMistakeNotebookData(userId, { stream, status: "unresolved" }).catch(() => null),
    TestAttempt.find({
      userId,
      mode: { $in: ["FULL_MOCK", "PYQ_PAPER"] },
      status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] },
    })
      .sort({ submittedAt: -1 })
      .limit(3)
      .select("summary.marksObtained summary.maxMarks summary.accuracy submittedAt title")
      .lean(),
  ]);

  const statusMap = new Map();
  const notStartedHighYield = [];
  for (const s of syllabusData?.subjects || []) {
    for (const t of s.topics || []) {
      for (const sb of t.subtopics || []) {
        const key = `${s.subject}::${sb.subtopic}`.toLowerCase();
        statusMap.set(key, sb.status);
        statusMap.set(String(sb.subtopic || "").toLowerCase(), sb.status);
        if (sb.status === "Not Started" && notStartedHighYield.length < 4) {
          notStartedHighYield.push({ subject: s.subject, topic: sb.subtopic });
        }
      }
    }
  }

  const actions = [];
  const seenKeys = new Set();
  const pushAction = (item) => {
    const key = `${item.category}::${item.subject}::${item.topic}`.toLowerCase();
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    actions.push(item);
  };

  // 1. Repeated / unresolved mistakes from Mistake Notebook
  const mistakeTopics = [...(mistakeData?.stats?.byTopic || [])]
    .filter((m) => (m.unresolved || m.count || 0) > 0)
    .sort((a, b) => (b.unresolved || b.count || 0) - (a.unresolved || a.count || 0));
  for (const m of mistakeTopics.slice(0, 2)) {
    const cnt = m.unresolved || m.count || 0;
    pushAction({
      category: "mistake_revision",
      priority: "HIGH",
      subject: m.subject || "GATE CSE",
      topic: m.topic || m.subtopic || "Core Concept",
      reason: `You have ${cnt} unresolved mistake${cnt > 1 ? "s" : ""} logged here in your Mistake Notebook.`,
      nextAction: `Open Mistake Notebook, review the error tags for ${m.topic || m.subtopic}, and re-attempt them in Practice Mode.`,
    });
  }

  // 2. Weak topics (with accuracy & sample count; skip Completed unless mistakes exist)
  const weakTopics = [...(profile.topic_performance || [])]
    .filter((t) => {
      const st = statusMap.get(`${t.subject}::${t.topic}`.toLowerCase()) || statusMap.get(String(t.topic || "").toLowerCase());
      if (st === "Completed" && (t.incorrect || 0) === 0) return false;
      return t.attempts >= 2 && t.accuracy < 65;
    })
    .sort((a, b) => a.accuracy - b.accuracy || b.incorrect - a.incorrect);
  for (const w of weakTopics.slice(0, 3)) {
    pushAction({
      category: "weak_topic",
      priority: "HIGH",
      subject: w.subject,
      topic: w.topic,
      reason: `Accuracy is ${w.accuracy}% across ${w.attempts} attempted questions (${w.incorrect} incorrect).`,
      nextAction: `Run a 10-question Easy-to-Medium adaptive drill on ${w.topic} and review step-by-step derivations.`,
    });
  }

  // 3. Pacing signal based strictly on attempted question response time
  if (profile.attempted_timing_count >= 5) {
    if (profile.avg_response_time > 140) {
      pushAction({
        category: "time_management",
        priority: "MEDIUM",
        subject: weakTopics[0]?.subject || "All CS Subjects",
        topic: weakTopics[0]?.topic || "Timed Solving Speed",
        reason: `Average time on attempted questions is ${profile.avg_response_time}s (above the 120s GATE pace target).`,
        nextAction: "Attempt a timed 15-question drill aiming for under 110 seconds per 1-mark MCQ.",
      });
    } else if (profile.avg_response_time < 22 && profile.prev_accuracy < 0.6) {
      pushAction({
        category: "accuracy_pacing",
        priority: "MEDIUM",
        subject: weakTopics[0]?.subject || "All CS Subjects",
        topic: weakTopics[0]?.topic || "Avoid Rushed Guessing",
        reason: `Average time is ${profile.avg_response_time}s with ${Math.round(profile.prev_accuracy * 100)}% accuracy, suggesting rushed guesses costing negative marks.`,
        nextAction: "Pause to eliminate two distractors before locking MCQ choices in your next practice set.",
      });
    }
  }

  // 4. Recent mock-test signal
  if (recentMocks.length > 0) {
    const latest = recentMocks[0];
    const marksObt = Number(latest.summary?.marksObtained ?? 0);
    const maxM = Number(latest.summary?.maxMarks ?? 100);
    const pct = maxM > 0 ? Math.round((marksObt / maxM) * 100) : null;
    pushAction({
      category: "mock_review",
      priority: pct !== null && pct < 45 ? "HIGH" : "MEDIUM",
      subject: "Full Mock",
      topic: latest.title || "Latest Full-Length Mock",
      reason: `Latest mock score: ${marksObt}/${maxM}${pct !== null ? ` (${pct}%)` : ""}, accuracy ${latest.summary?.accuracy ?? 0}%.`,
      nextAction: "Review every incorrect and skipped question from your latest mock and tag conceptual vs silly errors.",
    });
  } else if (profile.total_attempts >= 2) {
    pushAction({
      category: "mock_benchmark",
      priority: "MEDIUM",
      subject: "Full Mock",
      topic: "GATE 2027 Baseline Full Mock",
      reason: `You have completed ${profile.total_attempts} practice/topic test(s) but no full-length 65-question mock yet.`,
      nextAction: "Schedule one timed 65-question GATE CS mock to calibrate real exam stamina and subject coverage.",
    });
  }

  // 5. Low coverage / Not Started syllabus items
  for (const ns of notStartedHighYield.slice(0, 2)) {
    if (actions.length >= 6) break;
    pushAction({
      category: "syllabus_coverage",
      priority: "NORMAL",
      subject: ns.subject,
      topic: ns.topic,
      reason: "Marked 'Not Started' in your official GATE 2027 CS syllabus tracker.",
      nextAction: `Read the concept notes for ${ns.topic} and solve 5 foundational PYQs to start tracking mastery.`,
    });
  }

  return { profile, weakTopics, actionItems: actions.slice(0, 6) };
}
