import React, { useEffect, useState } from "react";
import { RefreshCw, Flag, MessageSquare, BarChart3, Save } from "lucide-react";
import { apiRequest } from "../utils/api";

const STATUSES = ["New", "Under Review", "Planned", "In Progress", "Resolved", "Rejected"];
const SEVERITIES = ["P0", "P1", "P2", "P3"];

export default function AdminFeedbackTab() {
  const [metrics, setMetrics] = useState(null);
  const [feedback, setFeedback] = useState([]);
  const [recurringCats, setRecurringCats] = useState([]);
  const [reports, setReports] = useState([]);
  const [recurringQs, setRecurringQs] = useState([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [severityFilter, setSeverityFilter] = useState("");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState(null); // { kind: 'feedback'|'report', id, status, severity, assignedTo, internalNotes, adminResponse }
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const loadAll = async () => {
    setLoading(true);
    setErr("");
    try {
      const p = new URLSearchParams({ limit: "30" });
      if (statusFilter) p.set("status", statusFilter);
      if (severityFilter) p.set("severity", severityFilter);
      if (search.trim()) p.set("search", search.trim());
      const [mRes, fRes, rRes] = await Promise.all([
        apiRequest("/admin/beta-metrics"),
        apiRequest(`/admin/feedback?${p.toString()}`),
        apiRequest(`/admin/question-reports?${p.toString()}`),
      ]);
      setMetrics(mRes);
      setFeedback(fRes.items || []);
      setRecurringCats(fRes.recurringCategories || []);
      setReports(rRes.items || []);
      setRecurringQs(rRes.recurringQuestions || []);
    } catch (e) {
      setErr(e.message || "Failed to load beta feedback dashboard.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusFilter, severityFilter]);

  const saveTriage = async (e) => {
    e.preventDefault();
    if (!editing) return;
    setErr("");
    setMsg("");
    try {
      const url = editing.kind === "feedback"
        ? `/admin/feedback/${editing.id}`
        : `/admin/question-reports/${editing.id}`;
      await apiRequest(url, {
        method: "PATCH",
        body: {
          status: editing.status,
          severity: editing.severity,
          assignedTo: editing.assignedTo,
          internalNotes: editing.internalNotes,
          adminResponse: editing.adminResponse,
        },
      });
      setMsg("Triage update saved and recorded in audit log.");
      setEditing(null);
      await loadAll();
    } catch (e2) {
      setErr(e2.message || "Could not update item.");
    }
  };

  return (
    <div className="space-y-5">
      {err && <div role="alert" className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">{err}</div>}
      {msg && <div role="status" className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">{msg}</div>}

      {/* Beta Product Metrics */}
      {metrics && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Real Beta Usage &amp; Quality Metrics
            </h3>
            <span className={`px-2 py-0.5 rounded text-[10px] font-bold ${
              metrics.dataStatus === "LIVE_DATA"
                ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
            }`}>
              {metrics.dataStatus === "LIVE_DATA" ? "LIVE DB DATA" : "NO REAL BETA ACTIVITY YET"}
            </span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <div className="text-slate-500">Beta Cohort Invited</div>
              <div className="text-lg font-bold">{metrics.participatingStudents.betaCohortInvited}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <div className="text-slate-500">Weekly Active (meaningful)</div>
              <div className="text-lg font-bold">{metrics.participatingStudents.weeklyActiveStudents}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <div className="text-slate-500">Open Feedback / Reports</div>
              <div className="text-lg font-bold">{metrics.feedback.openSubmissions} / {metrics.feedback.openQuestionReports}</div>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
              <div className="text-slate-500">Test Completion Rate</div>
              <div className="text-lg font-bold">
                {metrics.activity.testCompletionRate != null ? `${metrics.activity.testCompletionRate}%` : "N/A"}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-slate-500">
            Completion, repeat usage, and weekly active counts exclude plain page visits.Avg resolution: {metrics.feedback.avgFeedbackResolutionHours != null ? `${metrics.feedback.avgFeedbackResolutionHours} hrs` : "N/A"} · Avg satisfaction: {metrics.feedback.avgSatisfactionRating != null ? `${metrics.feedback.avgSatisfactionRating}/5 (${metrics.feedback.ratingResponses})` : "N/A"}.
          </p>
        </div>
      )}

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search UID or description..."
          aria-label="Search feedback and reports"
          className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs flex-1 min-w-[180px]"
        />
        <select aria-label="Filter by status" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs">
          <option value="">All Statuses</option>
          {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <select aria-label="Filter by severity" value={severityFilter} onChange={(e) => setSeverityFilter(e.target.value)} className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs">
          <option value="">All Severities</option>
          {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
        </select>
        <button type="button" onClick={loadAll} disabled={loading} className="px-3 py-1.5 rounded-lg bg-blue-900 text-white text-xs font-bold flex items-center gap-1">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
          Refresh
        </button>
      </div>

      {/* Inline Triage Editor */}
      {editing && (
        <form onSubmit={saveTriage} className="bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-800 rounded-2xl p-4 space-y-3">
          <div className="text-xs font-bold">
            Triaging {editing.kind === "feedback" ? "Feedback Item" : `Question Report (${editing.label})`}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select aria-label="Triage status" value={editing.status} onChange={(e) => setEditing({ ...editing, status: e.target.value })} className="px-2.5 py-1.5 rounded-lg border bg-white dark:bg-slate-950 text-xs">
              {STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <select aria-label="Triage severity" value={editing.severity} onChange={(e) => setEditing({ ...editing, severity: e.target.value })} className="px-2.5 py-1.5 rounded-lg border bg-white dark:bg-slate-950 text-xs">
              {SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <input aria-label="Assign reviewer" value={editing.assignedTo} onChange={(e) => setEditing({ ...editing, assignedTo: e.target.value })} placeholder="Assigned reviewer" className="px-2.5 py-1.5 rounded-lg border bg-white dark:bg-slate-950 text-xs" />
          </div>
          <textarea aria-label="Student-visible response" value={editing.adminResponse} onChange={(e) => setEditing({ ...editing, adminResponse: e.target.value })} placeholder="Student-visible response..." rows={2} className="w-full px-3 py-1.5 rounded-lg border bg-white dark:bg-slate-950 text-xs" />
          <textarea aria-label="Internal notes" value={editing.internalNotes} onChange={(e) => setEditing({ ...editing, internalNotes: e.target.value })} placeholder="Internal admin notes (never shown to students)..." rows={2} className="w-full px-3 py-1.5 rounded-lg border bg-white dark:bg-slate-950 text-xs" />
          <div className="flex gap-2">
            <button type="submit" className="px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-bold flex items-center gap-1">
              <Save className="w-3.5 h-3.5" aria-hidden="true" /> Save Triage
            </button>
            <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 rounded-lg border text-xs font-semibold">Cancel</button>
          </div>
        </form>
      )}

      {/* Feedback List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <MessageSquare className="w-4 h-4" aria-hidden="true" /> Feedback Submissions ({feedback.length})
          </h3>
          {recurringCats.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-[10px]">
              {recurringCats.slice(0, 4).map((r) => (
                <span key={r.category} className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-semibold">
                  {r.category}: {r.count}
                </span>
              ))}
            </div>
          )}
        </div>
        {feedback.length === 0 ? (
          <p className="text-xs text-slate-500">No feedback matches the current filters.</p>
        ) : (
          <div className="space-y-2">
            {feedback.map((item) => (
              <div key={item._id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 font-bold text-[10px]">{item.severity}</span>
                    <span className="font-bold">{item.category}</span>
                    <span className="px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 font-semibold text-[10px]">{item.status}</span>
                    {item.pageRef && <span className="font-mono text-[10px] text-slate-500">{item.pageRef}</span>}
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">{item.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing({
                    kind: "feedback",
                    id: item._id,
                    label: item.category,
                    status: item.status,
                    severity: item.severity,
                    assignedTo: item.assignedTo || "",
                    internalNotes: item.internalNotes || "",
                    adminResponse: item.adminResponse || "",
                  })}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold shrink-0 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Triage
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Question Reports List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold flex items-center gap-1.5">
            <Flag className="w-4 h-4 text-rose-600" aria-hidden="true" /> Question Reports ({reports.length})
          </h3>
          {recurringQs.length > 0 && (
            <div className="flex flex-wrap gap-1.5 text-[10px]">
              {recurringQs.slice(0, 4).map((r) => (
                <span key={r.questionUid} className="px-2 py-0.5 rounded bg-rose-50 dark:bg-rose-950/40 text-rose-800 dark:text-rose-300 font-mono font-semibold">
                  {r.questionUid}: {r.count}
                </span>
              ))}
            </div>
          )}
        </div>
        {reports.length === 0 ? (
          <p className="text-xs text-slate-500">No question reports match the current filters.</p>
        ) : (
          <div className="space-y-2">
            {reports.map((rp) => (
              <div key={rp._id} className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/60 text-rose-800 dark:text-rose-300 font-bold text-[10px]">{rp.severity}</span>
                    <span className="font-mono font-bold text-blue-800 dark:text-blue-300">{rp.questionUid}</span>
                    <span className="font-semibold">{rp.reason}</span>
                    <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-semibold text-[10px]">{rp.status}</span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-300">{rp.description}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing({
                    kind: "report",
                    id: rp._id,
                    label: rp.questionUid,
                    status: rp.status,
                    severity: rp.severity,
                    assignedTo: rp.assignedTo || "",
                    internalNotes: rp.internalNotes || "",
                    adminResponse: rp.adminResponse || "",
                  })}
                  className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-[11px] font-bold shrink-0 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  Triage
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
