import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { getActiveSyllabusConfig, getInSyllabusMongoConditions } from "./syllabusService.js";
import { computeStudentSyllabusProgress } from "./syllabusProgressService.js";
import { getMistakeNotebookData } from "./mistakeService.js";
import { GATE_CS_STUDY_NOTES } from "../data/gateStudyNotes.js";

const ML_SERVICE_URL = () => (process.env.ML_SERVICE_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");

async function callMlService(path, method = "GET", body = null, timeoutMs = 6000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${ML_SERVICE_URL()}${path}`, {
      method,
      headers: { "Content-Type": "application/json" },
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
  let timeSum = 0;
  let qTotal = 0;
  const recentAccs = [];
  const topicAgg = new Map();
  const subjAgg = new Map();

  for (const att of attempts) {
    const sm = att.summary || {};
    correct += sm.correctCount || 0;
    incorrect += sm.incorrectCount || 0;
    timeSum += sm.timeTakenSeconds || 0;
    qTotal += att.items?.length || 0;
    recentAccs.push(Number(sm.accuracy || 0) / 100);

    for (const t of sm.topicStats || []) {
      const cur = topicAgg.get(t.topic) || {
        subject: t.subject,
        topic: t.topic,
        correct: 0,
        incorrect: 0,
        attempts: 0,
        timeSum: 0,
      };
      cur.correct += t.correct || 0;
      cur.incorrect += t.incorrect || 0;
      cur.attempts += t.attempted || (t.correct || 0) + (t.incorrect || 0);
      cur.timeSum += t.timeSpentSeconds || 0;
      topicAgg.set(t.topic, cur);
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
      cur.attempts += s.attempted || (s.correct || 0) + (s.incorrect || 0);
      subjAgg.set(s.subject, cur);
    }
  }

  const prevAccuracy = correct + incorrect > 0 ? correct / (correct + incorrect) : 0.55;
  const avgResponseTime = qTotal > 0 ? Math.max(15, Math.min(240, timeSum / qTotal)) : 65;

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
    const accPct = denom > 0 ? Number(((t.correct / denom) * 100).toFixed(1)) : Number((prevAccuracy * 100).toFixed(1));
    const avgTime = t.attempts > 0 ? Number((t.timeSum / t.attempts).toFixed(1)) : avgResponseTime;
    topicStatsObj[t.topic] = { accuracy: accPct, attempts: t.attempts, avg_time: avgTime };
    topicPerformance.push({
      subject: t.subject,
      topic: t.topic,
      accuracy: accPct,
      incorrect: t.incorrect,
      attempts: t.attempts,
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
  } catch (err) {
    return {
      online: false,
      error: err.message,
      health: { ok: false, service: "Offline (Graceful Fallback Active)", rag_documents: 0 },
      metrics: null,
    };
  }
}

export async function predictQuestionPerformance(features) {
  try {
    const res = await callMlService("/predict", "POST", features, 4000);
    return { ...res, modelUsed: "random_forest", fallback: false };
  } catch {
    return { ...heuristicPredict(features), modelUsed: "heuristic_fallback", fallback: true };
  }
}

export async function selectAdaptiveQuestions({ userId, subjects = [], subtopics = [], count = 15, targetProb = 0.58 }) {
  const profile = await buildStudentMlProfile(userId);
  const config = await getActiveSyllabusConfig("CS");
  const inSyllabusClauses = getInSyllabusMongoConditions(config);
  const query = {
    isValidated: true,
    ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
  };
  if (subjects.length > 0) {
    query.subject = { $in: subjects };
  }
  if (subtopics.length > 0) {
    query.subtopic = { $in: subtopics };
  }

  const allCandidates = await Question.find(query)
    .select("_id uid subject topic subtopic difficulty qtype marks stemHtml codeHtml tablesHtml stemImg options answerKey")
    .lean();

  // Sample up to 240 diverse candidates to score quickly via ML
  const shuffled = [...allCandidates].sort(() => Math.random() - 0.5);
  const candidates = shuffled.slice(0, Math.min(240, shuffled.length));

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
      return { profile, items: picked, fallback: false };
    }
  } catch {
    // Fall through to graceful local adaptive selection
  }

  // Fallback local weak-topic adaptive ranking
  const scored = candidates.map((q) => {
    const tInfo = profile.topic_stats[q.subtopic] || profile.topic_stats[q.topic];
    const tAcc = tInfo ? tInfo.accuracy / 100 : profile.prev_accuracy;
    const pred = heuristicPredict({
      prev_accuracy: profile.prev_accuracy,
      topic_accuracy: tAcc,
      avg_response_time: tInfo?.avg_time || profile.avg_response_time,
      difficulty: q.difficulty,
      recent_accuracy_trend: profile.recent_accuracy_trend,
      qtype: q.qtype,
      marks: q.marks,
    });
    const priority = 0.6 * (1 - tAcc) + 0.4 * (1 - Math.abs(pred.predicted_success_prob - targetProb));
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
        readiness_band: pred.readiness_band,
        priority_score: Number(priority.toFixed(4)),
        reason: tAcc < 0.65 ? `Weak topic focus (${Math.round(tAcc * 100)}% acc)` : `Balanced ${q.difficulty} drill`,
      },
    };
  });
  scored.sort((a, b) => b.prediction.priority_score - a.prediction.priority_score);
  return { profile, items: scored.slice(0, count), fallback: true };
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
    .replace(/<img[^>]*alt=["']([^"']+)["'][^>]*>/gi, " [$1] ")
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0*39;/g, "'")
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

export async function semanticQuestionSearch({ query, topK = 8, subject = null, stream = "CS" }) {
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

  try {
    const res = await callMlService(
      "/semantic-search",
      "POST",
      { query, top_k: Math.min(30, topK * 2), subject: subject || null, stream: activeStream, only_questions: true },
      6000
    );
    const filtered = (res.results || [])
      .filter((r) => !disabledSubjects.has(r.subject) && !disabledSubtopics.has(r.subtopic))
      .slice(0, topK);
    return { results: filtered, embeddingBackend: res.embedding_backend || "sentence-transformers", fallback: false };
  } catch {
    // Word-boundary + phrase-ranked MongoDB hybrid search fallback when Python ML service is unavailable
    const { tokens, phrases, expanded } = tokenizeDomainQuery(query);
    if (!tokens.length && !subject) {
      return { results: [], embeddingBackend: "mongodb-hybrid-fallback", fallback: true };
    }

    const filter = {
      isValidated: true,
      streams: activeStream,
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
          similarity: Number(Math.min(0.97, Math.max(0.15, score / 28)).toFixed(4)),
          _score: score,
        });
      }
    }

    scoredDocs.sort((a, b) => b._score - a._score || (b.year || 0) - (a.year || 0));

    return {
      results: scoredDocs.slice(0, topK).map(({ _score, ...rest }) => rest),
      embeddingBackend: "mongodb-hybrid-fallback",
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
    msg: "LU Convention Trap: Doolittle sets L_ii = 1, whereas Crout sets U_ii = 1. Always check which triangular matrix has unit diagonal first.",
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
      }),
    ]);

    const { results, embeddingBackend } = searchRes;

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
          ...results.filter((r) => r.uid !== pinnedQuestion.uid),
        ].slice(0, topK)
      : results;

    const mergedResults = [...matchedNotes, ...mergedQuestions].slice(0, topK + 2);

    const isSprintReq = /7-day|7 day|study plan|micro-drill/i.test(question);
    const topMatchScore = Math.max(
      ...mergedResults.map((r) => Number(r.similarity || 0)),
      0
    );

    if (!subject && !pinnedQuestion && !isSprintReq && mergedResults.length === 0 && topMatchScore < 0.15) {
      return {
        answer:
          "### Out of GATE CSE Scope\n\n" +
          "Your query did not closely match a **GATE CSE (CS)** syllabus topic, study note, or verified PYQ.\n\n" +
          "Try specifying a subject or GATE concept (e.g., **LU Decomposition, Eigenvalues, BCNF, Deadlocks, TLB EMAT, Pipelining, Dijkstra, Context-Free Languages, or TCP Congestion Control**).",
        provider: "relevance_guard",
        model: "domain-scope-check",
        embedding_backend: embeddingBackend,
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

    const topNote = matchedNotes[0] || null;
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
    const fallbackDefaults = [
      { subject: "General Aptitude", topic: "Quantitative Aptitude", accuracy: 55, avg_marks: 5.38, appearance_pct: 100 },
      { subject: "Compiler Design", topic: "Lexical analysis, parsing, syntax-directed translation", accuracy: 50, avg_marks: 4.12, appearance_pct: 100 },
      { subject: "Algorithms", topic: "Graph traversals, minimum spanning trees, shortest paths", accuracy: 52, avg_marks: 4.0, appearance_pct: 100 },
      { subject: "Operating System", topic: "Memory management and virtual memory", accuracy: 52, avg_marks: 3.25, appearance_pct: 100 },
      { subject: "Computer Organization and Architecture", topic: "Memory interfacing and hierarchy: performance, cache memory mapping", accuracy: 50, avg_marks: 3.5, appearance_pct: 87.5 },
      { subject: "Programming and Data Structures", topic: "Trees, binary search trees, binary heaps", accuracy: 55, avg_marks: 3.38, appearance_pct: 100 },
    ];
    const catalog = highYieldCatalog.length ? highYieldCatalog : fallbackDefaults;
    const weightMap = new Map(catalog.map((c) => [c.topic.toLowerCase(), c]));
    const weakOnly = (profile.topic_performance || [])
      .filter((t) => t.accuracy < 75 || (t.incorrect || 0) >= 2)
      .map((t) => {
        const w = weightMap.get((t.topic || "").toLowerCase());
        const avgM = w?.avg_marks || 1.8;
        const appPct = w?.appearance_pct || 70;
        const potential = Number((avgM * (appPct / 100) * Math.max(0.25, 1 - t.accuracy / 100)).toFixed(2));
        return { ...t, avg_marks: avgM, appearance_pct: appPct, potential_gain: potential };
      });
    const seen = new Set(weakOnly.map((w) => (w.topic || "").toLowerCase()));
    const strong = new Set(
      (profile.topic_performance || [])
        .filter((t) => t.accuracy >= 75 && (t.incorrect || 0) < 2)
        .map((t) => (t.topic || "").toLowerCase())
    );
    for (const c of catalog) {
      if (weakOnly.length >= 8) break;
      const k = c.topic.toLowerCase();
      if (!seen.has(k) && !strong.has(k)) {
        const acc = c.accuracy ?? 54;
        const potential = Number(((c.avg_marks || 2.5) * ((c.appearance_pct || 85) / 100) * (1 - acc / 100)).toFixed(2));
        weakOnly.push({
          subject: c.subject,
          topic: c.topic,
          accuracy: acc,
          avg_marks: c.avg_marks || 2.5,
          appearance_pct: c.appearance_pct || 85,
          potential_gain: potential,
        });
        seen.add(k);
      }
    }
    const prioSet = new Set(prioritySubjects.map((s) => s.toLowerCase()));
    const targetCount = Math.max(3, Math.min(10, Math.floor((days * dailyMinutes * 0.78) / 110)));
    const weakTopics = weakOnly
      .sort((a, b) => {
        const pa = prioSet.has((a.subject || "").toLowerCase()) ? 1 : 0;
        const pb = prioSet.has((b.subject || "").toLowerCase()) ? 1 : 0;
        if (pa !== pb) return pb - pa;
        return (b.potential_gain || 0) - (a.potential_gain || 0);
      })
      .slice(0, targetCount);
    const today = new Date();
    const blockMins = Math.min(dailyMinutes, dailyMinutes >= 120 ? 45 : dailyMinutes >= 90 ? 40 : 35);
    const secondMins = Math.min(dailyMinutes - blockMins, 35);
    const tasks = [];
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
          current_accuracy: 55,
          avg_marks: Number(weakTopics.reduce((a, w) => a + (w.avg_marks || 0), 0).toFixed(1)),
          appearance_pct: 100,
          potential_gain: Number(weakTopics.reduce((a, w) => a + (w.potential_gain || 0), 0).toFixed(1)),
          activity_type: "MOCK_CHECKPOINT",
          title: `Day ${d} Checkpoint: Timed Mock & Error-Log Audit`,
          target_difficulty: "Medium",
          estimated_minutes: Math.min(90, dailyMinutes),
          recommended_questions: [],
          completed: false,
        });
        continue;
      }
      const t1 = weakTopics[(d - 1) % weakTopics.length];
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
        activity_type: d % 2 === 1 ? "CONCEPT_REVIEW" : "TIMED_DRILL",
        revision_stage: d % 2 === 1 ? "INITIAL" : "DAY_1",
        title: `${t1.topic}: ${d % 2 === 1 ? "Initial Learning & Guided PYQs" : "Day 1 Revision (Timed Drill)"}`,
        reason: `Weak/high-yield topic (${Math.round(t1.accuracy || 50)}% acc${mistakeCountMap[(t1.topic || "").toLowerCase()] ? `, ${mistakeCountMap[(t1.topic || "").toLowerCase()]} mistakes` : ""})`,
        mistake_count: mistakeCountMap[(t1.topic || "").toLowerCase()] || 0,
        target_difficulty: d <= 4 ? "Easy" : "Medium",
        estimated_minutes: blockMins,
        recommended_questions: [],
        completed: false,
      });
      if (secondMins >= 25 && weakTopics.length > 1) {
        const t2 = weakTopics[d % weakTopics.length];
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
          activity_type: "SPACED_REVISION",
          revision_stage: d >= 15 ? "DAY_15" : d >= 7 ? "DAY_7" : "DAY_3",
          title: `${t2.topic}: Day ${d >= 15 ? 15 : d >= 7 ? 7 : 3} Revision (Mixed PYQs)`,
          reason: "Spaced repetition recall to lock formula retention",
          mistake_count: mistakeCountMap[(t2.topic || "").toLowerCase()] || 0,
          target_difficulty: "Hard",
          estimated_minutes: secondMins,
          recommended_questions: [],
          completed: false,
        });
      }
    }
    return {
      duration_days: days,
      daily_minutes: dailyMinutes,
      weak_topics: weakTopics,
      estimated_marks_coverage: Number(weakTopics.reduce((a, w) => a + (w.avg_marks || 0), 0).toFixed(1)),
      expected_score_boost: Number(weakTopics.reduce((a, w) => a + (w.potential_gain || 0), 0).toFixed(1)),
      total_tasks: tasks.length,
      tasks,
      fallback: true,
    };
  }
}
