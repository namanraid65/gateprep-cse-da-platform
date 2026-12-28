import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { FileArchive, Play, Calendar } from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";

export default function PyqPapersPage() {
  const navigate = useNavigate();
  const [papers, setPapers] = useState([]);
  const [yearFilter, setYearFilter] = useState("ALL");
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest("/questions/meta/syllabus")
      .then((res) => setPapers(res.papers || []))
      .catch(console.error)
      .finally(() => setLoading(false));
  }, []);

  const years = [...new Set(papers.map((p) => p.year))].sort((a, b) => b - a);
  const filtered = yearFilter === "ALL" ? papers : papers.filter((p) => String(p.year) === yearFilter);

  const startPaper = async (paper) => {
    setError("");
    setBusyId(paper.paperId);
    try {
      const res = await apiRequest("/tests/start", {
        method: "POST",
        body: {
          mode: "PYQ_PAPER",
          stream: "CS",
          paperId: paper.paperId,
          title: `GATE ${paper.paperId.replace("_", " ")} Official Paper (${paper.year})`,
          negativeMarkingEnabled: true,
        },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message || "Could not start paper");
      setBusyId("");
    }
  };

  return (
    <AppShell title="Previous Year GATE Question Papers (2007–2026)">
      <div className="space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Attempt Official GATE CSE Papers in Timed CBT Mode
            </h2>
            <p className="text-xs text-slate-500">
              All {papers.length} official papers extracted from verified question papers &amp; official answer keys.
            </p>
          </div>
          <label className="text-xs font-semibold flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400" />
            Filter Year:
            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
            >
              <option value="ALL">All Years (2007–2026)</option>
              {years.map((y) => (
                <option key={y} value={String(y)}>{y}</option>
              ))}
            </select>
          </label>
        </div>

        {error && (
          <div className="p-3 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading 30 PYQ papers...</div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((p) => (
              <div
                key={p.paperId}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-4 hover:border-blue-400 transition"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950 text-blue-800 dark:text-blue-300">
                      <FileArchive className="w-3.5 h-3.5" /> {p.year}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-500">{p.paperId}</span>
                  </div>
                  <h3 className="font-bold text-slate-900 dark:text-white text-sm">{p.session}</h3>
                  <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] text-slate-600 dark:text-slate-400">
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">{p.count} Qs · {p.totalMarks}M</span>
                    <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">MCQ: {p.mcq}</span>
                    {p.msq > 0 && <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">MSQ: {p.msq}</span>}
                    {p.nat > 0 && <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">NAT: {p.nat}</span>}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyId === p.paperId}
                  onClick={() => startPaper(p)}
                  className="w-full py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                >
                  <Play className="w-3.5 h-3.5" />
                  {busyId === p.paperId ? "Starting..." : "Attempt Timed Paper (180m)"}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </AppShell>
  );
}
