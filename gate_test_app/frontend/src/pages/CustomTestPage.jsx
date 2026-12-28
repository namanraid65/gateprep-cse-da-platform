import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { SlidersHorizontal, Play, CheckCircle2 } from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

export default function CustomTestPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const stream = "CS";
  const [syllabus, setSyllabus] = useState([]);
  const [subjects, setSubjects] = useState([]);
  const [topics, setTopics] = useState([]);
  const [subtopics, setSubtopics] = useState([]);
  const [difficulties, setDifficulties] = useState(["Easy", "Medium", "Hard"]);
  const [qtypes, setQtypes] = useState(["MCQ", "MSQ", "NAT"]);
  const [sourceTypes, setSourceTypes] = useState(["PYQ", "MANUAL_VERIFIED", "AI_GENERATED"]);
  const [questionCount, setQuestionCount] = useState(20);
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [negativeMarkingEnabled, setNegativeMarkingEnabled] = useState(true);
  const [natTolerance, setNatTolerance] = useState(0.005);
  const [availableCount, setAvailableCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest(`/questions/meta/syllabus?stream=${stream}`)
      .then((res) => setSyllabus(res.syllabus || []))
      .catch(console.error);
  }, [stream]);

  useEffect(() => {
    const params = new URLSearchParams();
    params.set("stream", stream);
    if (subjects.length) params.set("subjects", subjects.join("|"));
    if (topics.length) params.set("topics", topics.join("|"));
    if (subtopics.length) params.set("subtopics", subtopics.join("|"));
    if (difficulties.length) params.set("difficulties", difficulties.join("|"));
    if (qtypes.length) params.set("qtypes", qtypes.join("|"));
    if (sourceTypes.length) params.set("sourceTypes", sourceTypes.join("|"));

    apiRequest(`/questions/meta/count?${params.toString()}`)
      .then((r) => setAvailableCount(r.available || 0))
      .catch(() => setAvailableCount(0));
  }, [stream, subjects, topics, subtopics, difficulties, qtypes, sourceTypes]);

  const toggleVal = (list, setFn, val) => {
    setFn(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const availableTopics = syllabus
    .filter((s) => !subjects.length || subjects.includes(s.subject))
    .flatMap((s) => s.topics.map((t) => ({ ...t, subject: s.subject })));

  const availableSubtopics = availableTopics
    .filter((t) => !topics.length || topics.includes(t.topic))
    .flatMap((t) => t.subtopics.map((sb) => ({ ...sb, topic: t.topic })));

  const handleLaunch = async (e) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await apiRequest("/tests/start", {
        method: "POST",
        body: {
          mode: "CUSTOM",
          stream,
          subjects,
          topics,
          subtopics,
          difficulties,
          qtypes,
          sourceTypes,
          questionCount: Math.min(questionCount, Math.max(availableCount, 1)),
          durationMinutes,
          negativeMarkingEnabled,
          natTolerance,
          title: `Custom GATE ${stream} Exam (${Math.min(questionCount, availableCount)} Qs)`,
        },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <AppShell title="Custom Test Generator">
      <form onSubmit={handleLaunch} className="space-y-6">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div className="flex items-center gap-2.5">
              <SlidersHorizontal className="w-5 h-5 text-blue-700" />
              <div>
                <h2 className="font-bold text-slate-900 dark:text-white">Configure Custom Examination</h2>
                <p className="text-xs text-slate-500">Pick subjects, difficulty, question types, source, and timing.</p>
              </div>
            </div>
            <div className="px-3.5 py-2 rounded-lg bg-blue-50 dark:bg-blue-950/60 border border-blue-200 dark:border-blue-900 text-xs font-bold text-blue-900 dark:text-blue-200 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600" />
              {availableCount} matching questions available
            </div>
          </div>

          {error && <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">{error}</div>}

          {/* Counts & Config */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1">Exam Stream</label>
              <div className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-xs font-bold">
                GATE CSE (Computer Science)
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Number of Questions (1–100)</label>
              <input
                type="number"
                min={1}
                max={100}
                value={questionCount}
                onChange={(e) => setQuestionCount(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Duration (minutes)</label>
              <input
                type="number"
                min={1}
                max={240}
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">NAT Numerical Tolerance (±)</label>
              <input
                type="number"
                step="0.001"
                min={0}
                max={5}
                value={natTolerance}
                onChange={(e) => setNatTolerance(Number(e.target.value))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              />
            </div>
          </div>

          {/* Subjects */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Subjects (leave unselected for all)
              </label>
              {subjects.length > 0 && (
                <button type="button" onClick={() => { setSubjects([]); setTopics([]); setSubtopics([]); }} className="text-xs text-blue-700 hover:underline">
                  Clear Subjects
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              {syllabus.map((s) => (
                <button
                  key={s.subject}
                  type="button"
                  onClick={() => toggleVal(subjects, setSubjects, s.subject)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                    subjects.includes(s.subject)
                      ? "bg-blue-900 text-white border-blue-900"
                      : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                  }`}
                >
                  {s.subject} ({s.count})
                </button>
              ))}
            </div>
          </div>

          {/* Topics */}
          {availableTopics.length > 0 && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                2. Topics (optional refinement)
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-1">
                {availableTopics.map((t) => (
                  <button
                    key={`${t.subject}-${t.topic}`}
                    type="button"
                    onClick={() => toggleVal(topics, setTopics, t.topic)}
                    className={`px-2.5 py-1 rounded text-xs font-medium border transition ${
                      topics.includes(t.topic)
                        ? "bg-indigo-700 text-white border-indigo-700"
                        : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {t.topic} ({t.count})
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Subtopics */}
          {topics.length > 0 && availableSubtopics.length > 0 && (
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                3. Subtopics
              </label>
              <div className="flex flex-wrap gap-1.5 max-h-36 overflow-y-auto p-1">
                {availableSubtopics.map((sb) => (
                  <button
                    key={`${sb.topic}-${sb.subtopic}`}
                    type="button"
                    onClick={() => toggleVal(subtopics, setSubtopics, sb.subtopic)}
                    className={`px-2.5 py-1 rounded text-xs font-medium border transition ${
                      subtopics.includes(sb.subtopic)
                        ? "bg-teal-700 text-white border-teal-700"
                        : "bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {sb.subtopic} ({sb.count})
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Difficulty, Qtypes, Source, Marking */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5 pt-2">
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Difficulty</label>
              <div className="flex gap-2">
                {["Easy", "Medium", "Hard"].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => toggleVal(difficulties, setDifficulties, d)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border ${
                      difficulties.includes(d) ? "bg-slate-900 dark:bg-blue-600 text-white border-transparent" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Question Types</label>
              <div className="flex gap-2">
                {["MCQ", "MSQ", "NAT"].map((qt) => (
                  <button
                    key={qt}
                    type="button"
                    onClick={() => toggleVal(qtypes, setQtypes, qt)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border ${
                      qtypes.includes(qt) ? "bg-slate-900 dark:bg-blue-600 text-white border-transparent" : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {qt}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Question Source</label>
              <div className="flex gap-1.5">
                {[
                  { id: "PYQ", label: "PYQ" },
                  { id: "MANUAL_VERIFIED", label: "Manual" },
                  { id: "AI_GENERATED", label: "AI Valid" },
                ].map((src) => (
                  <button
                    key={src.id}
                    type="button"
                    onClick={() => toggleVal(sourceTypes, setSourceTypes, src.id)}
                    className={`flex-1 py-1.5 rounded-lg text-xs font-semibold border ${
                      sourceTypes.includes(src.id)
                        ? "bg-slate-900 dark:bg-blue-600 text-white border-transparent"
                        : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                    }`}
                  >
                    {src.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Negative Marking</label>
              <button
                type="button"
                onClick={() => setNegativeMarkingEnabled((v) => !v)}
                className={`w-full py-1.5 px-3 rounded-lg text-xs font-semibold border transition ${
                  negativeMarkingEnabled
                    ? "bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-300 dark:border-emerald-800"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 border-slate-300"
                }`}
              >
                {negativeMarkingEnabled ? "Official (-1/3, -2/3)" : "Practice (No Neg)"}
              </button>
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end">
            <button
              type="submit"
              disabled={busy || availableCount === 0}
              className="px-6 py-3 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-sm font-bold flex items-center gap-2 transition disabled:opacity-50"
            >
              <Play className="w-4 h-4" />
              {busy ? "Building Timed Exam..." : "Start Custom Exam"}
            </button>
          </div>
        </div>
      </form>
    </AppShell>
  );
}
