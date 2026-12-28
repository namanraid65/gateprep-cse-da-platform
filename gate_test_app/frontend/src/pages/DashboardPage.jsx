import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ClipboardCheck,
  TrendingUp,
  Trophy,
  Target,
  AlertTriangle,
  ArrowRight,
  Play,
  BookOpen,
  BrainCircuit,
  Bot,
  CalendarCheck2,
  Search,
  Sparkles,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [recs, setRecs] = useState([]);
  const [recQuery, setRecQuery] = useState("");
  const [recLoading, setRecLoading] = useState(true);

  useEffect(() => {
    apiRequest("/analytics/overview")
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
    apiRequest("/ai/recommendations")
      .then((r) => setRecs(r.recommendations || []))
      .catch(() => {})
      .finally(() => setRecLoading(false));
  }, []);

  const handleSemanticSearch = async (e) => {
    e.preventDefault();
    if (!recQuery.trim()) return;
    setRecLoading(true);
    try {
      const res = await apiRequest("/ai/recommendations/search", {
        method: "POST",
        body: { query: recQuery.trim(), topK: 6 },
      });
      setRecs(res.results || []);
    } catch {
      // keep existing
    } finally {
      setRecLoading(false);
    }
  };

  if (loading) {
    return (
      <AppShell title="Dashboard">
        <div className="py-16 text-center text-sm text-slate-500">Loading performance telemetry...</div>
      </AppShell>
    );
  }

  const kpis = data?.kpis || {};
  const cards = [
    { label: "Tests Attempted", value: kpis.totalTests || 0, sub: `${kpis.totalQuestionsSolved || 0} Qs answered`, icon: ClipboardCheck, tone: "text-blue-700 bg-blue-50 dark:bg-blue-950/60 dark:text-blue-300" },
    { label: "Average Score", value: `${kpis.averageScorePct || 0}%`, sub: "Across completed tests", icon: TrendingUp, tone: "text-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-300" },
    { label: "Best Score", value: `${kpis.bestScorePct || 0}%`, sub: "Personal benchmark", icon: Trophy, tone: "text-amber-700 bg-amber-50 dark:bg-amber-950/60 dark:text-amber-300" },
    { label: "Overall Accuracy", value: `${kpis.overallAccuracy || 0}%`, sub: "Correct / Attempted", icon: Target, tone: "text-emerald-700 bg-emerald-50 dark:bg-emerald-950/60 dark:text-emerald-300" },
  ];

  return (
    <AppShell title={`Welcome back, ${user?.name?.split(" ")[0] || "Aspirant"}`}>
      <div className="space-y-6">
        {/* KPI Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {cards.map((c) => {
            const Icon = c.icon;
            return (
              <div key={c.label} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 uppercase tracking-wider">{c.label}</span>
                  <div className={`p-2 rounded-lg ${c.tone}`}>
                    <Icon className="w-4 h-4" />
                  </div>
                </div>
                <div className="text-2xl font-bold text-slate-900 dark:text-white">{c.value}</div>
                <div className="text-xs text-slate-500 mt-1">{c.sub}</div>
              </div>
            );
          })}
        </div>

        {/* Preparation Progress + Quick Launch */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h2 className="font-bold text-slate-900 dark:text-white">Subject-Wise Accuracy (%)</h2>
                <p className="text-xs text-slate-500">Aggregated across all completed examinations</p>
              </div>
              <Link to="/analytics" className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline flex items-center gap-1">
                Deep Analytics <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
            {data?.subjectPerformance?.length ? (
              <div className="h-64 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.subjectPerformance} margin={{ top: 5, right: 16, left: 22, bottom: 32 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="subject" tick={{ fontSize: 10 }} angle={-18} textAnchor="end" interval={0} height={56} />
                    <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="accuracy" name="Accuracy %" fill="#1e3a8a" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-52 flex items-center justify-center text-sm text-slate-500">
                Attempt a test to populate subject-wise charts.
              </div>
            )}
          </div>

          <div className="space-y-4">
            {/* Preparation progress */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between mb-2">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">Bank Coverage Progress</h3>
                <span className="text-xs font-bold text-blue-700 dark:text-blue-400">{kpis.uniqueCoveragePct || 0}%</span>
              </div>
              <div className="w-full h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden mb-2">
                <div
                  className="h-full bg-blue-800 dark:bg-blue-500 rounded-full transition-all"
                  style={{ width: `${Math.min(100, Math.max(2, kpis.uniqueCoveragePct || 0))}%` }}
                />
              </div>
              <p className="text-xs text-slate-500">
                Active Bank: <strong>{kpis.totalBankQuestions || 0}</strong> verified GATE CSE questions.
              </p>
              <div className="mt-4 grid grid-cols-2 gap-2">
                <Link
                  to="/practice"
                  className="py-2 px-3 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <BookOpen className="w-3.5 h-3.5" /> Topic Practice
                </Link>
                <Link
                  to="/mock-tests"
                  className="py-2 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" /> Full Mock
                </Link>
              </div>
            </div>

            {/* Weak Topics */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-3">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <h3 className="font-bold text-sm">Weak Topics to Focus On</h3>
              </div>
              {data?.weakTopics?.length ? (
                <div className="space-y-2.5">
                  {data.weakTopics.slice(0, 4).map((wt) => (
                    <div key={`${wt.subject}-${wt.topic}`} className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50 dark:bg-slate-800/70">
                      <div className="min-w-0 pr-2">
                        <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{wt.topic}</div>
                        <div className="text-[11px] text-slate-500 truncate">{wt.subject}</div>
                      </div>
                      <span className="px-2 py-0.5 rounded font-bold bg-rose-100 dark:bg-rose-950 text-rose-700 dark:text-rose-300 shrink-0">
                        {wt.accuracy}%
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-slate-500">No weak topics detected yet.</p>
              )}
            </div>
          </div>
        </div>

        {/* AI/ML Flagship Hub */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <Link
            to="/adaptive-test"
            className="p-4 rounded-xl bg-gradient-to-br from-indigo-900 to-blue-900 text-white hover:opacity-95 transition flex items-start gap-3 shadow-xs"
          >
            <BrainCircuit className="w-6 h-6 text-emerald-300 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-sm">Adaptive ML Test</div>
              <div className="text-[11px] text-blue-100 mt-0.5">
                Scikit-Learn Random Forest + LR predicts your success probability &amp; targets weak topics.
              </div>
            </div>
          </Link>
          <Link
            to="/ai-tutor"
            className="p-4 rounded-xl bg-gradient-to-br from-slate-900 to-indigo-950 text-white hover:opacity-95 transition flex items-start gap-3 shadow-xs"
          >
            <Bot className="w-6 h-6 text-sky-300 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-sm">AI GATE Tutor (RAG)</div>
              <div className="text-[11px] text-slate-200 mt-0.5">
                Semantic search across 1,992 PYQs + notes with step-by-step doubt explanations.
              </div>
            </div>
          </Link>
          <Link
            to="/study-planner"
            className="p-4 rounded-xl bg-gradient-to-br from-emerald-800 to-teal-900 text-white hover:opacity-95 transition flex items-start gap-3 shadow-xs"
          >
            <CalendarCheck2 className="w-6 h-6 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold text-sm">Spaced-Repetition Planner</div>
              <div className="text-[11px] text-emerald-100 mt-0.5">
                Personalized daily/weekly study schedule prioritizing weak GATE topics.
              </div>
            </div>
          </Link>
        </div>

        {/* Smart Semantic Question Recommendations */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-indigo-600" /> Smart Question Recommendations (NLP Semantic Search)
              </h2>
              <p className="text-xs text-slate-500">
                Matched to your weak areas using Sentence-Transformers embeddings, or search any concept below.
              </p>
            </div>
            <form onSubmit={handleSemanticSearch} className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                <input
                  value={recQuery}
                  onChange={(e) => setRecQuery(e.target.value)}
                  placeholder="Search concept (e.g. BCNF, deadlock)..."
                  className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs w-56"
                />
              </div>
              <button
                type="submit"
                disabled={recLoading}
                className="px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-semibold hover:bg-indigo-600"
              >
                {recLoading ? "..." : "Find"}
              </button>
            </form>
          </div>

          {recLoading ? (
            <p className="text-xs text-slate-500">Loading semantic recommendations...</p>
          ) : recs.length > 0 ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {recs.slice(0, 4).map((r) => (
                <div key={r.uid} className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-blue-700 dark:text-blue-400">{r.uid}</span>
                    <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 text-[10px] font-bold">
                      {r.subject} · {r.topic}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200 line-clamp-2">{r.stem_text}</p>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">Recommendations will populate as you attempt tests or search concepts.</p>
          )}
        </div>

        {/* Recent Test History */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-slate-900 dark:text-white">Recent Test History</h2>
            <Link to="/history" className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline">
              View All
            </Link>
          </div>
          {data?.recentTests?.length ? (
            <>
              {/* Mobile Cards */}
              <div className="space-y-3 md:hidden">
                {data.recentTests.map((t) => (
                  <div key={t._id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{t.title}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold shrink-0">
                        {t.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium">{t.mode}</span>
                      <span className="font-bold text-blue-900 dark:text-blue-300">
                        {t.summary?.marksObtained ?? 0} / {t.summary?.maxMarks ?? 0} ({t.summary?.accuracy ?? 0}%)
                      </span>
                      <Link to={`/result/${t._id}`} className="text-blue-700 dark:text-blue-400 font-semibold hover:underline">
                        Review →
                      </Link>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                      <th className="py-2.5 pr-4">Test Name</th>
                      <th className="py-2.5 px-3">Mode</th>
                      <th className="py-2.5 px-3">Score</th>
                      <th className="py-2.5 px-3">Accuracy</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 pl-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.recentTests.map((t) => (
                      <tr key={t._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                        <td className="py-3 pr-4 font-semibold text-slate-800 dark:text-slate-200">{t.title}</td>
                        <td className="py-3 px-3">
                          <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium">
                            {t.mode}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-bold text-blue-900 dark:text-blue-300">
                          {t.summary?.marksObtained ?? 0} / {t.summary?.maxMarks ?? 0}
                        </td>
                        <td className="py-3 px-3">{t.summary?.accuracy ?? 0}%</td>
                        <td className="py-3 px-3">
                          <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                            {t.status}
                          </span>
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <Link
                            to={`/result/${t._id}`}
                            className="text-blue-700 dark:text-blue-400 font-semibold hover:underline"
                          >
                            Review Solutions →
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          ) : (
            <p className="text-xs text-slate-500">You have not completed any tests yet.</p>
          )}
        </div>
      </div>
    </AppShell>
  );
}
