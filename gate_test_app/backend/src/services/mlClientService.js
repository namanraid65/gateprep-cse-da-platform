import { Question } from "../models/Question.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { getActiveSyllabusConfig, getInSyllabusMongoConditions } from "./syllabusService.js";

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

export async function semanticQuestionSearch({ query, topK = 8, subject = null }) {
  const config = await getActiveSyllabusConfig("CS");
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
      { query, top_k: Math.min(30, topK * 2), subject: subject || null, only_questions: true },
      6000
    );
    const filtered = (res.results || [])
      .filter((r) => !disabledSubjects.has(r.subject) && !disabledSubtopics.has(r.subtopic))
      .slice(0, topK);
    return { results: filtered, embeddingBackend: res.embedding_backend || "sentence-transformers", fallback: false };
  } catch {
    // Graceful MongoDB regex/text fallback when Python ML service is unavailable
    const terms = query
      .split(/\s+/)
      .map((t) => t.replace(/[^a-zA-Z0-9_+-]/g, ""))
      .filter((t) => t.length >= 3)
      .slice(0, 6);
    const filter = {
      isValidated: true,
      ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
    };
    if (subject) filter.subject = subject;
    if (terms.length > 0) {
      filter.$or = [
        { topic: { $regex: terms.join("|"), $options: "i" } },
        { subtopic: { $regex: terms.join("|"), $options: "i" } },
        { stemHtml: { $regex: terms.join("|"), $options: "i" } },
      ];
    }
    const docs = await Question.find(filter)
      .limit(topK)
      .select("uid subject topic subtopic year qtype marks difficulty stemHtml answerKey explanationHtml")
      .lean();
    return {
      results: docs.map((d) => ({
        uid: d.uid,
        kind: "question",
        subject: d.subject,
        topic: d.topic,
        subtopic: d.subtopic,
        year: d.year,
        qtype: d.qtype,
        marks: d.marks,
        difficulty: d.difficulty,
        stem_text: d.stemHtml.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 420),
        answer_key: d.answerKey,
        explanation_text: (d.explanationHtml || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 380),
        similarity: 0.5,
      })),
      embeddingBackend: "mongodb-keyword-fallback",
      fallback: true,
    };
  }
}

export async function askAiTutor({ question, subject = null, topic = null, topK = 5 }) {
  try {
    const res = await callMlService(
      "/tutor/ask",
      "POST",
      { question, subject: subject || null, topic: topic || null, top_k: topK },
      25000
    );
    return { ...res, fallback: false };
  } catch {
    const { results, embeddingBackend } = await semanticQuestionSearch({
      query: `${subject || ""} ${topic || ""} ${question}`,
      topK,
      subject,
    });
    const citations = results
      .slice(0, 3)
      .map(
        (r, i) =>
          `**Reference ${i + 1} (${r.uid} · ${r.topic} / ${r.subtopic}):**\n` +
          `- Question: ${r.stem_text.slice(0, 240)}\n` +
          `- Official Answer: \`${r.answer_key}\`\n` +
          `- Explanation: ${r.explanation_text.slice(0, 320)}`
      )
      .join("\n\n");
    return {
      answer:
        `### GATEPrep Fallback Tutor Summary\n\n` +
        `*(The Python RAG/LLM microservice is offline, so retrieved official GATE CSE references from MongoDB are shown directly.)*\n\n` +
        (citations || "No close PYQs matched those keywords. Try mentioning specific GATE topics like Dijkstra, BCNF, Paging, or LR(1)."),
      provider: "express_fallback",
      model: "mongodb-keyword-retriever",
      embedding_backend: embeddingBackend,
      retrieved_context: results,
      fallback: true,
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
  days = 14,
  dailyMinutes = 90,
  studyDaysPerWeek = 7,
  prioritySubjects = [],
  subjectConfidence = {},
  strategy = "auto",
}) {
  const [profile, highYieldCatalog] = await Promise.all([
    buildStudentMlProfile(userId),
    buildFiveYearSubtopicCatalog("CS").catch(() => []),
  ]);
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
        title: `${t1.topic}: ${d % 2 === 1 ? "Concept Mastery & Guided PYQs" : "Spaced Recall #1 (Timed Drill)"}`,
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
          title: `${t2.topic}: Spaced Recall #2 (Mixed PYQ Revision)`,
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
