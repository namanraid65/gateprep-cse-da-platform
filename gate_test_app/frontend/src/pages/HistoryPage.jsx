import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { History, PlayCircle, Eye } from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";

export default function HistoryPage() {
  const [attempts, setAttempts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [modeFilter, setModeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  useEffect(() => {
    apiRequest("/tests")
      .then((res) => setAttempts(res.attempts || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const filteredAttempts = attempts.filter((a) => {
    if (modeFilter && a.mode !== modeFilter) return false;
    if (statusFilter && a.status !== statusFilter) return false;
    return true;
  });

  return (
    <AppShell title="Test History">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-blue-700" />
            <h2 className="font-bold text-slate-900 dark:text-white">
              All Examination Attempts ({filteredAttempts.length})
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={modeFilter}
              onChange={(e) => setModeFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
            >
              <option value="">All Modes</option>
              <option value="TOPIC">Topic</option>
              <option value="SUBJECT">Subject</option>
              <option value="FULL_MOCK">Full Mock</option>
              <option value="PYQ_PAPER">PYQ Paper</option>
              <option value="CUSTOM">Custom</option>
              <option value="ADAPTIVE">Adaptive</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
            >
              <option value="">All Statuses</option>
              <option value="SUBMITTED">Submitted</option>
              <option value="AUTO_SUBMITTED">Auto-Submitted</option>
              <option value="IN_PROGRESS">In Progress</option>
            </select>
          </div>
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading test history...</div>
        ) : filteredAttempts.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            No matching examinations found. Go to{" "}
            <Link to="/practice" className="text-blue-700 font-semibold hover:underline">Practice Tests</Link> to begin!
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <th className="py-2.5 pr-4">Title</th>
                  <th className="py-2.5 px-3">Mode</th>
                  <th className="py-2.5 px-3">Started</th>
                  <th className="py-2.5 px-3">Score</th>
                  <th className="py-2.5 px-3">Accuracy</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 pl-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredAttempts.map((a) => (
                  <tr key={a._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="py-3 pr-4 font-semibold text-slate-900 dark:text-slate-100">{a.title}</td>
                    <td className="py-3 px-3">{a.mode}</td>
                    <td className="py-3 px-3 text-slate-500">{new Date(a.startedAt).toLocaleString()}</td>
                    <td className="py-3 px-3 font-bold text-blue-800 dark:text-blue-300">
                      {a.status === "IN_PROGRESS" ? "—" : `${a.summary?.marksObtained ?? 0} / ${a.summary?.maxMarks ?? a.config?.totalMarks}`}
                    </td>
                    <td className="py-3 px-3">{a.status === "IN_PROGRESS" ? "—" : `${a.summary?.accuracy ?? 0}%`}</td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                          a.status === "IN_PROGRESS"
                            ? "bg-amber-100 text-amber-800"
                            : a.status === "AUTO_SUBMITTED"
                            ? "bg-purple-100 text-purple-800"
                            : "bg-emerald-100 text-emerald-800"
                        }`}
                      >
                        {a.status}
                      </span>
                    </td>
                    <td className="py-3 pl-3 text-right">
                      {a.status === "IN_PROGRESS" ? (
                        <Link to={`/exam/${a._id}`} className="inline-flex items-center gap-1 font-bold text-amber-700 hover:underline">
                          <PlayCircle className="w-3.5 h-3.5" /> Resume Exam
                        </Link>
                      ) : (
                        <Link to={`/result/${a._id}`} className="inline-flex items-center gap-1 font-bold text-blue-700 dark:text-blue-400 hover:underline">
                          <Eye className="w-3.5 h-3.5" /> Review
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  );
}
