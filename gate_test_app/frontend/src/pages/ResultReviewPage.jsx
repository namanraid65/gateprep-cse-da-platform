import React, { useEffect, useMemo, useState } from "react";
import { useParams, Link } from "react-router-dom";
import {
  CheckCircle2,
  XCircle,
  MinusCircle,
  Clock,
  Bookmark,
  Award,
  AlertTriangle,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import AppShell from "../components/AppShell";
import RichContent, { resolveAssetUrl } from "../components/RichContent";
import { apiRequest } from "../utils/api";

export default function ResultReviewPage() {
  const { attemptId } = useParams();
  const [data, setData] = useState(null);
  const [filter, setFilter] = useState("ALL");
  const [visibleCount, setVisibleCount] = useState(8);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest(`/tests/${attemptId}`)
      .then(setData)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [attemptId]);

  const toggleBookmark = async (questionId) => {
    try {
      const res = await apiRequest(`/questions/${questionId}/bookmark`, { method: "POST" });
      if (res.bookmarked) {
        await apiRequest("/mistakes/bookmark", {
          method: "POST",
          body: { questionId, stream: data?.attempt?.stream || "CS" },
        }).catch(() => {});
      }
      setData((prev) => ({
        ...prev,
        items: prev.items.map((it) => (it.question?._id === questionId ? { ...it, bookmarked: res.bookmarked } : it)),
      }));
    } catch (err) {
      setError(err.message || "Failed to toggle bookmark");
    }
  };

  const filteredItems = useMemo(() => {
    if (!data?.items) return [];
    return data.items.filter((it) => {
      const rv = it.review;
      if (filter === "CORRECT") return rv?.isCorrect;
      if (filter === "INCORRECT") return rv?.isAttempted && !rv?.isCorrect;
      if (filter === "UNATTEMPTED") return !rv?.isAttempted && !rv?.isMTA;
      if (filter === "MARKED") return it.status === "MARKED_FOR_REVIEW" || it.status === "ANSWERED_AND_MARKED";
      return true;
    });
  }, [data, filter]);

  if (loading) {
    return (
      <AppShell title="Examination Result & Review">
        <div className="py-16 text-center text-sm text-slate-500">Generating scorecard and solutions...</div>
      </AppShell>
    );
  }

  if (error || !data) {
    return (
      <AppShell title="Examination Result">
        <div className="p-4 rounded-xl bg-red-50 text-red-700 text-sm">{error || "Unable to load result"}</div>
      </AppShell>
    );
  }

  const { attempt } = data;
  const sm = attempt.summary || {};

  const pieData = [
    { name: "Correct", value: sm.correctCount || 0, color: "#16a34a" },
    { name: "Incorrect", value: sm.incorrectCount || 0, color: "#e11d48" },
    { name: "Unattempted", value: sm.unattemptedCount || 0, color: "#94a3b8" },
  ];

  const mins = Math.floor((sm.timeTakenSeconds || 0) / 60);
  const secs = (sm.timeTakenSeconds || 0) % 60;

  return (
    <AppShell title={`Result: ${attempt.title}`}>
      <div className="space-y-6">
        {attempt.status === "AUTO_SUBMITTED" && (
          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-300 flex items-center gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            {attempt.proctoring?.autoSubmittedReason
              ? attempt.proctoring.autoSubmittedReason
              : "Server deadline expired — this examination was automatically submitted and locked at deadline."}
          </div>
        )}

        {/* Scorecard KPIs */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
          {[
            { k: "Total Score", v: `${sm.marksObtained} / ${sm.maxMarks}`, cls: "text-blue-900 dark:text-blue-300" },
            { k: "Percentage", v: `${sm.percentage}%`, cls: "text-indigo-700 dark:text-indigo-300" },
            { k: "Accuracy", v: `${sm.accuracy}%`, cls: "text-emerald-700 dark:text-emerald-300" },
            { k: "Correct", v: sm.correctCount, cls: "text-emerald-600" },
            { k: "Incorrect", v: sm.incorrectCount, cls: "text-rose-600" },
            { k: "Unattempted", v: sm.unattemptedCount, cls: "text-slate-600 dark:text-slate-300" },
            { k: "Negative Marks", v: sm.negativeMarksDeducted > 0 ? `-${sm.negativeMarksDeducted}` : "0", cls: "text-rose-600" },
          ].map((c) => (
            <div key={c.k} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 uppercase">{c.k}</div>
              <div className={`text-xl font-bold mt-1 ${c.cls}`}>{c.v}</div>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-5 py-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-slate-300">
            <Clock className="w-4 h-4 text-blue-700" />
            Total Time Taken: {mins}m {secs}s{attempt.isPracticeMode || (attempt.mode !== "FULL_MOCK" && attempt.mode !== "PYQ_PAPER") ? " (Untimed Practice)" : ` / ${attempt.config?.durationMinutes}m`}
          </div>
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700 dark:text-emerald-400">
              <Award className="w-4 h-4" /> Status: {attempt.status}
            </span>
            <Link to="/practice" className="px-3 py-1.5 rounded-lg bg-blue-900 text-white font-semibold hover:bg-blue-800">
              Practice Another Topic
            </Link>
          </div>
        </div>

        {/* Subject, Question-Type, Difficulty & Per-Question Time Analysis */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Subject-wise Marks */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-bold text-sm">Subject-Wise Marks</h3>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {(sm.subjectStats || []).map((s) => (
                <div key={s.subject} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold truncate">{s.subject}</div>
                    <div className="text-[11px] text-slate-500">
                      {s.correct}✓ · {s.incorrect}✗ · {s.total} Qs · {s.timeSpentSeconds || 0}s
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="font-bold text-blue-900 dark:text-blue-300">
                      {s.marksObtained} / {s.maxMarks}M
                    </div>
                    <div className="text-[10px] text-slate-500">{s.accuracy}% acc</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Question-Type Performance (MCQ / MSQ / NAT) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-bold text-sm">Question-Type Performance</h3>
            <div className="space-y-2.5">
              {(sm.qtypeStats || []).map((qt) => (
                <div key={qt.qtype} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-blue-900 dark:text-blue-300">{qt.qtype} ({qt.total} Q{qt.total === 1 ? "" : "s"})</span>
                    <span className="font-bold">{qt.marksObtained} / {qt.maxMarks}M</span>
                  </div>
                  <div className="flex flex-wrap justify-between text-[11px] text-slate-500">
                    <span>{qt.correct}✓ · {qt.incorrect}✗ · {qt.accuracy}% acc</span>
                    <span>Avg {qt.avgTimePerQ}s/Q {qt.negativeDeducted > 0 ? `· -${qt.negativeDeducted}M` : ""}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Difficulty-Wise Performance (Easy / Medium / Hard) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="font-bold text-sm">Difficulty-Wise Performance</h3>
            <div className="space-y-2.5">
              {(sm.difficultyStats || []).map((df) => (
                <div key={df.difficulty} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                  <div className="flex items-center justify-between">
                    <span
                      className={`font-bold ${
                        df.difficulty === "Easy"
                          ? "text-emerald-700 dark:text-emerald-400"
                          : df.difficulty === "Hard"
                          ? "text-rose-700 dark:text-rose-400"
                          : "text-amber-700 dark:text-amber-400"
                      }`}
                    >
                      {df.difficulty} ({df.total} Q{df.total === 1 ? "" : "s"})
                    </span>
                    <span className="font-bold">{df.marksObtained} / {df.maxMarks}M</span>
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-500">
                    <span>{df.correct}✓ · {df.incorrect}✗ · {df.accuracy}% acc</span>
                    <span>Avg {df.avgTimePerQ}s/Q</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Per-Question Time Spent + Topic & Response Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="font-bold text-sm mb-3">Topic-Wise Marks &amp; Accuracy</h3>
            <div className="h-64 min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={sm.topicStats || []} margin={{ top: 5, right: 16, left: 16, bottom: 28 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="topic" tick={{ fontSize: 10 }} angle={-15} textAnchor="end" interval={0} height={54} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="accuracy" name="Accuracy %" fill="#1d4ed8" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-col items-center justify-center">
            <h3 className="font-bold text-sm mb-2 self-start">Response Distribution</h3>
            <div className="h-52 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={45}
                    outerRadius={78}
                    isAnimationActive={false}
                  >
                    {pieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="flex gap-4 text-xs font-semibold">
              {pieData.map((d) => (
                <span key={d.name} className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: d.color }} />
                  {d.name}: {d.value}
                </span>
              ))}
            </div>
          </div>
        </div>

        {/* Time Spent Per Question Chart */}
        {data.items?.length > 0 && (
          <div className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h3 className="font-bold text-sm mb-3">Time Spent Per Question (Seconds)</h3>
            <div className="h-52 min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={data.items.map((it) => ({
                    q: `Q${it.order}`,
                    sec: it.timeSpentSeconds || 0,
                  }))}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="q" tick={{ fontSize: 10 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="sec" name="Seconds" fill="#0f766e" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        )}

        {/* Detailed Question-by-Question Review */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <h2 className="font-bold text-slate-900 dark:text-white">Detailed Answer Review ({filteredItems.length})</h2>
            <div className="flex flex-wrap gap-1.5">
              {[
                { id: "ALL", label: `All (${data.items.length})` },
                { id: "CORRECT", label: `Correct (${sm.correctCount})` },
                { id: "INCORRECT", label: `Incorrect (${sm.incorrectCount})` },
                { id: "UNATTEMPTED", label: `Unattempted (${sm.unattemptedCount})` },
                { id: "MARKED", label: `Marked (${sm.markedCount})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => { setFilter(f.id); setVisibleCount(8); }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    filter === f.id
                      ? "bg-blue-900 text-white"
                      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-6">
            {filteredItems.slice(0, visibleCount).map((it) => {
              const q = it.question;
              const rv = it.review;
              const statusIcon = rv?.isCorrect ? (
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold text-xs">
                  <CheckCircle2 className="w-4 h-4" /> Correct ({rv.marksAwarded >= 0 ? `+${rv.marksAwarded}` : rv.marksAwarded} M)
                </span>
              ) : rv?.isAttempted ? (
                <span className="inline-flex items-center gap-1 text-rose-600 font-bold text-xs">
                  <XCircle className="w-4 h-4" /> Incorrect ({rv.marksAwarded} M)
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-slate-500 font-bold text-xs">
                  <MinusCircle className="w-4 h-4" /> Unattempted (0 M)
                </span>
              );

              return (
                <div key={it.order} className="border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-sm">Q.{it.order}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold">
                        {q?.qtype} · {it.marks}M
                      </span>
                      <span className="text-xs text-slate-500">
                        {q?.subject} / {q?.subtopic} {q?.year ? `· GATE ${q.year}` : "· Verified Practice"}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[11px] text-slate-500">Time: {it.timeSpentSeconds || 0}s</span>
                      {statusIcon}
                      {q?.uid && (
                        <Link
                          to={`/ai-tutor?uid=${encodeURIComponent(q.uid)}${!rv?.isCorrect && rv?.isAttempted && rv?.userAnswerDisplay ? `&wrong=${encodeURIComponent(rv.userAnswerDisplay)}` : ""}&subject=${encodeURIComponent(q.subject || "")}&topic=${encodeURIComponent(q.subtopic || q.topic || "")}`}
                          className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-[11px] font-semibold hover:bg-indigo-100"
                        >
                          Ask AI Tutor
                        </Link>
                      )}
                      <button onClick={() => toggleBookmark(q._id)} className="text-slate-400 hover:text-amber-500">
                        <Bookmark className={`w-4 h-4 ${it.bookmarked ? "fill-amber-500 text-amber-500" : ""}`} />
                      </button>
                    </div>
                  </div>

                  <RichContent html={q?.stemHtml} className="text-sm" />
                  {q?.codeHtml && <RichContent html={q.codeHtml} isCode />}
                  {q?.tablesHtml?.map((tb, ti) => (
                    <RichContent key={ti} html={tb} />
                  ))}
                  {q?.stemImg && (
                    <img src={resolveAssetUrl(q.stemImg)} alt="Question diagram" loading="lazy" decoding="async" className="max-h-72 max-w-full bg-white p-2 rounded border" />
                  )}

                  {q?.qtype !== "NAT" && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                      {["A", "B", "C", "D"].map((k) => {
                        const opt = q.options?.[k];
                        const expectedSet = String(rv?.correctAnswerDisplay || "")
                          .split(/[;,]+|\s+OR\s+/i)
                          .map((x) => x.trim().toUpperCase());
                        const isRightOpt = expectedSet.includes(k);
                        const userPicked = String(rv?.userAnswerDisplay || "")
                          .split(/[;,]+/)
                          .map((x) => x.trim().toUpperCase())
                          .includes(k);

                        return (
                          <div
                            key={k}
                            className={`p-2.5 rounded-lg border text-xs flex items-start gap-2 ${
                              isRightOpt
                                ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-400"
                                : userPicked
                                ? "bg-rose-50 dark:bg-rose-950/40 border-rose-400"
                                : "border-slate-200 dark:border-slate-800"
                            }`}
                          >
                            <span className="font-bold">({k})</span>
                            <div className="flex-1">
                              {opt?.html && <RichContent html={opt.html} />}
                              {opt?.img && <img src={resolveAssetUrl(opt.img)} alt={`Option ${k}`} loading="lazy" decoding="async" className="max-h-24 max-w-full bg-white p-1 rounded mt-1" />}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-4 text-xs pt-1">
                    <div>Your Response: <strong className="font-mono">{rv?.userAnswerDisplay}</strong></div>
                    <div>Official Key: <strong className="font-mono text-emerald-700 dark:text-emerald-400">{rv?.correctAnswerDisplay}</strong></div>
                  </div>

                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 text-[13.5px] space-y-2.5">
                    <div className="font-bold text-blue-900 dark:text-blue-300 uppercase text-xs tracking-wide">
                      Detailed Step-by-Step Solution
                    </div>
                    <RichContent html={q?.explanationHtml} />
                  </div>
                </div>
              );
            })}
          </div>

          {visibleCount < filteredItems.length && (
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setVisibleCount((c) => c + 10)}
                className="px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-semibold"
              >
                Show Next {Math.min(10, filteredItems.length - visibleCount)} Solutions ({visibleCount} / {filteredItems.length})
              </button>
              <button
                type="button"
                onClick={() => setVisibleCount(filteredItems.length)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Show All ({filteredItems.length})
              </button>
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
