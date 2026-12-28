import React, { useEffect, useState } from "react";
import {
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import { Lightbulb, TrendingUp, AlertCircle, CheckCircle2, Clock } from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";

export default function AnalyticsPage() {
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
      <AppShell title="Performance Analytics">
        <div className="py-16 text-center text-sm text-slate-500">Computing analytics across historical exams...</div>
      </AppShell>
    );
  }

  return (
    <AppShell title="Performance Analytics & Progression">
      <div className="space-y-6">
        {/* Improvement Recommendations */}
        <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl p-5">
          <div className="flex items-center gap-2 font-bold text-sm text-blue-900 dark:text-blue-300 mb-2.5">
            <Lightbulb className="w-4 h-4 text-amber-500" /> Data-Driven Improvement Recommendations
          </div>
          <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300 list-disc pl-5">
            {(data?.recommendations || []).map((rec, i) => (
              <li key={i}>{rec}</li>
            ))}
          </ul>
        </div>

        {/* Score Progression & Accuracy Trends */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center gap-2 mb-4">
              <TrendingUp className="w-4 h-4 text-blue-700" />
              <h2 className="font-bold text-sm">Score &amp; Accuracy Progression Over Time</h2>
            </div>
            {data?.progression?.length ? (
              <div className="h-64 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={data.progression}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis domain={[(dataMin) => Math.min(0, Math.floor(dataMin / 25) * 25), 100]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${Math.round(v)}%`} />
                    <Tooltip />
                    <Legend />
                    <Line type="monotone" dataKey="scorePct" name="Score %" stroke="#1e3a8a" strokeWidth={2.5} isAnimationActive={false} />
                    <Line type="monotone" dataKey="accuracy" name="Accuracy %" stroke="#059669" strokeWidth={2.5} isAnimationActive={false} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-52 flex items-center justify-center text-xs text-slate-500">No completed test trend yet.</div>
            )}
          </div>

          <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center gap-2 mb-4">
              <Clock className="w-4 h-4 text-indigo-600" />
              <h2 className="font-bold text-sm">Avg Seconds Spent per Question by Test</h2>
            </div>
            {data?.progression?.length ? (
              <div className="h-64 min-w-0">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.progression}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 11 }} />
                    <YAxis tick={{ fontSize: 11 }} />
                    <Tooltip />
                    <Bar dataKey="avgTimePerQ" name="Avg Sec / Q" fill="#4f46e5" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="h-52 flex items-center justify-center text-xs text-slate-500">Attempt exams to track speed.</div>
            )}
          </div>
        </div>

        {/* Mock Comparison */}
        {data?.mockComparison?.length > 0 && (
          <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="font-bold text-sm mb-4">Full Mock &amp; PYQ Paper Score Comparison</h2>
            <div className="h-60 min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.mockComparison} margin={{ top: 5, right: 16, left: 4, bottom: 18 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 10 }}
                    tickFormatter={(v) => (String(v).length > 18 ? `${String(v).slice(0, 17)}…` : v)}
                    height={36}
                  />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="marks" name="Marks Obtained" fill="#1e3a8a" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                  <Bar dataKey="negativeMarks" name="Negative Marks Lost" fill="#e11d48" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Strengths vs Weaknesses */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="font-bold text-sm flex items-center gap-2 mb-3 text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" /> Topic Strengths
            </h3>
            <div className="space-y-2">
              {(data?.strongTopics || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  Not enough data yet — attempt at least 3 questions in a topic with strong accuracy to unlock Topic Strengths.
                </p>
              ) : (
                (data?.strongTopics || []).map((t) => (
                  <div key={`${t.subject}-${t.topic}`} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-emerald-50/70 dark:bg-emerald-950/30">
                    <div>
                      <div className="font-semibold">{t.topic}</div>
                      <div className="text-[11px] text-slate-500">{t.subject} · Avg {t.avgTimePerQ}s/Q</div>
                    </div>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">{t.accuracy}% ({t.correct}/{t.correct + t.incorrect})</span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="font-bold text-sm flex items-center gap-2 mb-3 text-rose-700 dark:text-rose-400">
              <AlertCircle className="w-4 h-4" /> Frequently Incorrect / Weak Topics
            </h3>
            <div className="space-y-2">
              {(data?.weakTopics || []).length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  No statistically weak topics yet — keep practicing (minimum sample per topic required before flagging). Check Mistake Notebook for individual wrong answers.
                </p>
              ) : (
                (data?.weakTopics || []).map((t) => (
                  <div key={`${t.subject}-${t.topic}`} className="flex items-center justify-between text-xs p-2.5 rounded-lg bg-rose-50/70 dark:bg-rose-950/30">
                    <div>
                      <div className="font-semibold">{t.topic}</div>
                      <div className="text-[11px] text-slate-500">{t.subject} · {t.incorrect} wrong · Avg {t.avgTimePerQ}s/Q</div>
                    </div>
                    <span className="font-bold text-rose-700 dark:text-rose-400">{t.accuracy}%</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
