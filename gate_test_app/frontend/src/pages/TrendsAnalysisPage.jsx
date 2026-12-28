import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  TrendingUp,
  Flame,
  Play,
  BarChart3,
  Award,
  Layers,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";

export default function TrendsAnalysisPage() {
  const navigate = useNavigate();
  const [years, setYears] = useState(5);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState({});
  const [startingKey, setStartingKey] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    apiRequest(`/questions/meta/weightage-analysis?years=${years}`)
      .then((res) => {
        setData(res);
        const exp = {};
        for (const s of res.subjects || []) exp[s.subject] = true;
        setExpanded(exp);
      })
      .catch((e) => setError(e.message || "Failed to load trend analysis"))
      .finally(() => setLoading(false));
  }, [years]);

  const launchSubtopicDrill = async (row) => {
    const key = `${row.subject}::${row.subtopic}`;
    setStartingKey(key);
    setError("");
    try {
      const res = await apiRequest("/tests/start", {
        method: "POST",
        body: {
          mode: "TOPIC",
          stream: "CS",
          subjects: [row.subject],
          topics: [row.topic],
          subtopics: [row.subtopic],
          questionCount: Math.min(15, Math.max(1, row.totalQs || 10)),
          durationMinutes: 30,
          title: `High-Yield Drill: ${row.subtopic}`,
        },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message || "Could not start drill");
      setStartingKey("");
    }
  };

  if (loading && !data) {
    return (
      <AppShell title="5-Year PYQ Weightage & High-Chance Subtopics">
        <div className="py-16 text-center text-sm text-slate-500">
          Analyzing historical GATE CSE papers...
        </div>
      </AppShell>
    );
  }

  const tier1 = (data?.highProbabilitySubtopics || []).filter((s) => s.appearancePct >= 85);
  const tier1Marks = tier1.reduce((acc, s) => acc + s.avgMarks, 0);

  const chartData = (data?.subjects || []).map((s) => ({
    name:
      s.subject === "Computer Organization and Architecture"
        ? "COA"
        : s.subject === "Programming and Data Structures"
        ? "Prog & DS"
        : s.subject === "Engineering Mathematics"
        ? "Engg Math"
        : s.subject === "Theory of Computation"
        ? "TOC"
        : s.subject === "Computer Networks"
        ? "CN"
        : s.subject === "Operating System"
        ? "OS"
        : s.subject === "Compiler Design"
        ? "Compiler"
        : s.subject === "General Aptitude"
        ? "Aptitude"
        : s.subject,
    avgMarks: s.avgMarks,
    tenYearAvg: s.tenYearAvgMarks,
    maxMarks: s.maxMarks,
  }));

  return (
    <AppShell title="5-Year PYQ Weightage & High-Chance Subtopics">
      <div className="space-y-6">
        {/* Top Banner & Window Selector */}
        <div className="bg-gradient-to-r from-blue-950 via-indigo-950 to-slate-900 text-white rounded-2xl p-6 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 text-[11px] font-semibold">
              <TrendingUp className="w-3.5 h-3.5 text-emerald-300" /> Data-Driven GATE CSE Analysis ({data?.fromYear}–{data?.toYear} · {data?.paperCount} Full Papers)
            </div>
            <h2 className="text-xl font-bold">Subject Marks Estimate &amp; High-Probability Subtopics</h2>
            <p className="text-xs text-blue-100 leading-relaxed">
              Computed directly from your official GATE CSE previous-year papers ({data?.papers?.join(", ")}).
              Focus first on subtopics appearing in <strong>87.5%–100%</strong> of recent papers for maximum score ROI.
            </p>
          </div>

          <div className="flex items-center gap-2 bg-white/10 p-1 rounded-xl">
            {[5, 10].map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => setYears(y)}
                className={`px-3.5 py-2 rounded-lg text-xs font-bold transition ${
                  years === y
                    ? "bg-emerald-500 text-slate-950"
                    : "text-white hover:bg-white/10"
                }`}
              >
                Last {y} Years
              </button>
            ))}
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>
        )}

        {/* KPI Highlights */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 min-w-0">
          <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-500 uppercase">Papers Analyzed ({years}Y)</div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
              {data?.paperCount || 0} Full Papers
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Years {data?.fromYear} – {data?.toYear} (100 Marks each)
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-500 uppercase">Ultra-High-Chance Subtopics (≥85%)</div>
            <div className="text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
              {tier1.length} Subtopics
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              Cover ~<strong>{tier1Marks.toFixed(1)} Marks / paper</strong> cleanly
            </div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div className="text-xs font-semibold text-slate-500 uppercase">Highest Avg Technical Subject</div>
            <div className="text-xl font-bold text-blue-800 dark:text-blue-300 mt-1 truncate">
              {(data?.subjects || [])[0]?.subject || "—"}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">
              {(data?.subjects || [])[0]?.avgMarks || 0}M avg · Est. {(data?.subjects || [])[0]?.estMarksRange || "—"}
            </div>
          </div>
        </div>

        {/* Bar Chart + Subject Est Marks Table */}
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
          <div className="lg:col-span-2 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="font-bold text-sm flex items-center gap-2 mb-4">
              <BarChart3 className="w-4 h-4 text-blue-700" /> {years}-Year vs. 10-Year Avg Marks
            </h3>
            <div className="h-80 min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ top: 5, right: 16, left: 20, bottom: 5 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis type="number" tick={{ fontSize: 11 }} />
                  <YAxis dataKey="name" type="category" width={78} tick={{ fontSize: 10 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="avgMarks" name={`${years}Y Avg Marks`} fill="#1e3a8a" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                  {years !== 10 && (
                    <Bar dataKey="tenYearAvg" name="10Y Avg Marks" fill="#94a3b8" radius={[0, 4, 4, 0]} isAnimationActive={false} />
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="lg:col-span-3 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 overflow-x-auto">
            <h3 className="font-bold text-sm flex items-center gap-2 mb-3">
              <Award className="w-4 h-4 text-amber-500" /> Estimated Marks Breakdown by Subject ({data?.fromYear}–{data?.toYear})
            </h3>
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">Subject</th>
                  <th className="py-2 px-2 text-right">{years}Y Avg</th>
                  <th className="py-2 px-2 text-right">10Y Avg</th>
                  <th className="py-2 px-2 text-center">Min–Max</th>
                  <th className="py-2 px-2 text-center">Trend</th>
                  <th className="py-2 pl-2 text-right">Est. Expected</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {(data?.subjects || []).map((s) => (
                  <tr key={s.subject} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{s.subject}</td>
                    <td className="py-2.5 px-2 text-right font-bold text-blue-800 dark:text-blue-300">{s.avgMarks}M</td>
                    <td className="py-2.5 px-2 text-right text-slate-500">{s.tenYearAvgMarks}M</td>
                    <td className="py-2.5 px-2 text-center text-slate-600 dark:text-slate-300">
                      {s.minMarks}–{s.maxMarks}M
                    </td>
                    <td className="py-2.5 px-2 text-center">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          s.trend === "Rising"
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                            : s.trend === "Fixed"
                            ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                            : s.trend === "Lower"
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                            : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {s.trend}
                      </span>
                    </td>
                    <td className="py-2.5 pl-2 text-right font-bold text-emerald-700 dark:text-emerald-400">
                      {s.estMarksRange}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* High-Chance Must-Prepare Subtopics Leaderboard */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="font-bold text-sm flex items-center gap-2 text-slate-900 dark:text-white">
              <Flame className="w-4 h-4 text-rose-500" /> Highest-Probability Subtopics ({years}-Year Appearance ≥ 60%)
            </h3>
            <p className="text-xs text-slate-500">
              Ranked by how consistently each subtopic appeared across the {data?.paperCount} recent GATE papers and average marks yielded.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(data?.highProbabilitySubtopics || []).slice(0, 24).map((row) => {
              const key = `${row.subject}::${row.subtopic}`;
              const isGuaranteed = row.appearancePct >= 99;
              return (
                <div
                  key={`${row.subject}::${row.topic}::${row.subtopic}`}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 flex flex-col justify-between gap-2.5 hover:border-blue-400 transition"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                          isGuaranteed
                            ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                            : row.appearancePct >= 80
                            ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                            : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                        }`}
                      >
                        {row.appearancePct}% ({row.paperHits}/{row.paperCount} papers)
                      </span>
                      <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                        ~{row.avgMarks}M/paper
                      </span>
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white leading-snug">
                      {row.subtopic}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {row.subject}
                      {row.topic && row.topic !== row.subject ? ` · ${row.topic}` : ""} ({row.totalQs} Qs)
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={startingKey === key}
                    onClick={() => launchSubtopicDrill(row)}
                    className="w-full py-1.5 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-blue-900 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                  >
                    <Play className="w-3 h-3" />
                    {startingKey === key ? "Starting..." : "Practice High-Yield Drill"}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Complete Subject-by-Subject Subtopic Breakdown */}
        <div className="space-y-3">
          <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
            <Layers className="w-4 h-4 text-blue-700" /> All Subtopics Ranked per Subject ({years}-Year Data)
          </h3>
          {(data?.subjects || []).map((s) => {
            const isOpen = !!expanded[s.subject];
            return (
              <div
                key={s.subject}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setExpanded((p) => ({ ...p, [s.subject]: !p[s.subject] }))}
                  className="w-full px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/40 text-left"
                >
                  <div className="flex items-center gap-2.5">
                    {isOpen ? <ChevronDown className="w-4 h-4 text-blue-700" /> : <ChevronRight className="w-4 h-4 text-slate-400" />}
                    <span className="font-bold text-sm text-slate-900 dark:text-white">{s.subject}</span>
                    <span className="text-xs text-slate-500">({s.subtopics.length} subtopics)</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <span className="font-semibold text-blue-800 dark:text-blue-300">Avg: {s.avgMarks}M</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">Est: {s.estMarksRange}</span>
                  </div>
                </button>

                {isOpen && (
                  <div className="p-4 overflow-x-auto border-t border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="py-1.5 pr-3">Subtopic</th>
                          <th className="py-1.5 px-2 text-center">Paper Chance</th>
                          <th className="py-1.5 px-2 text-right">Avg Marks/Paper</th>
                          <th className="py-1.5 px-2 text-right">Total PYQs</th>
                          <th className="py-1.5 pl-2 text-right">Drill</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {s.subtopics.map((st) => {
                          const key = `${st.subject}::${st.subtopic}`;
                          return (
                            <tr key={`${st.topic}::${st.subtopic}`}>
                              <td className="py-2 pr-3 font-medium text-slate-800 dark:text-slate-200">
                                {st.subtopic}
                                {st.topic && st.topic !== st.subject && (
                                  <span className="text-[11px] text-slate-400 ml-1.5">({st.topic})</span>
                                )}
                              </td>
                              <td className="py-2 px-2 text-center">
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    st.appearancePct >= 85
                                      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                                      : st.appearancePct >= 60
                                      ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300"
                                      : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                                  }`}
                                >
                                  {st.appearancePct}% ({st.paperHits}/{st.paperCount})
                                </span>
                              </td>
                              <td className="py-2 px-2 text-right font-bold">{st.avgMarks}M</td>
                              <td className="py-2 px-2 text-right text-slate-500">
                                {st.totalQs} Qs ({st.totalMarks}M)
                              </td>
                              <td className="py-2 pl-2 text-right">
                                <button
                                  type="button"
                                  disabled={startingKey === key}
                                  onClick={() => launchSubtopicDrill(st)}
                                  className="px-2.5 py-1 rounded bg-blue-900 hover:bg-blue-800 text-white text-[11px] font-semibold"
                                >
                                  {startingKey === key ? "..." : "Practice"}
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </AppShell>
  );
}
