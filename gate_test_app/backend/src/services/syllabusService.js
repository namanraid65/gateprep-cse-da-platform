import { Question } from "../models/Question.js";
import { SyllabusConfig } from "../models/SyllabusConfig.js";
import {
  buildOfficialAllowlistQuery,
  isOfficialCs2027Entry,
  isOfficialCs2027Subject,
  OFFICIAL_CS_2027_SYLLABUS,
} from "./cs2027SyllabusAllowlist.js";

/**
 * Official GATE 2027 CS Exam Pattern totals:
 * - General Aptitude: 15 marks (5 x 1M + 5 x 2M = 10 Qs)  [OFFICIAL]
 * - Engineering Mathematics: 13 marks (5 x 1M + 4 x 2M = 9 Qs) [OFFICIAL]
 * - Remaining 9 CS core subjects: 72 marks (20 x 1M + 26 x 2M = 46 Qs) [OFFICIAL TOTAL]
 * - Total: 65 questions, 100 marks, 180 minutes [OFFICIAL]
 *
 * NOTE: Individual subject-level splits within the 72-mark core CS section,
 * topic-level splits inside Engineering Mathematics, and subsection splits inside
 * General Aptitude are INTERNAL ESTIMATES informed by recent PYQ trends —
 * NOT officially prescribed by GATE.
 */
export const OFFICIAL_PATTERN_MARKS = {
  generalAptitude: 15,
  engineeringMathematics: 13,
  coreCsSubjects: 72,
  total: 100,
  totalQuestions: 65,
  durationMinutes: 180,
};

export const DEFAULT_SUBJECT_BLUEPRINT = [
  { name: "General Aptitude", m1: 5, m2: 5, isEstimated: false },
  { name: "Engineering Mathematics", m1: 5, m2: 4, isEstimated: false },
  { name: "Digital Logic", m1: 2, m2: 2, isEstimated: true },
  { name: "Computer Organization and Architecture", m1: 2, m2: 3, isEstimated: true },
  { name: "Programming and Data Structures", m1: 3, m2: 4, isEstimated: true },
  { name: "Algorithms", m1: 2, m2: 4, isEstimated: true },
  { name: "Theory of Computation", m1: 2, m2: 3, isEstimated: true },
  { name: "Compiler Design", m1: 1, m2: 2, isEstimated: true },
  { name: "Operating System", m1: 3, m2: 3, isEstimated: true },
  { name: "Databases", m1: 3, m2: 2, isEstimated: true },
  { name: "Computer Networks", m1: 2, m2: 3, isEstimated: true },
];

// Internally estimated within-Engineering-Math topic distribution totaling 5x1M + 4x2M = 9 Qs, 13 Marks (NOT official)
export const EM_TOPIC_QUOTAS = {
  CS: [
    { topic: "Discrete Mathematics", m1: 3, m2: 2, isEstimated: true },
    { topic: "Linear Algebra", m1: 1, m2: 1, isEstimated: true },
    { topic: "Probability and Statistics", m1: 0, m2: 1, isEstimated: true },
    { topic: "Calculus", m1: 1, m2: 0, isEstimated: true },
  ],
};

// Internally estimated General Aptitude subsection distribution totaling 5x1M + 5x2M = 10 Qs, 15 Marks.
// Only the overall 15-mark (10 Q) General Aptitude allocation is officially prescribed by GATE.
export const GA_SUBSECTION_QUOTAS = [
  {
    name: "Verbal Aptitude (English & Reading Comprehension)",
    subtopics: ["Verbal Ability", "English Grammar", "Reading Comprehension"],
    m1: 2,
    m2: 1,
    isEstimated: true,
  },
  {
    name: "Quantitative Aptitude & Numerical Ability",
    subtopics: ["Quantitative Aptitude", "Numerical Ability"],
    m1: 1,
    m2: 2,
    isEstimated: true,
  },
  {
    name: "Analytical & Logical Reasoning",
    subtopics: ["Analytical Reasoning", "Logical Reasoning"],
    m1: 1,
    m2: 1,
    isEstimated: true,
  },
  {
    name: "Spatial Aptitude",
    subtopics: ["Spatial Aptitude"],
    m1: 1,
    m2: 1,
    isEstimated: true,
  },
];

export function isLegacyOutOfSyllabusName(text = "") {
  return /out of gate|removed from gate|legacy/i.test(String(text));
}

async function aggregateQuestionTaxonomy(stream = "CS") {
  const rows = await Question.aggregate([
    { $match: { isValidated: true } },
    {
      $group: {
        _id: { subject: "$subject", topic: "$topic", subtopic: "$subtopic" },
        count: { $sum: 1 },
      },
    },
    { $sort: { "_id.subject": 1, "_id.topic": 1, "_id.subtopic": 1 } },
  ]);

  const subjMap = new Map();
  // Seed with every official allowlist entry so syllabus structure is explicit & independent of bank gaps
  for (const [sName, topicsObj] of Object.entries(OFFICIAL_CS_2027_SYLLABUS)) {
    const tMap = new Map();
    for (const [tName, subs] of Object.entries(topicsObj)) {
      tMap.set(tName, subs.map((sb) => ({ subtopic: sb, count: 0 })));
    }
    subjMap.set(sName, tMap);
  }

  for (const r of rows) {
    const { subject, topic, subtopic } = r._id;
    if (!subjMap.has(subject)) subjMap.set(subject, new Map());
    const tMap = subjMap.get(subject);
    if (!tMap.has(topic)) tMap.set(topic, []);
    const list = tMap.get(topic);
    const existing = list.find((x) => x.subtopic === subtopic);
    if (existing) existing.count += r.count;
    else list.push({ subtopic, count: r.count });
  }
  return subjMap;
}

function buildSubjectListFromMap(subjMap, existingSubjects = [], stream = "CS") {
  const existingBySubj = new Map(existingSubjects.map((s) => [s.name, s]));
  const baseBp = DEFAULT_SUBJECT_BLUEPRINT;
  const weightMap = new Map(baseBp.map((b, idx) => [b.name, { ...b, order: idx }]));

  const allSubjNames = new Set([...subjMap.keys(), ...existingSubjects.map((s) => s.name)]);
  const merged = [];

  for (const sName of allSubjNames) {
    const prevS = existingBySubj.get(sName);
    const defW = weightMap.get(sName);
    const legacySubject = isLegacyOutOfSyllabusName(sName) || !isOfficialCs2027Subject(sName);
    const tMap = subjMap.get(sName) || new Map();
    const prevTopicsByName = new Map((prevS?.topics || []).map((t) => [t.name, t]));
    const allTopicNames = new Set([...tMap.keys(), ...prevTopicsByName.keys()]);

    const topics = [];
    for (const tName of allTopicNames) {
      const prevT = prevTopicsByName.get(tName);
      const bankSubs = tMap.get(tName) || [];
      const prevSubsByName = new Map((prevT?.subtopics || []).map((sb) => [sb.name, sb]));
      const allSubNames = new Set([...bankSubs.map((x) => x.subtopic), ...prevSubsByName.keys()]);

      const subtopics = [...allSubNames].map((sbName) => {
        const prevSb = prevSubsByName.get(sbName);
        const allowlisted = isOfficialCs2027Entry(sName, tName, sbName);
        return {
          name: sbName,
          // Unknown or non-allowlisted subtopics MUST default to disabled (never auto-enabled)
          enabled: prevSb !== undefined ? (allowlisted ? prevSb.enabled : false) : allowlisted,
        };
      });

      const hasAllowlistedSub = subtopics.some((sb) => isOfficialCs2027Entry(sName, tName, sb.name));
      topics.push({
        name: tName,
        enabled: prevT !== undefined ? (hasAllowlistedSub ? prevT.enabled : false) : hasAllowlistedSub,
        subtopics,
      });
    }

    merged.push({
      name: sName,
      enabled: prevS !== undefined ? (!legacySubject ? prevS.enabled : false) : !legacySubject,
      order: prevS?.order ?? defW?.order ?? (legacySubject ? 999 : 50),
      m1: prevS?.m1 ?? defW?.m1 ?? 0,
      m2: prevS?.m2 ?? defW?.m2 ?? 0,
      topics,
    });
  }

  merged.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name));
  return merged;
}

export async function getActiveSyllabusConfig() {
  const stream = "CS";
  const subjMap = await aggregateQuestionTaxonomy(stream);
  let doc = await SyllabusConfig.findOne({ stream });
  const defaultTitle = "GATE CSE 2027";

  if (!doc) {
    const subjects = buildSubjectListFromMap(subjMap, [], stream);
    try {
      doc = await SyllabusConfig.findOneAndUpdate(
        { stream },
        {
          $setOnInsert: {
            stream,
            examYear: 2027,
            title: defaultTitle,
            subjects,
            updatedBy: "System Default",
          },
        },
        { upsert: true, new: true }
      );
      return doc.toObject();
    } catch (err) {
      if (err?.code === 11000) {
        doc = await SyllabusConfig.findOne({ stream });
        if (doc) return doc.toObject();
      }
      throw err;
    }
  }

  // Merge in any newly added question bank subjects/subtopics without overriding user toggles
  const synced = buildSubjectListFromMap(subjMap, doc.toObject().subjects || [], stream);
  const changed = JSON.stringify(synced) !== JSON.stringify(doc.toObject().subjects || []);
  if (changed) {
    doc.subjects = synced;
    await doc.save();
  }
  return doc.toObject();
}

export async function resetSyllabusConfig(_stream = "CS", updatedBy = "Admin") {
  const stream = "CS";
  const subjMap = await aggregateQuestionTaxonomy(stream);
  const subjects = buildSubjectListFromMap(subjMap, [], stream);
  const defaultTitle = "GATE CSE 2027";
  const doc = await SyllabusConfig.findOneAndUpdate(
    { stream },
    {
      stream,
      examYear: 2027,
      title: defaultTitle,
      subjects,
      updatedBy,
    },
    { upsert: true, new: true }
  );
  return doc.toObject();
}

/**
 * Build MongoDB query clauses enforcing:
 * 1) Explicit csSyllabusEligible != false
 * 2) Explicit "CS" stream eligibility
 * 3) Explicit allowlist of enabled official GATE 2027 CS (subject, topic, subtopic) tuples
 * Unknown or newly discovered topics are excluded automatically.
 */
export function getInSyllabusMongoConditions(config) {
  return [
    { csSyllabusEligible: { $ne: false } },
    { streams: "CS" },
    buildOfficialAllowlistQuery(config),
  ];
}

export function buildBlueprintFromConfig(config) {
  const enabledSubjects = (config?.subjects || []).filter((s) => s.enabled);
  const sections = enabledSubjects.map((s) => ({
    subject: s.name,
    m1: s.m1,
    m2: s.m2,
    totalQs: s.m1 + s.m2,
    marks: s.m1 + 2 * s.m2,
    isEstimated: s.name !== "General Aptitude" && s.name !== "Engineering Mathematics",
  }));

  const totalQuestions = sections.reduce((acc, r) => acc + r.totalQs, 0);
  const totalMarks = sections.reduce((acc, r) => acc + r.marks, 0);

  return {
    stream: config?.stream || "CS",
    examYear: config?.examYear || 2027,
    syllabusTitle: config?.title || `GATE CSE ${config?.examYear || 2027}`,
    totalQuestions,
    totalMarks,
    durationMinutes: OFFICIAL_PATTERN_MARKS.durationMinutes,
    officialMarks: OFFICIAL_PATTERN_MARKS,
    sections,
    gaBreakdown: GA_SUBSECTION_QUOTAS.map((g) => ({
      name: g.name,
      m1: g.m1,
      m2: g.m2,
      totalQs: g.m1 + g.m2,
      marks: g.m1 + 2 * g.m2,
      isEstimated: true,
    })),
    emTopicWeights: EM_TOPIC_QUOTAS.CS.map((t) => ({ ...t, isEstimated: true })),
    quotaNote:
      "Only the 15M General Aptitude, 13M Engineering Mathematics, 72M core CS total, 65 questions, 100 marks, and 180-minute duration are officially prescribed by GATE 2027 CS. Subject/topic/subsection splits are internal estimates.",
  };
}
