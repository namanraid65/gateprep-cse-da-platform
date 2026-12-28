import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  AlertTriangle,
  BarChart3,
  Bot,
  Bookmark,
  CalendarClock,
  CheckCircle2,
  Clock,
  Eye,
  History,
  MinusCircle,
  Play,
  RotateCw,
  Save,
  Sparkles,
} from "lucide-react";
import AppShell from "../components/AppShell";
import RichContent, { resolveAssetUrl } from "../components/RichContent";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

const ERROR_CATEGORIES = [
  "Conceptual Error",
  "Calculation Error",
  "Silly Mistake",
  "Time Management",
  "Incorrect Guess",
  "Formula Forgotten",
];

function fmtDate(d) {
  if (!d) return "—";
  return new Date(d).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export default function MistakeNotebookPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const stream = "CS";

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  // Filters
  const [statusFilter, setStatusFilter] = useState("unresolved"); // unresolved | resolved | bookmarked | all | unattempted
  const [subjectFilter, setSubjectFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [qtypeFilter, setQtypeFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // UI & Practice Controls
  const [showExplanation, setShowExplanation] = useState({});
  const [showHistory, setShowHistory] = useState({});
  const [drafts, setDrafts] = useState({});
  const [savingId, setSavingId] = useState("");
  const [drillCount, setDrillCount] = useState(10);
  const [onlyUnresolvedDrill, setOnlyUnresolvedDrill] = useState(true);
  const [drilling, setDrilling] = useState(false);

  const loadNotebook = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams({ stream });
      if (statusFilter !== "unattempted") params.set("status", statusFilter);
      if (subjectFilter) params.set("subject", subjectFilter);
      if (categoryFilter) params.set("errorCategory", categoryFilter);
      if (qtypeFilter) params.set("qtype", qtypeFilter);
      if (fromDate) params.set("fromDate", fromDate);
      if (toDate) params.set("toDate", toDate);

      const res = await apiRequest(`/mistakes?${params.toString()}`);
      setData(res);
      const initDrafts = {};
      for (const m of res.mistakes || []) {
        initDrafts[m._id] = {
          notes: m.notes || "",
          errorCategory: m.errorCategory || "Conceptual Error",
        };
      }
      setDrafts(initDrafts);
    } catch (err) {
      setError(err.message || "Failed to load Mistake Notebook");
    } finally {
      setLoading(false);
    }
  }, [stream, statusFilter, subjectFilter, categoryFilter, qtypeFilter, fromDate, toDate]);

  useEffect(() => {
    loadNotebook();
  }, [loadNotebook]);

  const patchMistake = async (entryId, patch, toastText = "") => {
    setSavingId(entryId);
    setError("");
    setMsg("");
    try {
      await apiRequest(`/mistakes/${entryId}`, {
        method: "PATCH",
        body: { stream, ...patch },
      });
      if (toastText) setMsg(toastText);
      await loadNotebook();
    } catch (err) {
      setError(err.message || "Failed to update mistake entry");
    } finally {
      setSavingId("");
    }
  };

  const toggleBookmarkQuestion = async (questionId, currentlyBookmarked) => {
    setSavingId(questionId);
    setError("");
    try {
      await apiRequest(`/questions/${questionId}/bookmark`, { method: "POST" });
      if (!currentlyBookmarked) {
        await apiRequest("/mistakes/bookmark", {
          method: "POST",
          body: { questionId, stream },
        });
      } else {
        await apiRequest(`/mistakes/${questionId}`, {
          method: "PATCH",
          body: { stream, isBookmarked: false },
        }).catch(() => {});
      }
      await loadNotebook();
    } catch (err) {
      setError(err.message || "Could not update bookmark");
    } finally {
      setSavingId("");
    }
  };

  const startMistakePracticeTest = async () => {
    setDrilling(true);
    setError("");
    try {
      const res = await apiRequest("/mistakes/practice-test", {
        method: "POST",
        body: {
          stream,
          subject: subjectFilter,
          errorCategory: categoryFilter,
          onlyUnresolved: onlyUnresolvedDrill,
          includeBookmarked: statusFilter === "bookmarked",
          count: Number(drillCount) || 10,
          durationMinutes: Math.max(5, Number(drillCount) * 2),
          negativeMarkingEnabled: true,
        },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message || "No matching incorrect questions available for a drill");
      setDrilling(false);
    }
  };

  const summary = data?.summary || {};
  const stats = data?.stats || { bySubject: [], byTopic: [], byCategory: [], byQtype: [] };
  const revDue = data?.revisionSchedule?.due || [];
  const revUpcoming = data?.revisionSchedule?.upcoming || [];
  const mistakes = data?.mistakes || [];
  const unattempted = data?.unattempted || [];

  return (
    <AppShell title={`Mistake Notebook — GATE ${stream}`}>
      <div className="space-y-6">
        {/* Header + Stream Toggle + Mistake Practice Test Launcher */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-bold text-base flex items-center gap-2 text-slate-900 dark:text-white">
                  <AlertTriangle className="w-5 h-5 text-rose-600" /> Mistake Notebook &amp; Recovery Lab
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-900 text-white text-[11px] font-bold">
                  GATE CSE (CS)
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Incorrect answers from every submitted GATE {stream} test are saved automatically without duplicates, preserving complete attempt history across MCQ, MSQ &amp; NAT. Skipped questions remain tracked separately.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 bg-slate-50 dark:bg-slate-800/70 p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs">
              <select
                aria-label="Practice drill question count"
                value={drillCount}
                onChange={(e) => setDrillCount(Number(e.target.value))}
                className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
              >
                {[5, 10, 15, 25].map((n) => (
                  <option key={n} value={n}>{n} Qs</option>
                ))}
              </select>
              <label className="inline-flex items-center gap-1.5 font-semibold px-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyUnresolvedDrill}
                  onChange={(e) => setOnlyUnresolvedDrill(e.target.checked)}
                  className="accent-blue-700"
                />
                Unresolved only
              </label>
              <button
                type="button"
                disabled={drilling || summary.totalMistakes === 0}
                onClick={startMistakePracticeTest}
                className="px-3.5 py-1.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white font-bold flex items-center gap-1.5 disabled:opacity-50"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                {drilling ? "Building CBT..." : "Practice Incorrect Questions"}
              </button>
            </div>
          </div>

          {msg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
            </div>
          )}
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>
          )}
        </div>

        {/* Summary KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500 font-medium">Total Mistakes</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{summary.totalMistakes || 0}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500 font-medium">Unresolved</div>
            <div className="text-xl font-bold text-rose-600 mt-0.5">{summary.unresolved || 0}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500 font-medium">Resolved</div>
            <div className="text-xl font-bold text-emerald-600 mt-0.5">{summary.resolved || 0}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500 font-medium">Marks Lost</div>
            <div className="text-xl font-bold text-rose-700 dark:text-rose-400 mt-0.5">{summary.totalMarksLost || 0}M</div>
            <div className="text-[10px] text-slate-400">-{summary.totalNegativeDeducted || 0} neg</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500 font-medium">Revision Due</div>
            <div className="text-xl font-bold text-amber-600 mt-0.5">{summary.revisionDueCount || 0}</div>
          </div>
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
            <div className="text-[11px] text-slate-500 font-medium">Skipped (Separate)</div>
            <div className="text-xl font-bold text-slate-600 dark:text-slate-300 mt-0.5">{summary.unattemptedCount || 0}</div>
          </div>
        </div>

        {/* Analytics: Mistake Statistics by Subject & Topic + Revision Schedule */}
        {(stats.bySubject.length > 0 || revDue.length > 0 || revUpcoming.length > 0) && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-blue-700" /> Mistake Statistics by Subject &amp; Topic
                </h3>
                <div className="flex gap-2 text-[11px]">
                  {stats.byQtype.map((qt) => (
                    <span key={qt.qtype} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                      {qt.qtype}: {qt.count}
                    </span>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase text-slate-400">By Subject</div>
                  {stats.bySubject.slice(0, 6).map((s) => (
                    <div key={s.subject} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1">
                      <div className="flex items-center justify-between font-bold">
                        <span>{s.subject}</span>
                        <span className="text-rose-600">{s.count} ({s.unresolved} open)</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>Top cause: {s.topCategory}</span>
                        <span>Lost: {s.marksLost}M</span>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase text-slate-400">Top Weak Subtopics</div>
                  {stats.byTopic.slice(0, 6).map((t) => (
                    <div key={`${t.subject}-${t.topic}`} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1">
                      <div className="flex items-center justify-between font-semibold">
                        <span className="truncate pr-2">{t.topic}</span>
                        <span className="text-rose-600 font-bold shrink-0">{t.count}×</span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-500">
                        <span>{t.subject}</span>
                        <span>Lost: {t.marksLost}M</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Spaced Revision Schedule */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-amber-600" /> Mistake Revision Schedule
              </h3>
              {revDue.length === 0 && revUpcoming.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No active revision items scheduled. Unresolved or bookmarked questions are automatically scheduled (+1d → +3d → +7d → +14d).
                </p>
              ) : (
                <div className="space-y-2 text-xs max-h-72 overflow-y-auto pr-1">
                  {revDue.map((m) => (
                    <div key={m._id} className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-amber-900 dark:text-amber-300 truncate">
                          {m.uid} · {m.subtopic || m.topic}
                        </div>
                        <div className="text-[10px] text-amber-700 dark:text-amber-400 flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" /> Due Now (Stage {m.revisionStage + 1})
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={savingId === m._id}
                        onClick={() => patchMistake(m._id, { markRevised: true }, `Scheduled next spaced revision for ${m.uid}`)}
                        className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[10px] font-bold shrink-0 flex items-center gap-1"
                      >
                        <RotateCw className="w-2.5 h-2.5" /> Revised
                      </button>
                    </div>
                  ))}
                  {revUpcoming.slice(0, 6).map((m) => (
                    <div key={m._id} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold truncate">{m.uid} · {m.subtopic || m.topic}</div>
                        <div className="text-[10px] text-slate-500">Next review: {fmtDate(m.nextRevisionAt)}</div>
                      </div>
                      <button
                        type="button"
                        disabled={savingId === m._id}
                        onClick={() => patchMistake(m._id, { markRevised: true }, `Advanced spaced revision for ${m.uid}`)}
                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-600 text-[10px] font-semibold shrink-0"
                      >
                        Done Early
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* Filter Bar */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: "unresolved", label: `Unresolved (${summary.unresolved || 0})` },
              { id: "resolved", label: `Resolved (${summary.resolved || 0})` },
              { id: "bookmarked", label: `Bookmarked Difficult (${summary.bookmarked || 0})` },
              { id: "all", label: `All Mistakes (${summary.totalMistakes || 0})` },
              { id: "unattempted", label: `Unattempted / Skipped (${summary.unattemptedCount || 0})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                  statusFilter === tab.id
                    ? "bg-blue-900 text-white"
                    : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {statusFilter !== "unattempted" && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
              <select
                aria-label="Filter mistakes by subject"
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              >
                <option value="">All Subjects</option>
                {stats.bySubject.map((s) => (
                  <option key={s.subject} value={s.subject}>{s.subject} ({s.count})</option>
                ))}
              </select>

              <select
                aria-label="Filter mistakes by error category"
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              >
                <option value="">All Error Categories</option>
                {ERROR_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>

              <select
                aria-label="Filter mistakes by question type"
                value={qtypeFilter}
                onChange={(e) => setQtypeFilter(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              >
                <option value="">All Types (MCQ/MSQ/NAT)</option>
                <option value="MCQ">MCQ</option>
                <option value="MSQ">MSQ</option>
                <option value="NAT">NAT</option>
              </select>

              <input
                type="date"
                aria-label="From date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
              <input
                type="date"
                aria-label="To date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              />
            </div>
          )}
        </div>

        {/* Main Content: Unattempted (Separate) vs Mistake Entries */}
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading your Mistake Notebook...</div>
        ) : statusFilter === "unattempted" ? (
          unattempted.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
              No recent unattempted (skipped) questions found in GATE {stream}.
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs text-slate-500 font-medium">
                Unattempted questions are tracked separately from incorrect answers. Bookmark any difficult skipped question to add it to your Mistake Notebook revision schedule.
              </div>
              {unattempted.map((u) => (
                <div key={u.questionId} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-600 dark:text-slate-300">{u.uid}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold flex items-center gap-1">
                        <MinusCircle className="w-3 h-3" /> Skipped · {u.qtype} · {u.marks}M
                      </span>
                      <span className="text-slate-500">{u.subject} · {u.subtopic || u.topic} · {u.examType} ({fmtDate(u.attemptDate)})</span>
                    </div>
                    <button
                      type="button"
                      disabled={savingId === u.questionId}
                      onClick={() => toggleBookmarkQuestion(u.questionId, u.isBookmarked)}
                      className={`px-3 py-1 rounded-lg font-bold border flex items-center gap-1 ${
                        u.isBookmarked
                          ? "bg-amber-100 border-amber-300 text-amber-900"
                          : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      <Bookmark className="w-3 h-3" /> {u.isBookmarked ? "Bookmarked in Notebook" : "Bookmark Difficult"}
                    </button>
                  </div>
                  {u.stemHtml && <RichContent html={u.stemHtml} className="text-sm" />}
                </div>
              ))}
            </div>
          )
        ) : mistakes.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center space-y-2">
            <Sparkles className="w-7 h-7 text-blue-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
              {summary.totalMistakes === 0
                ? `No mistakes logged in GATE ${stream} yet.`
                : "No mistakes match your selected filters."}
            </p>
            <p className="text-xs text-slate-500">
              {summary.totalMistakes === 0
                ? "Complete any Practice, Mock, or Topic test—every wrong answer is saved here automatically (and you can also bookmark difficult questions anytime)."
                : "Try adjusting the status, subject, category, or date filters."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {mistakes.map((m) => {
              const d = drafts[m._id] || { notes: m.notes || "", errorCategory: m.errorCategory || "Conceptual Error" };
              const tutorPrompt = `Diagnose why "${m.submittedAnswer}" failed on ${m.uid} (${m.subject} - ${m.subtopic || m.topic})`;
              return (
                <div
                  key={m._id}
                  className={`bg-white dark:bg-slate-900 border rounded-xl p-5 space-y-3.5 ${
                    m.resolved ? "border-emerald-300 dark:border-emerald-800/70" : "border-rose-200 dark:border-rose-900/60"
                  }`}
                >
                  {/* Metadata Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-700 dark:text-slate-200">{m.uid}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                        {m.qtype} · {m.marks}M · {m.examType}
                      </span>
                      {m.wrongCount > 0 && (
                        <span className="px-2 py-0.5 rounded bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 font-bold">
                          Missed {m.wrongCount}× · Lost {m.marksLost}M
                        </span>
                      )}
                      {m.entryKind === "MANUAL_BOOKMARK" && (
                        <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-bold">
                          Bookmarked Difficult
                        </span>
                      )}
                      <span className="text-slate-500">
                        {m.subject} · {m.topic}{m.subtopic && m.subtopic !== m.topic ? ` / ${m.subtopic}` : ""} · {fmtDate(m.attemptDate)}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={savingId === m.questionId}
                        onClick={() => toggleBookmarkQuestion(m.questionId, m.isBookmarked)}
                        className={`px-2.5 py-1 rounded text-[11px] font-semibold border flex items-center gap-1 ${
                          m.isBookmarked
                            ? "bg-amber-100 border-amber-300 text-amber-900"
                            : "border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                        }`}
                      >
                        <Bookmark className="w-3 h-3" /> {m.isBookmarked ? "Saved" : "Bookmark"}
                      </button>

                      <button
                        type="button"
                        disabled={savingId === m._id}
                        onClick={() => patchMistake(m._id, { resolved: !m.resolved }, m.resolved ? "Re-opened mistake" : "Marked mistake resolved!")}
                        className={`px-2.5 py-1 rounded text-[11px] font-bold flex items-center gap-1 ${
                          m.resolved
                            ? "bg-emerald-600 text-white"
                            : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-emerald-50"
                        }`}
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {m.resolved ? "Resolved" : "Mark Resolved"}
                      </button>
                    </div>
                  </div>

                  {/* Original Question */}
                  <RichContent html={m.stemHtml} className="text-sm" />
                  {m.codeHtml && <RichContent html={m.codeHtml} isCode />}
                  {m.stemImg && (
                    <img src={resolveAssetUrl(m.stemImg)} alt="Question diagram" loading="lazy" decoding="async" className="max-h-52 max-w-full bg-white p-1 rounded border" />
                  )}

                  {m.qtype !== "NAT" && m.options && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                      {["A", "B", "C", "D"].map((k) => {
                        const opt = m.options?.[k];
                        if (!opt?.html && !opt?.img) return null;
                        return (
                          <div key={k} className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 flex items-start gap-1.5">
                            <span className="font-bold">({k})</span>
                            <div className="flex-1">
                              {opt?.html && <RichContent html={opt.html} />}
                              {opt?.img && <img src={resolveAssetUrl(opt.img)} alt={`Option ${k}`} loading="lazy" decoding="async" className="max-h-20 max-w-full bg-white p-1 rounded mt-1" />}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Answer Comparison Strip */}
                  <div className="flex flex-wrap items-center gap-4 text-xs bg-slate-50 dark:bg-slate-800/50 rounded-lg px-3 py-2 border border-slate-200 dark:border-slate-800">
                    <span>
                      Your Submitted Answer: <strong className="text-rose-600 font-mono">{m.submittedAnswer || "—"}</strong>
                    </span>
                    <span>
                      Correct Answer: <strong className="text-emerald-700 dark:text-emerald-400 font-mono">{m.correctAnswer}</strong>
                    </span>
                    {m.nextRevisionAt && !m.resolved && (
                      <span className="text-amber-700 dark:text-amber-400 font-medium">
                        Next Review: {fmtDate(m.nextRevisionAt)}
                      </span>
                    )}
                    {m.lastAttemptId && (
                      <Link
                        to={`/result/${m.lastAttemptId}`}
                        className="text-blue-700 dark:text-blue-400 font-semibold hover:underline ml-auto"
                      >
                        From: {m.lastTestTitle || m.examType} →
                      </Link>
                    )}
                  </div>

                  {/* Categorize & Personal Notes */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Error Category</label>
                      <select
                        value={d.errorCategory}
                        onChange={(e) =>
                          setDrafts((p) => ({
                            ...p,
                            [m._id]: { ...d, errorCategory: e.target.value },
                          }))
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-semibold"
                      >
                        {ERROR_CATEGORIES.map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </div>
                    <div className="md:col-span-3 flex flex-col sm:flex-row gap-2 items-end">
                      <div className="flex-1 w-full">
                        <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Personal Notes</label>
                        <input
                          value={d.notes}
                          onChange={(e) =>
                            setDrafts((p) => ({
                              ...p,
                              [m._id]: { ...d, notes: e.target.value },
                            }))
                          }
                          placeholder="Write why this happened & what formula/trap to remember..."
                          className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                        />
                      </div>
                      <button
                        type="button"
                        disabled={savingId === m._id}
                        onClick={() => patchMistake(m._id, { notes: d.notes, errorCategory: d.errorCategory }, "Saved note & category!")}
                        className="px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
                      >
                        <Save className="w-3.5 h-3.5" /> {savingId === m._id ? "Saving..." : "Save Note"}
                      </button>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowExplanation((p) => ({ ...p, [m._id]: !p[m._id] }))}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      {showExplanation[m._id] ? "Hide Explanation" : "Show Explanation"}
                    </button>

                    {m.attemptHistory?.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowHistory((p) => ({ ...p, [m._id]: !p[m._id] }))}
                        className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-semibold flex items-center gap-1.5"
                      >
                        <History className="w-3.5 h-3.5" />
                        Attempt History ({m.attemptHistory.length})
                      </button>
                    )}

                    {!m.resolved && (
                      <button
                        type="button"
                        disabled={savingId === m._id}
                        onClick={() => patchMistake(m._id, { markRevised: true }, `Revision logged for ${m.uid}`)}
                        className="px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-center gap-1.5"
                      >
                        <RotateCw className="w-3.5 h-3.5" /> Mark Revised
                      </button>
                    )}

                    <Link
                      to={`/ai-tutor?mode=diagnose_mistake&subject=${encodeURIComponent(m.subject)}&topic=${encodeURIComponent(
                        m.subtopic || m.topic
                      )}&uid=${encodeURIComponent(m.uid)}&wrong=${encodeURIComponent(m.submittedAnswer || "")}&q=${encodeURIComponent(
                        tutorPrompt
                      )}`}
                      className="px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800 text-indigo-800 dark:text-indigo-300 text-xs font-bold flex items-center gap-1.5"
                    >
                      <Bot className="w-3.5 h-3.5" /> Ask AI Tutor
                    </Link>
                  </div>

                  {showExplanation[m._id] && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-[13.5px] space-y-2">
                      <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                        Official Answer: {m.correctAnswer}
                      </div>
                      <RichContent html={m.explanationHtml} />
                    </div>
                  )}

                  {showHistory[m._id] && m.attemptHistory?.length > 0 && (
                    <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-700 dark:text-slate-200">Complete Attempt History</div>
                      {m.attemptHistory.map((h, i) => (
                        <div key={i} className="flex flex-wrap items-center justify-between gap-2 py-1 border-b last:border-b-0 border-slate-200 dark:border-slate-700">
                          <span>
                            #{i + 1} · {h.examType} · {fmtDate(h.attemptDate)} ({h.testTitle})
                          </span>
                          <span>
                            Ans: <strong className="font-mono">{h.submittedAnswer || "—"}</strong> ·{" "}
                            <strong className={h.isCorrect ? "text-emerald-600" : "text-rose-600"}>
                              {h.isCorrect ? `+${h.marksAwarded}M (Correct)` : `-${h.marksLost}M lost`}
                            </strong>
                          </span>
                        </div>
                      ))}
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
