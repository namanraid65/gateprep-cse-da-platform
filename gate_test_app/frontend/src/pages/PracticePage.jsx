import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronDown, ChevronRight, Play, Layers, BookOpen } from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

export default function PracticePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const stream = "CS";

  const [syllabus, setSyllabus] = useState([]);
  const [expanded, setExpanded] = useState({});
  const [trendMap, setTrendMap] = useState({ subjects: {}, subtopics: {} });
  const [loading, setLoading] = useState(true);
  const [startingId, setStartingId] = useState("");
  const [qCount, setQCount] = useState(15);
  const [durationMins, setDurationMins] = useState(30);
  const [difficultyFilter, setDifficultyFilter] = useState("");
  const [qtypeFilter, setQtypeFilter] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiRequest(`/questions/meta/syllabus?stream=${stream}`),
      apiRequest(`/questions/meta/weightage-analysis?years=5`).catch(() => null),
    ])
      .then(([res, tr]) => {
        const list = res.syllabus || [];
        setSyllabus(list);
        const allOpen = {};
        for (const s of list) {
          allOpen[s.subject] = true;
        }
        setExpanded(allOpen);
        if (tr?.subjects) {
          const sMap = {};
          const stMap = {};
          for (const s of tr.subjects) {
            sMap[s.subject] = s;
            for (const st of s.subtopics || []) {
              stMap[`${s.subject}::${st.subtopic}`] = st;
            }
          }
          setTrendMap({ subjects: sMap, subtopics: stMap });
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [stream]);

  const startPractice = async (payload, key) => {
    setError("");
    setStartingId(key);
    try {
      const res = await apiRequest("/tests/start", {
        method: "POST",
        body: {
          stream,
          questionCount: qCount,
          durationMinutes: durationMins,
          negativeMarkingEnabled: true,
          ...(difficultyFilter ? { difficulties: [difficultyFilter] } : {}),
          ...(qtypeFilter ? { qtypes: [qtypeFilter] } : {}),
          ...payload,
        },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message);
      setStartingId("");
    }
  };

  return (
    <AppShell title={`Topic & Subject Practice — GATE ${stream}`}>
      <div className="space-y-6">
        {/* Global Practice Test Controls */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">Practice Session Settings</h2>
            <p className="text-xs text-slate-500">Applies to any Subject, Topic, or Subtopic test launched below.</p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <label className="text-xs font-semibold flex items-center gap-2">
              Questions:
              <select
                value={qCount}
                onChange={(e) => setQCount(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              >
                {[5, 10, 15, 20, 30, 50].map((n) => (
                  <option key={n} value={n}>{n} Qs</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold flex items-center gap-2">
              Duration:
              <select
                value={durationMins}
                onChange={(e) => setDurationMins(Number(e.target.value))}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              >
                {[10, 15, 20, 30, 45, 60, 90].map((m) => (
                  <option key={m} value={m}>{m} mins</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold flex items-center gap-2">
              Difficulty:
              <select
                value={difficultyFilter}
                onChange={(e) => setDifficultyFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              >
                <option value="">All Levels</option>
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </label>
            <label className="text-xs font-semibold flex items-center gap-2">
              Type:
              <select
                value={qtypeFilter}
                onChange={(e) => setQtypeFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
              >
                <option value="">All Types</option>
                <option value="MCQ">MCQ</option>
                <option value="MSQ">MSQ</option>
                <option value="NAT">NAT</option>
              </select>
            </label>
            {syllabus.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  const anyClosed = syllabus.some((s) => !expanded[s.subject]);
                  const next = {};
                  for (const s of syllabus) next[s.subject] = anyClosed;
                  setExpanded(next);
                }}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 text-xs font-semibold"
              >
                {syllabus.some((s) => !expanded[s.subject]) ? "Expand All Subtopics" : "Collapse All"}
              </button>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-16 text-center text-sm text-slate-500">Loading GATE {stream} syllabus tree...</div>
        ) : (
          <div className="space-y-4">
            {syllabus.map((subjObj) => {
              const isOpen = !!expanded[subjObj.subject];
              const subtopicCount = subjObj.topics.reduce((acc, t) => acc + (t.subtopics?.length || 0), 0);
              return (
                <div
                  key={subjObj.subject}
                  className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden shadow-xs"
                >
                  <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/40">
                    <button
                      type="button"
                      onClick={() => setExpanded((p) => ({ ...p, [subjObj.subject]: !p[subjObj.subject] }))}
                      className="flex items-center gap-2.5 text-left"
                    >
                      {isOpen ? <ChevronDown className="w-4 h-4 text-blue-700" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-slate-900 dark:text-white text-sm sm:text-base">{subjObj.subject}</span>
                          {trendMap.subjects[subjObj.subject] && (
                            <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 text-[10px] font-bold">
                              5Y Avg: {trendMap.subjects[subjObj.subject].avgMarks}M · Est. {trendMap.subjects[subjObj.subject].estMarksRange}
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500">
                          {subjObj.topics.length > 1 ? `${subjObj.topics.length} topics · ` : ""}
                          {subtopicCount} subtopic{subtopicCount === 1 ? "" : "s"} · {subjObj.count} verified questions
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={startingId === subjObj.subject}
                      onClick={() =>
                        startPractice(
                          { mode: "SUBJECT", subjects: [subjObj.subject], title: `Subject Test: ${subjObj.subject}` },
                          subjObj.subject
                        )
                      }
                      className="px-3.5 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-1.5 transition"
                    >
                      <Play className="w-3.5 h-3.5" />
                      {startingId === subjObj.subject ? "Starting..." : "Start Subject Test"}
                    </button>
                  </div>

                  {isOpen && (
                    <div className="p-5 space-y-5 border-t border-slate-200 dark:border-slate-800">
                      {subjObj.topics.map((topObj) => {
                        const showTopicHeader = subjObj.topics.length > 1 || topObj.topic !== subjObj.subject;
                        return (
                          <div key={topObj.topic} className="space-y-2.5">
                            {showTopicHeader && (
                              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100 dark:border-slate-800">
                                <div className="flex items-center gap-2 font-semibold text-sm text-slate-800 dark:text-slate-200">
                                  <Layers className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                                  <span>{topObj.topic}</span>
                                  <span className="text-xs font-normal text-slate-500">
                                    ({topObj.subtopics.length} subtopics · {topObj.count} Qs)
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  disabled={startingId === `${subjObj.subject}::${topObj.topic}`}
                                  onClick={() =>
                                    startPractice(
                                      {
                                        mode: "TOPIC",
                                        subjects: [subjObj.subject],
                                        topics: [topObj.topic],
                                        title: `Topic Test: ${topObj.topic}`,
                                      },
                                      `${subjObj.subject}::${topObj.topic}`
                                    )
                                  }
                                  className="px-2.5 py-1 rounded bg-blue-50 dark:bg-blue-950/60 hover:bg-blue-100 text-blue-800 dark:text-blue-300 text-xs font-semibold"
                                >
                                  Practice Full Topic
                                </button>
                              </div>
                            )}

                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                            {topObj.subtopics.map((subObj) => {
                              const k = `${subjObj.subject}::${topObj.topic}::${subObj.subtopic}`;
                              return (
                                <div
                                  key={subObj.subtopic}
                                  className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-blue-600 transition flex flex-col justify-between gap-2"
                                >
                                  <div>
                                    <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 flex items-start gap-1.5">
                                      <BookOpen className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                      <span>{subObj.subtopic}</span>
                                    </div>
                                    <div className="mt-1.5 flex flex-wrap gap-1.5 text-[10px] text-slate-500">
                                      <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">{subObj.count} Qs</span>
                                      {trendMap.subtopics[`${subjObj.subject}::${subObj.subtopic}`]?.appearancePct >= 60 && (
                                        <span
                                          className={`px-1.5 py-0.5 rounded font-bold ${
                                            trendMap.subtopics[`${subjObj.subject}::${subObj.subtopic}`].appearancePct >= 85
                                              ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                              : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                                          }`}
                                          title="5-Year Paper Appearance Rate & Average Marks"
                                        >
                                          {trendMap.subtopics[`${subjObj.subject}::${subObj.subtopic}`].appearancePct}% 5Y (~
                                          {trendMap.subtopics[`${subjObj.subject}::${subObj.subtopic}`].avgMarks}M)
                                        </span>
                                      )}
                                      <span>MCQ {subObj.mcq}</span>
                                      {subObj.msq > 0 && <span>MSQ {subObj.msq}</span>}
                                      {subObj.nat > 0 && <span>NAT {subObj.nat}</span>}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={startingId === k}
                                    onClick={() =>
                                      startPractice(
                                        {
                                          mode: "TOPIC",
                                          subjects: [subjObj.subject],
                                          topics: [topObj.topic],
                                          subtopics: [subObj.subtopic],
                                          questionCount: Math.min(qCount, subObj.count),
                                          title: `Subtopic: ${subObj.subtopic}`,
                                        },
                                        k
                                      )
                                    }
                                    className="w-full py-1.5 rounded bg-slate-900 dark:bg-slate-800 hover:bg-blue-900 text-white text-xs font-semibold transition"
                                  >
                                    {startingId === k ? "Launching..." : `Attempt (${Math.min(qCount, subObj.count)} Qs)`}
                                  </button>
                                </div>
                              );
                            })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
