import { Question } from "../models/Question.js";
import { getActiveSyllabusConfig, getInSyllabusMongoConditions } from "./syllabusService.js";

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function sampleWeighted(pool, count) {
  return shuffle(pool).slice(0, count);
}

/**
 * Official GATE CS Technical Subject Quotas (55 Qs: 25 x 1M + 30 x 2M = 85 Marks).
 * Excludes "Out of GATE 2027 Syllabus (Legacy Topics)" from GATE 2027 full mocks.
 */
export const GATE_CS_BLUEPRINT = [
  { subject: "Engineering Mathematics", m1: 4, m2: 5 },              // 9 Qs, 14 Marks
  { subject: "Programming and Data Structures", m1: 3, m2: 4 },      // 7 Qs, 11 Marks
  { subject: "Algorithms", m1: 2, m2: 4 },                           // 6 Qs, 10 Marks
  { subject: "Operating System", m1: 3, m2: 3 },                     // 6 Qs, 9 Marks
  { subject: "Computer Organization and Architecture", m1: 2, m2: 3 }, // 5 Qs, 8 Marks
  { subject: "Computer Networks", m1: 2, m2: 3 },                    // 5 Qs, 8 Marks
  { subject: "Theory of Computation", m1: 2, m2: 3 },                // 5 Qs, 8 Marks
  { subject: "Databases", m1: 3, m2: 2 },                            // 5 Qs, 7 Marks
  { subject: "Digital Logic", m1: 2, m2: 2 },                        // 4 Qs, 6 Marks
  { subject: "Compiler Design", m1: 2, m2: 1 },                      // 3 Qs, 4 Marks
];

/**
 * Official GATE DA Technical Subject Quotas (55 Qs: 25 x 1M + 30 x 2M = 85 Marks).
 */
export const GATE_DA_BLUEPRINT = [
  { subject: "Engineering Mathematics", m1: 7, m2: 10 },             // 17 Qs, 27 Marks (Prob/LA/Calc)
  { subject: "Machine Learning", m1: 4, m2: 6 },                     // 10 Qs, 16 Marks
  { subject: "Programming and Data Structures", m1: 4, m2: 4 },      // 8 Qs, 12 Marks
  { subject: "Artificial Intelligence", m1: 3, m2: 4 },              // 7 Qs, 11 Marks
  { subject: "Databases", m1: 4, m2: 3 },                            // 7 Qs, 10 Marks
  { subject: "Algorithms", m1: 3, m2: 3 },                           // 6 Qs, 9 Marks
];

// Within-Engineering-Math topic quotas so Discrete Math / Probability carry true weight
const EM_TOPIC_QUOTAS = {
  CS: [
    { topic: "Discrete Mathematics", m1: 2, m2: 3 },       // 5 Qs, 8M
    { topic: "Linear Algebra", m1: 1, m2: 1 },             // 2 Qs, 3M
    { topic: "Probability and Statistics", m1: 0, m2: 1 }, // 1 Q, 2M
    { topic: "Calculus", m1: 1, m2: 0 },                   // 1 Q, 1M
  ],
  DA: [
    { topic: "Probability and Statistics", m1: 3, m2: 4 }, // 7 Qs, 11M
    { topic: "Linear Algebra", m1: 2, m2: 3 },             // 5 Qs, 8M
    { topic: "Calculus", m1: 2, m2: 3 },                   // 5 Qs, 8M
  ],
};

// Official 4-part General Aptitude distribution (5 x 1M + 5 x 2M = 10 Qs, 15 Marks)
export const GA_SUBSECTION_QUOTAS = [
  { name: "Verbal Aptitude (English & Reading Comprehension)", subtopics: ["Verbal Ability", "English Grammar", "Reading Comprehension"], m1: 2, m2: 1 },
  { name: "Quantitative Aptitude & Numerical Ability", subtopics: ["Quantitative Aptitude", "Numerical Ability"], m1: 1, m2: 2 },
  { name: "Analytical & Logical Reasoning", subtopics: ["Analytical Reasoning", "Logical Reasoning"], m1: 1, m2: 1 },
  { name: "Spatial Aptitude", subtopics: ["Spatial Aptitude"], m1: 1, m2: 1 },
];

export function getMockBlueprint(stream = "CS") {
  const blueprint = GATE_CS_BLUEPRINT;
  const rows = [
    { subject: "General Aptitude", m1: 5, m2: 5, totalQs: 10, marks: 15 },
    ...blueprint.map((r) => ({
      ...r,
      totalQs: r.m1 + r.m2,
      marks: r.m1 + 2 * r.m2,
    })),
  ];
  return {
    stream: "CS",
    totalQuestions: 65,
    totalMarks: 100,
    durationMinutes: 180,
    sections: rows,
    gaBreakdown: GA_SUBSECTION_QUOTAS.map((g) => ({
      name: g.name,
      m1: g.m1,
      m2: g.m2,
      totalQs: g.m1 + g.m2,
      marks: g.m1 + 2 * g.m2,
    })),
    emTopicWeights: EM_TOPIC_QUOTAS.CS,
  };
}

/**
 * Distribute `targetCount` proportionally across selected items using largest-remainder allocation.
 */
function allocateProportional(items, weightFn, targetCount) {
  const totalW = items.reduce((acc, x) => acc + weightFn(x), 0) || items.length;
  const exact = items.map((item) => {
    const raw = (weightFn(item) / totalW) * targetCount;
    return { item, floor: Math.floor(raw), rem: raw - Math.floor(raw) };
  });
  let used = exact.reduce((acc, x) => acc + x.floor, 0);
  const byRem = [...exact].sort((a, b) => b.rem - a.rem);
  for (let i = 0; used < targetCount && i < byRem.length; i++) {
    byRem[i].floor += 1;
    used += 1;
  }
  return exact.map((x) => ({ item: x.item, count: x.floor }));
}

export function computeNegativeMarks(qtype, marks) {
  if (qtype !== "MCQ") return 0;
  return marks === 2 ? Number((2 / 3).toFixed(4)) : Number((1 / 3).toFixed(4));
}

export function mapQuestionsToAttemptItems(questions, negativeMarkingEnabled = true) {
  return questions.map((q, idx) => ({
    order: idx + 1,
    questionId: q._id,
    sectionName: q.subject === "General Aptitude" ? "General Aptitude" : "Technical",
    subject: q.subject,
    topic: q.topic,
    subtopic: q.subtopic,
    qtype: q.qtype,
    marks: q.marks,
    negativeMarks: negativeMarkingEnabled ? computeNegativeMarks(q.qtype, q.marks) : 0,
    difficulty: q.difficulty,
    sourceType: q.sourceType,
    year: q.year,
    status: idx === 0 ? "NOT_ANSWERED" : "NOT_VISITED",
    selectedOption: "",
    selectedOptions: [],
    natAnswer: "",
    timeSpentSeconds: 0,
  }));
}

/**
 * Pick Engineering Mathematics questions honoring official EM topic weights.
 */
async function pickWeightedEngineeringMath(stream, needed1, needed2, baseFilter) {
  const allEm = await Question.find({
    ...baseFilter,
    subject: "Engineering Mathematics",
  }).lean();

  const em1 = allEm.filter((q) => q.marks === 1);
  const em2 = allEm.filter((q) => q.marks === 2);

  const tWeights = EM_TOPIC_QUOTAS[stream] || EM_TOPIC_QUOTAS.CS;
  const fullM1 = tWeights.reduce((a, b) => a + b.m1, 0);
  const fullM2 = tWeights.reduce((a, b) => a + b.m2, 0);

  const alloc1 =
    needed1 === fullM1
      ? tWeights.map((t) => ({ item: t, count: t.m1 }))
      : allocateProportional(tWeights, (t) => t.m1 + t.m2 * 2, needed1);

  const alloc2 =
    needed2 === fullM2
      ? tWeights.map((t) => ({ item: t, count: t.m2 }))
      : allocateProportional(tWeights, (t) => t.m1 + t.m2 * 2, needed2);

  const used = new Set();
  const picked1 = [];
  const picked2 = [];

  for (const { item, count } of alloc1) {
    const pool = shuffle(em1.filter((q) => q.topic === item.topic && !used.has(q._id.toString())));
    for (const q of pool.slice(0, count)) {
      used.add(q._id.toString());
      picked1.push(q);
    }
  }
  for (const q of shuffle(em1)) {
    if (picked1.length >= needed1) break;
    if (!used.has(q._id.toString())) {
      used.add(q._id.toString());
      picked1.push(q);
    }
  }

  for (const { item, count } of alloc2) {
    const pool = shuffle(em2.filter((q) => q.topic === item.topic && !used.has(q._id.toString())));
    for (const q of pool.slice(0, count)) {
      used.add(q._id.toString());
      picked2.push(q);
    }
  }
  for (const q of shuffle(em2)) {
    if (picked2.length >= needed2) break;
    if (!used.has(q._id.toString())) {
      used.add(q._id.toString());
      picked2.push(q);
    }
  }

  return { picked1, picked2 };
}

async function pickWeightedGeneralAptitude(baseFilter) {
  const allGa = await Question.find({
    ...baseFilter,
    subject: "General Aptitude",
  }).lean();

  const ga1 = allGa.filter((q) => q.marks === 1);
  const ga2 = allGa.filter((q) => q.marks === 2);
  const used = new Set();
  const picked1 = [];
  const picked2 = [];

  for (const grp of GA_SUBSECTION_QUOTAS) {
    const p1 = shuffle(ga1.filter((q) => grp.subtopics.includes(q.subtopic) && !used.has(q._id.toString())));
    for (const q of p1.slice(0, grp.m1)) {
      used.add(q._id.toString());
      picked1.push(q);
    }
    const p2 = shuffle(ga2.filter((q) => grp.subtopics.includes(q.subtopic) && !used.has(q._id.toString())));
    for (const q of p2.slice(0, grp.m2)) {
      used.add(q._id.toString());
      picked2.push(q);
    }
  }

  for (const q of shuffle(ga1)) {
    if (picked1.length >= 5) break;
    if (!used.has(q._id.toString())) {
      used.add(q._id.toString());
      picked1.push(q);
    }
  }
  for (const q of shuffle(ga2)) {
    if (picked2.length >= 5) break;
    if (!used.has(q._id.toString())) {
      used.add(q._id.toString());
      picked2.push(q);
    }
  }

  // Official GATE order: Q1-Q5 (1-mark GA), Q6-Q10 (2-mark GA)
  return [...picked1, ...picked2];
}

/**
 * Generate a weighted 65-question / 100-mark official GATE pattern mock test:
 * - General Aptitude: 5 x 1M + 5 x 2M = 10 Qs, 15 Marks (Verbal, Quant, Reasoning, Spatial)
 * - Technical Section: 25 x 1M + 30 x 2M = 55 Qs, 85 Marks distributed strictly by GATE syllabus weightage
 */
export async function generateFullMockQuestions({ stream = "CS", selectedSubjects = [] }) {
  const config = await getActiveSyllabusConfig(stream);
  const inSyllabusClauses = getInSyllabusMongoConditions(config);
  const baseFilter = {
    isValidated: true,
    streams: stream,
    ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
  };

  // 1. General Aptitude (included if enabled in SyllabusConfig)
  const gaEntry = (config.subjects || []).find((s) => s.name === "General Aptitude");
  const pickedGa = !gaEntry || gaEntry.enabled ? await pickWeightedGeneralAptitude(baseFilter) : [];

  // 2. Technical Subject Quotas driven dynamically by active SyllabusConfig
  const dynamicTech = (config.subjects || [])
    .filter((s) => s.enabled && s.name !== "General Aptitude" && (s.m1 > 0 || s.m2 > 0))
    .map((s) => ({ subject: s.name, m1: s.m1, m2: s.m2 }));
  const blueprint = dynamicTech.length ? dynamicTech : GATE_CS_BLUEPRINT;
  const bpMap = new Map(blueprint.map((b) => [b.subject, b]));
  const totalTechM1 = blueprint.reduce((a, b) => a + b.m1, 0) || 25;
  const totalTechM2 = blueprint.reduce((a, b) => a + b.m2, 0) || 30;

  const customTech =
    selectedSubjects && selectedSubjects.length > 0
      ? selectedSubjects.filter((s) => s !== "General Aptitude")
      : null;

  let targetQuotas;
  if (!customTech || customTech.length === 0) {
    targetQuotas = blueprint;
  } else {
    const weightedList = customTech.map((subj) => {
      const bp = bpMap.get(subj);
      return { subject: subj, weight: bp ? bp.m1 + bp.m2 * 2 : 6 };
    });
    const alloc1 = allocateProportional(weightedList, (x) => x.weight, totalTechM1);
    const alloc2 = allocateProportional(weightedList, (x) => x.weight, totalTechM2);
    targetQuotas = weightedList.map((w, idx) => ({
      subject: w.subject,
      m1: alloc1[idx].count,
      m2: alloc2[idx].count,
    }));
  }

  const usedIds = new Set(pickedGa.map((q) => q._id.toString()));
  const pickedTech1 = [];
  const pickedTech2 = [];

  for (const quota of targetQuotas) {
    if (quota.subject === "Engineering Mathematics") {
      const { picked1, picked2 } = await pickWeightedEngineeringMath(stream, quota.m1, quota.m2, baseFilter);
      for (const q of picked1) {
        usedIds.add(q._id.toString());
        pickedTech1.push(q);
      }
      for (const q of picked2) {
        usedIds.add(q._id.toString());
        pickedTech2.push(q);
      }
      continue;
    }

    const [p1, p2] = await Promise.all([
      Question.find({ ...baseFilter, subject: quota.subject, marks: 1 }).lean(),
      Question.find({ ...baseFilter, subject: quota.subject, marks: 2 }).lean(),
    ]);

    for (const q of shuffle(p1)) {
      if (pickedTech1.filter((x) => x.subject === quota.subject).length >= quota.m1) break;
      if (!usedIds.has(q._id.toString())) {
        usedIds.add(q._id.toString());
        pickedTech1.push(q);
      }
    }
    for (const q of shuffle(p2)) {
      if (pickedTech2.filter((x) => x.subject === quota.subject).length >= quota.m2) break;
      if (!usedIds.has(q._id.toString())) {
        usedIds.add(q._id.toString());
        pickedTech2.push(q);
      }
    }
  }

  // Fallback backfill strictly within active syllabus if a custom subset lacked 1M or 2M
  if (pickedTech1.length < totalTechM1 || pickedTech2.length < totalTechM2) {
    const allowedSubjects = customTech && customTech.length > 0 ? customTech : blueprint.map((b) => b.subject);
    const fallbackPool = await Question.find({
      ...baseFilter,
      subject: { $in: allowedSubjects },
    }).lean();

    for (const q of shuffle(fallbackPool)) {
      if (pickedTech1.length >= totalTechM1 && pickedTech2.length >= totalTechM2) break;
      if (usedIds.has(q._id.toString())) continue;
      if (q.marks === 1 && pickedTech1.length < totalTechM1) {
        usedIds.add(q._id.toString());
        pickedTech1.push(q);
      } else if (q.marks === 2 && pickedTech2.length < totalTechM2) {
        usedIds.add(q._id.toString());
        pickedTech2.push(q);
      }
    }
  }

  // Order cleanly: GA (1M then 2M) -> Technical (1M grouped then 2M or natural mix across subjects)
  return [...pickedGa, ...pickedTech1, ...pickedTech2];
}

export async function selectQuestionsForTest(params) {
  const {
    mode,
    stream = "CS",
    subjects = [],
    topics = [],
    subtopics = [],
    difficulties = [],
    qtypes = [],
    sourceTypes = [],
    questionCount = 15,
    paperId = "",
  } = params;

  if (mode === "PYQ_PAPER" && paperId) {
    return Question.find({ paperId, isValidated: true }).sort({ qOrder: 1 }).lean();
  }

  if (mode === "FULL_MOCK") {
    return generateFullMockQuestions({ stream, selectedSubjects: subjects });
  }

  const config = await getActiveSyllabusConfig(stream);
  const inSyllabusClauses = getInSyllabusMongoConditions(config);
  const query = {
    isValidated: true,
    ...(inSyllabusClauses.length ? { $and: inSyllabusClauses } : {}),
  };
  if (stream && mode !== "CUSTOM") {
    query.streams = stream;
  } else if (stream && params.strictStream !== false && subjects.length === 0) {
    query.streams = stream;
  }
  if (subjects.length) query.subject = { $in: subjects };
  if (topics.length && !subtopics.length) {
    query.$or = [{ topic: { $in: topics } }, { subtopic: { $in: topics } }];
  } else if (topics.length) {
    query.topic = { $in: topics };
  }
  if (subtopics.length) query.subtopic = { $in: subtopics };
  if (difficulties.length) query.difficulty = { $in: difficulties };
  if (qtypes.length) query.qtype = { $in: qtypes };
  if (sourceTypes.length) query.sourceType = { $in: sourceTypes };

  let pool = await Question.find(query).lean();
  if (pool.length === 0 && (subjects.length || topics.length || subtopics.length)) {
    delete query.streams;
    pool = await Question.find(query).lean();
  }

  // If multiple subjects selected in Custom/Topic test, draw proportionally by active SyllabusConfig weightage!
  if (subjects.length > 1 || (subjects.length === 0 && topics.length === 0 && subtopics.length === 0)) {
    const bpMap = new Map(
      (config.subjects || []).filter((s) => s.enabled).map((s) => [s.name, (s.m1 || 0) + (s.m2 || 0) * 2])
    );
    const bySubj = new Map();
    for (const q of shuffle(pool)) {
      if (!bySubj.has(q.subject)) bySubj.set(q.subject, []);
      bySubj.get(q.subject).push(q);
    }
    const subjList = [...bySubj.keys()];
    if (subjList.length > 1) {
      const target = Math.min(questionCount, [...bySubj.values()].reduce((a, b) => a + b.length, 0));
      const alloc = allocateProportional(subjList, (s) => bpMap.get(s) || (s === "General Aptitude" ? 15 : 5), target);
      const selected = [];
      const used = new Set();
      for (const { item: s, count } of alloc) {
        for (const q of bySubj.get(s).slice(0, count)) {
          used.add(q._id.toString());
          selected.push(q);
        }
      }
      for (const q of shuffle(pool)) {
        if (selected.length >= target) break;
        if (!used.has(q._id.toString())) {
          used.add(q._id.toString());
          selected.push(q);
        }
      }
      return selected;
    }
  }

  return sampleWeighted(pool, Math.min(questionCount, pool.length));
}
