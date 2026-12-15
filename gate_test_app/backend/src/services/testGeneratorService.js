import { Question } from "../models/Question.js";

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
 * Compute default negative marks per GATE rules:
 * 1M MCQ -> 1/3, 2M MCQ -> 2/3, MSQ/NAT -> 0
 */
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
 * Generate a 65-question / 100-mark official GATE pattern mock test:
 * - General Aptitude: 5 x 1M + 5 x 2M = 10 Qs, 15 Marks
 * - Technical Section: 25 x 1M + 30 x 2M = 55 Qs, 85 Marks
 * Total = 65 Qs, 100 Marks, 180 minutes
 */
export async function generateFullMockQuestions({ stream = "CS", selectedSubjects = [] }) {
  const baseFilter = { isValidated: true, streams: stream };

  const ga1 = await Question.find({ ...baseFilter, subject: "General Aptitude", marks: 1 }).lean();
  const ga2 = await Question.find({ ...baseFilter, subject: "General Aptitude", marks: 2 }).lean();

  const pickedGa1 = sampleWeighted(ga1, 5);
  const pickedGa2 = sampleWeighted(ga2, 5);

  const techSubjects =
    selectedSubjects && selectedSubjects.length > 0
      ? selectedSubjects.filter((s) => s !== "General Aptitude")
      : undefined;

  const techFilter1 = {
    ...baseFilter,
    subject: techSubjects ? { $in: techSubjects } : { $ne: "General Aptitude" },
    marks: 1,
  };
  const techFilter2 = {
    ...baseFilter,
    subject: techSubjects ? { $in: techSubjects } : { $ne: "General Aptitude" },
    marks: 2,
  };

  let tech1 = await Question.find(techFilter1).lean();
  let tech2 = await Question.find(techFilter2).lean();

  // Balance across technical subjects if available
  const pickBalanced = (pool, needed) => {
    if (pool.length <= needed) return shuffle(pool);
    const bySubj = new Map();
    for (const q of shuffle(pool)) {
      if (!bySubj.has(q.subject)) bySubj.set(q.subject, []);
      bySubj.get(q.subject).push(q);
    }
    const result = [];
    const keys = shuffle([...bySubj.keys()]);
    let round = 0;
    while (result.length < needed) {
      let addedAny = false;
      for (const k of keys) {
        const list = bySubj.get(k);
        if (round < list.length && result.length < needed) {
          result.push(list[round]);
          addedAny = true;
        }
      }
      if (!addedAny) break;
      round++;
    }
    return result;
  };

  const pickedTech1 = pickBalanced(tech1, 25);
  const pickedTech2 = pickBalanced(tech2, 30);

  // Fallback if filtered subset has slightly fewer 1M or 2M (e.g. DA curated bank or subset)
  const usedIds = new Set([...pickedGa1, ...pickedGa2, ...pickedTech1, ...pickedTech2].map((q) => q._id.toString()));
  if (pickedTech1.length + pickedTech2.length < 55) {
    const anyTech = await Question.find({
      isValidated: true,
      subject: { $ne: "General Aptitude" },
      ...(techSubjects ? { subject: { $in: techSubjects } } : {}),
    }).lean();
    for (const q of shuffle(anyTech)) {
      if (pickedTech1.length + pickedTech2.length >= 55) break;
      if (!usedIds.has(q._id.toString())) {
        usedIds.add(q._id.toString());
        if (q.marks === 1) pickedTech1.push(q);
        else pickedTech2.push(q);
      }
    }
  }

  return [...pickedGa1, ...pickedGa2, ...pickedTech1, ...pickedTech2];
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
    const qs = await Question.find({ paperId, isValidated: true })
      .sort({ qOrder: 1 })
      .lean();
    return qs;
  }

  if (mode === "FULL_MOCK") {
    return generateFullMockQuestions({ stream, selectedSubjects: subjects });
  }

  const query = { isValidated: true };
  if (stream && mode !== "CUSTOM") {
    query.streams = stream;
  } else if (stream && params.strictStream !== false && subjects.length === 0) {
    query.streams = stream;
  }
  if (subjects.length) query.subject = { $in: subjects };
  if (topics.length) query.topic = { $in: topics };
  if (subtopics.length) query.subtopic = { $in: subtopics };
  if (difficulties.length) query.difficulty = { $in: difficulties };
  if (qtypes.length) query.qtype = { $in: qtypes };
  if (sourceTypes.length) query.sourceType = { $in: sourceTypes };

  let pool = await Question.find(query).lean();

  // If DA filter with subtopics/subjects overlaps CS bank without stream tag, relax stream constraint when specific subtopics chosen
  if (pool.length === 0 && (subjects.length || topics.length || subtopics.length)) {
    delete query.streams;
    pool = await Question.find(query).lean();
  }

  return sampleWeighted(pool, Math.min(questionCount, pool.length));
}
