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

  useEffect(() => {
    apiRequest("/analytics/overview")
      .then(setData)
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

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

        {/* Recent Test History */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-bold text-slate-900 dark:text-white">Recent Test History</h2>
            <Link to="/history" className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline">
              View All
            </Link>
          </div>
          {data?.recentTests?.length ? (
            <div className="overflow-x-auto">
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
          ) : (
            <p className="text-xs text-slate-500">You have not completed any tests yet.</p>
          )}
        </div>
      </div>
    </AppShell>
  );
}
