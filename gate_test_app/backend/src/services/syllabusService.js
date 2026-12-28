import { Question } from "../models/Question.js";
import { SyllabusConfig } from "../models/SyllabusConfig.js";

export const DEFAULT_SUBJECT_BLUEPRINT = [
  { name: "General Aptitude", m1: 5, m2: 5 },
  { name: "Engineering Mathematics", m1: 4, m2: 5 },
  { name: "Digital Logic", m1: 2, m2: 2 },
  { name: "Computer Organization and Architecture", m1: 2, m2: 3 },
  { name: "Programming and Data Structures", m1: 3, m2: 4 },
  { name: "Algorithms", m1: 2, m2: 4 },
  { name: "Theory of Computation", m1: 2, m2: 3 },
  { name: "Compiler Design", m1: 2, m2: 1 },
  { name: "Operating System", m1: 3, m2: 3 },
  { name: "Databases", m1: 3, m2: 2 },
  { name: "Computer Networks", m1: 2, m2: 3 },
];

export const DEFAULT_DA_SUBJECT_BLUEPRINT = [
  { name: "General Aptitude", m1: 5, m2: 5 },
  { name: "Engineering Mathematics", m1: 7, m2: 10 },
  { name: "Machine Learning", m1: 4, m2: 6 },
  { name: "Programming and Data Structures", m1: 4, m2: 4 },
  { name: "Artificial Intelligence", m1: 3, m2: 4 },
  { name: "Databases", m1: 4, m2: 3 },
  { name: "Algorithms", m1: 3, m2: 3 },
];

export const EM_TOPIC_QUOTAS = {
  CS: [
    { topic: "Discrete Mathematics", m1: 2, m2: 3 },
    { topic: "Linear Algebra", m1: 1, m2: 1 },
    { topic: "Probability and Statistics", m1: 0, m2: 1 },
    { topic: "Calculus", m1: 1, m2: 0 },
  ],
};

export const GA_SUBSECTION_QUOTAS = [
  {
    name: "Verbal Aptitude (English & Reading Comprehension)",
    subtopics: ["Verbal Ability", "English Grammar", "Reading Comprehension"],
    m1: 2,
    m2: 1,
  },
  {
    name: "Quantitative Aptitude & Numerical Ability",
    subtopics: ["Quantitative Aptitude", "Numerical Ability"],
    m1: 1,
    m2: 2,
  },
  {
    name: "Analytical & Logical Reasoning",
    subtopics: ["Analytical Reasoning", "Logical Reasoning"],
    m1: 1,
    m2: 1,
  },
  { name: "Spatial Aptitude", subtopics: ["Spatial Aptitude"], m1: 1, m2: 1 },
];

export function isLegacyOutOfSyllabusName(text = "") {
  return /out of gate|removed from gate|legacy/i.test(String(text));
}

async function aggregateQuestionTaxonomy(stream = "CS") {
  const rows = await Question.aggregate([
    { $match: { isValidated: true, streams: stream } },
    {
      $group: {
        _id: { subject: "$subject", topic: "$topic", subtopic: "$subtopic" },
        count: { $sum: 1 },
      },
    },
    { $sort: { "_id.subject": 1, "_id.topic": 1, "_id.subtopic": 1 } },
  ]);

  const subjMap = new Map();
  for (const r of rows) {
    const { subject, topic, subtopic } = r._id;
    if (!subjMap.has(subject)) subjMap.set(subject, new Map());
    const tMap = subjMap.get(subject);
    if (!tMap.has(topic)) tMap.set(topic, []);
    tMap.get(topic).push({ subtopic, count: r.count });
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
    const legacySubject = isLegacyOutOfSyllabusName(sName);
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
        return {
          name: sbName,
          enabled: prevSb !== undefined ? prevSb.enabled : !isLegacyOutOfSyllabusName(sbName) && !legacySubject,
        };
      });

      topics.push({
        name: tName,
        enabled: prevT !== undefined ? prevT.enabled : !isLegacyOutOfSyllabusName(tName) && !legacySubject,
        subtopics,
      });
    }

    merged.push({
      name: sName,
      enabled: prevS !== undefined ? prevS.enabled : !legacySubject,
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
 * Build MongoDB query clauses that exclude any subject, topic, or subtopic marked out of syllabus.
 */
export function getInSyllabusMongoConditions(config) {
  const disabledSubjects = [];
  const disabledSubtopics = [];

  for (const s of config?.subjects || []) {
    if (!s.enabled) {
      disabledSubjects.push(s.name);
      continue;
    }
    for (const t of s.topics || []) {
      if (!t.enabled) {
        for (const sb of t.subtopics || []) {
          disabledSubtopics.push(sb.name);
        }
        continue;
      }
      for (const sb of t.subtopics || []) {
        if (!sb.enabled) {
          disabledSubtopics.push(sb.name);
        }
      }
    }
  }

  const clauses = [];
  if (disabledSubjects.length) clauses.push({ subject: { $nin: disabledSubjects } });
  if (disabledSubtopics.length) clauses.push({ subtopic: { $nin: disabledSubtopics } });
  return clauses;
}

export function buildBlueprintFromConfig(config) {
  const enabledSubjects = (config?.subjects || []).filter((s) => s.enabled);
  const sections = enabledSubjects.map((s) => ({
    subject: s.name,
    m1: s.m1,
    m2: s.m2,
    totalQs: s.m1 + s.m2,
    marks: s.m1 + 2 * s.m2,
  }));

  const totalQuestions = sections.reduce((acc, r) => acc + r.totalQs, 0);
  const totalMarks = sections.reduce((acc, r) => acc + r.marks, 0);

  return {
    stream: config?.stream || "CS",
    examYear: config?.examYear || 2027,
    syllabusTitle: config?.title || `GATE CSE ${config?.examYear || 2027}`,
    totalQuestions,
    totalMarks,
    durationMinutes: 180,
    sections,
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
