import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  BookCheck,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  EyeOff,
  Flame,
  Play,
  RotateCcw,
  Save,
  Search,
  Settings2,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

const STATUS_BADGE = {
  "Not Started": "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700",
  Learning: "bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-800",
  Completed: "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800",
  "Revision Required": "bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800",
};

function toDateInputValue(dt) {
  if (!dt) return "";
  try {
    return new Date(dt).toISOString().slice(0, 10);
  } catch {
    return "";
  }
}

export default function SyllabusSettingsPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const stream = "CS";
  const isAdmin = user?.role === "admin";

  const [tab, setTab] = useState("tracker"); // "tracker" | "admin"
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [savingKey, setSavingKey] = useState("");
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  // Filters
  const [viewTab, setViewTab] = useState("ALL"); // ALL | COMPLETED | PENDING | REVISION_DUE
  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState({});

  // Completion rule & overall target draft
  const [ruleOpen, setRuleOpen] = useState(false);
  const [ruleDraft, setRuleDraft] = useState({
    requireConcept: true,
    requirePyq: true,
    requireTopicTest: true,
    minPyqsRequired: 1,
    minTestAccuracy: 0,
  });
  const [overallTargetDraft, setOverallTargetDraft] = useState("");

  // Admin blueprint state (only for role === "admin")
  const [adminConfig, setAdminConfig] = useState(null);
  const [adminCounts, setAdminCounts] = useState({});
  const [adminSaving, setAdminSaving] = useState(false);

  const loadProgress = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiRequest(`/syllabus-progress?stream=${stream}`);
      setData(res);
      setRuleDraft({
        requireConcept: res.completionRule?.requireConcept ?? true,
        requirePyq: res.completionRule?.requirePyq ?? true,
        requireTopicTest: res.completionRule?.requireTopicTest ?? true,
        minPyqsRequired: res.completionRule?.minPyqsRequired ?? 1,
        minTestAccuracy: res.completionRule?.minTestAccuracy ?? 0,
      });
      setOverallTargetDraft(toDateInputValue(res.overallTargetDate));
      setExpanded((prev) => {
        if (Object.keys(prev).length > 0) return prev;
        const init = {};
        for (const s of res.subjects || []) init[s.subject] = true;
        return init;
      });
    } catch (err) {
      setError(err.message || "Failed to load syllabus progress");
    } finally {
      setLoading(false);
    }
  }, [stream]);

  useEffect(() => {
    setExpanded({});
    loadProgress();
  }, [loadProgress]);

  useEffect(() => {
    if (isAdmin && tab === "admin") {
      apiRequest(`/questions/meta/syllabus-config?stream=${stream}`)
        .then((res) => {
          setAdminConfig(res.config);
          setAdminCounts(res.subtopicCounts || {});
        })
        .catch(() => {});
    }
  }, [isAdmin, tab, stream]);

  const patchSubtopic = async (subRow, patch) => {
    setSavingKey(subRow.key);
    setError("");
    setMsg("");
    try {
      const updated = await apiRequest("/syllabus-progress/subtopic", {
        method: "PATCH",
        body: {
          stream,
          subject: subRow.subject,
          topic: subRow.topic,
          subtopic: subRow.subtopic,
          ...patch,
        },
      });
      setData(updated);
    } catch (err) {
      setError(err.message || "Could not update subtopic progress");
    } finally {
      setSavingKey("");
    }
  };

  const patchBulk = async (keys, patch, label) => {
    if (!keys.length) return;
    setSavingKey(label || "bulk");
    setError("");
    setMsg("");
    try {
      const updated = await apiRequest("/syllabus-progress/bulk", {
        method: "PATCH",
        body: { stream, keys, ...patch },
      });
      setData(updated);
      setMsg(`Updated ${keys.length} subtopics in ${label}.`);
    } catch (err) {
      setError(err.message || "Could not apply bulk update");
    } finally {
      setSavingKey("");
    }
  };

  const saveRuleAndTarget = async (customBody) => {
    setSavingKey("settings");
    setError("");
    setMsg("");
    try {
      const updated = await apiRequest("/syllabus-progress/settings", {
        method: "PUT",
        body: { stream, ...customBody },
      });
      setData(updated);
      setMsg("Saved syllabus completion settings and recalculated progress.");
    } catch (err) {
      setError(err.message || "Failed to save syllabus settings");
    } finally {
      setSavingKey("");
    }
  };

  const launchSubtopicDrill = async (subRow) => {
    setSavingKey(`drill-${subRow.key}`);
    setError("");
    try {
      const res = await apiRequest("/tests/start", {
        method: "POST",
        body: {
          mode: "TOPIC",
          stream,
          subjects: [subRow.subject],
          subtopics: [subRow.subtopic],
          questionCount: Math.min(10, Math.max(5, subRow.questionCount || 5)),
          durationMinutes: 20,
          negativeMarkingEnabled: true,
        },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message || "Could not launch topic drill");
      setSavingKey("");
    }
  };

  const filteredSubjects = useMemo(() => {
    const subjects = data?.subjects || [];
    const q = search.trim().toLowerCase();
    return subjects
      .map((s) => {
        const topics = s.topics
          .map((t) => {
            const subtopics = t.subtopics.filter((sb) => {
              if (viewTab === "COMPLETED" && sb.status !== "Completed") return false;
              if (viewTab === "PENDING" && sb.status !== "Not Started" && sb.status !== "Learning") return false;
              if (viewTab === "REVISION_DUE" && sb.status !== "Revision Required") return false;
              if (q) {
                const blob = `${s.subject} ${t.topic} ${sb.subtopic}`.toLowerCase();
                if (!blob.includes(q)) return false;
              }
              return true;
            });
            return { ...t, subtopics };
          })
          .filter((t) => t.subtopics.length > 0);
        return { ...s, topics };
      })
      .filter((s) => s.topics.length > 0);
  }, [data, viewTab, search]);

  // Admin blueprint helpers
  const saveAdminBlueprint = async () => {
    if (!adminConfig) return;
    setAdminSaving(true);
    setMsg("");
    setError("");
    try {
      const res = await apiRequest("/questions/meta/syllabus-config", {
        method: "PUT",
        body: {
          stream,
          examYear: Number(adminConfig.examYear),
          title: adminConfig.title,
          subjects: adminConfig.subjects,
        },
      });
      setAdminConfig(res.config);
      setMsg(`Saved global ${res.config.title} blueprint.`);
      await loadProgress();
    } catch (err) {
      setError(err.message || "Failed to save blueprint");
    } finally {
      setAdminSaving(false);
    }
  };

  const resetAdminBlueprint = async () => {
    setAdminSaving(true);
    setMsg("");
    setError("");
    try {
      const res = await apiRequest("/questions/meta/syllabus-config/reset", {
        method: "POST",
        body: { stream },
      });
      setAdminConfig(res.config);
      setMsg(`Reset global GATE ${stream} blueprint.`);
      await loadProgress();
    } catch (err) {
      setError(err.message || "Failed to reset blueprint");
    } finally {
      setAdminSaving(false);
    }
  };

  if (loading || !data) {
    return (
      <AppShell title={`GATE ${stream} Syllabus Tracker`}>
        <div className="py-16 text-center text-sm text-slate-500">Loading GATE {stream} official syllabus &amp; progress...</div>
      </AppShell>
    );
  }

  const ov = data.overall;
  const rule = data.completionRule;

  return (
    <AppShell title={`GATE ${stream} Syllabus Tracker & Progress`}>
      <div className="space-y-6">
        {/* Top Bar: GATE CSE Syllabus Header, Target Date, Admin Tab */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <h2 className="font-bold text-base text-slate-900 dark:text-white flex items-center gap-2">
                  <BookCheck className="w-5 h-5 text-blue-700" /> {data.syllabusTitle} Official Syllabus
                </h2>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-900 text-white text-[11px] font-bold">
                  GATE CSE (CS)
                </span>
                {data.outOfSyllabusExcludedCount > 0 && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-500">
                    <EyeOff className="w-3 h-3" /> {data.outOfSyllabusExcludedCount} Legacy/Out-of-Syllabus Excluded
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Record <strong>Concept</strong>, <strong>PYQ Practice</strong>, and <strong>Topic Test</strong> completion separately.
                Watching a lecture alone sets status to <strong>Learning</strong>—never Completed.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isAdmin && (
                <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-xs mr-1">
                  <button
                    type="button"
                    onClick={() => setTab("tracker")}
                    className={`px-3 py-1.5 font-semibold ${tab === "tracker" ? "bg-slate-900 text-white" : "bg-slate-50 dark:bg-slate-800"}`}
                  >
                    Student Tracker
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab("admin")}
                    className={`px-3 py-1.5 font-semibold ${tab === "admin" ? "bg-slate-900 text-white" : "bg-slate-50 dark:bg-slate-800"}`}
                  >
                    Admin Blueprint
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setRuleOpen((v) => !v)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" /> Completion Rule
              </button>
            </div>
          </div>

          {/* Overall Progress Bar + Target Completion Date */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800 items-center">
            <div className="lg:col-span-8 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-slate-800 dark:text-slate-200">
                  Overall Official Completion: {ov.completionPct}% ({ov.completed} / {ov.totalSubtopics} subtopics)
                </span>
                <span className="text-[11px] text-slate-500">
                  Rule:{" "}
                  {[
                    rule.requireConcept && "Concept",
                    rule.requirePyq && `PYQ (${rule.minPyqsRequired}+)`,
                    rule.requireTopicTest && "Topic Test",
                  ]
                    .filter(Boolean)
                    .join(" + ")}
                </span>
              </div>
              <div className="w-full h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden flex">
                <div
                  className="bg-emerald-600 transition-all"
                  style={{ width: `${ov.totalSubtopics ? (ov.completed / ov.totalSubtopics) * 100 : 0}%` }}
                  title={`Completed: ${ov.completed}`}
                />
                <div
                  className="bg-blue-600 transition-all"
                  style={{ width: `${ov.totalSubtopics ? (ov.learning / ov.totalSubtopics) * 100 : 0}%` }}
                  title={`Learning: ${ov.learning}`}
                />
                <div
                  className="bg-amber-500 transition-all"
                  style={{ width: `${ov.totalSubtopics ? (ov.revisionRequired / ov.totalSubtopics) * 100 : 0}%` }}
                  title={`Revision Required: ${ov.revisionRequired}`}
                />
              </div>
            </div>

            <div className="lg:col-span-4 flex items-center gap-2 text-xs">
              <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
              <div className="flex-1">
                <label className="block text-[10px] font-bold uppercase text-slate-400">Overall Target Date</label>
                <input
                  type="date"
                  value={overallTargetDraft}
                  onChange={(e) => setOverallTargetDraft(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>
              <button
                type="button"
                disabled={savingKey === "settings"}
                onClick={() => saveRuleAndTarget({ overallTargetDate: overallTargetDraft || null })}
                className="px-3 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white font-bold text-xs mt-3.5 shrink-0"
              >
                Save Date
              </button>
            </div>
          </div>

          {/* Configurable Completion Rule Drawer */}
          {ruleOpen && (
            <div className="p-4 rounded-xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-900 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-bold text-indigo-950 dark:text-indigo-200">
                    Configure What Counts as &ldquo;Completed&rdquo;
                  </div>
                  <div className="text-[11px] text-slate-600 dark:text-slate-300">
                    Choose which verified milestones are required before a subtopic turns <strong>Completed</strong>. Watching a lecture alone never satisfies completion.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingKey === "settings"}
                  onClick={() => saveRuleAndTarget({ completionRule: ruleDraft })}
                  className="px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white font-bold flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" /> Apply Rule
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-5">
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleDraft.requireConcept}
                    onChange={(e) => setRuleDraft((p) => ({ ...p, requireConcept: e.target.checked }))}
                    className="accent-indigo-700"
                  />
                  Require Concept Completion
                </label>
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleDraft.requirePyq}
                    onChange={(e) => setRuleDraft((p) => ({ ...p, requirePyq: e.target.checked }))}
                    className="accent-indigo-700"
                  />
                  Require PYQ Practice
                </label>
                <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleDraft.requireTopicTest}
                    onChange={(e) => setRuleDraft((p) => ({ ...p, requireTopicTest: e.target.checked }))}
                    className="accent-indigo-700"
                  />
                  Require Topic Test
                </label>
                <label className="inline-flex items-center gap-2 font-semibold">
                  Min PYQs for Auto-Verify:
                  <select
                    value={ruleDraft.minPyqsRequired}
                    onChange={(e) => setRuleDraft((p) => ({ ...p, minPyqsRequired: Number(e.target.value) }))}
                    className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    {[1, 3, 5, 10].map((n) => (
                      <option key={n} value={n}>{n} PYQ{n > 1 ? "s" : ""}</option>
                    ))}
                  </select>
                </label>
              </div>
            </div>
          )}

          {msg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
            </div>
          )}
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>
          )}
        </div>

        {tab === "admin" && isAdmin && adminConfig ? (
          /* Admin Blueprint Management View */
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-sm flex items-center gap-2">
                  <Settings2 className="w-4 h-4 text-blue-700" /> Global {adminConfig.title} Blueprint Controls
                </h3>
                <p className="text-xs text-slate-500">
                  Admin-only global syllabus inclusion/exclusion and 1M/2M mock blueprint quotas.
                </p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={adminSaving}
                  onClick={resetAdminBlueprint}
                  className="px-3 py-1.5 rounded-lg border text-xs font-semibold flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" /> Reset Default
                </button>
                <button
                  type="button"
                  disabled={adminSaving}
                  onClick={saveAdminBlueprint}
                  className="px-4 py-1.5 rounded-lg bg-blue-900 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Save className="w-3.5 h-3.5" /> Save Blueprint
                </button>
              </div>
            </div>
            <div className="space-y-2">
              {adminConfig.subjects.map((s, sIdx) => (
                <div key={s.name} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div>
                    <span className="font-bold">{s.name}</span>{" "}
                    <span className="text-slate-500">
                      ({s.topics.reduce((a, t) => a + t.subtopics.reduce((x, sb) => x + (adminCounts[`${s.name}::${t.name}::${sb.name}`] || 0), 0), 0)} Qs)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      setAdminConfig((prev) => ({
                        ...prev,
                        subjects: prev.subjects.map((sub, i) => (i === sIdx ? { ...sub, enabled: !sub.enabled } : sub)),
                      }))
                    }
                    className={`px-3 py-1 rounded font-bold ${
                      s.enabled ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600"
                    }`}
                  >
                    {s.enabled ? "Included" : "Excluded"}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <>
            {/* Status Breakdown KPI Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-xs text-slate-500 font-semibold">Completed</div>
                <div className="text-2xl font-bold text-emerald-600 mt-1">{ov.completed}</div>
                <div className="text-[11px] text-slate-500">{ov.completionPct}% of official syllabus</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-xs text-slate-500 font-semibold">Learning (In Progress)</div>
                <div className="text-2xl font-bold text-blue-600 mt-1">{ov.learning}</div>
                <div className="text-[11px] text-slate-500">Needs remaining milestones</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-xs text-slate-500 font-semibold">Revision Required</div>
                <div className="text-2xl font-bold text-amber-600 mt-1">{ov.revisionRequired}</div>
                <div className="text-[11px] text-slate-500">Flagged or revision due</div>
              </div>
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4">
                <div className="text-xs text-slate-500 font-semibold">Not Started</div>
                <div className="text-2xl font-bold text-slate-700 dark:text-slate-200 mt-1">{ov.notStarted}</div>
                <div className="text-[11px] text-slate-500">
                  {ov.overdueCount > 0 ? `${ov.overdueCount} past target date` : "Ready to schedule"}
                </div>
              </div>
            </div>

            {/* Subject-wise Progress Dashboard Grid */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-700" /> Subject-Wise Progress Overview (GATE {stream})
                </h3>
                <span className="text-xs text-slate-500">{data.subjects.length} Official Subjects</span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                {data.subjects.map((s) => (
                  <div key={s.subject} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div className="font-bold text-slate-800 dark:text-slate-100">{s.subject}</div>
                      <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 font-bold text-[10px] shrink-0">
                        {s.completionPct}%
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-200 dark:bg-slate-700 rounded-full overflow-hidden">
                      <div className="h-full bg-emerald-600 rounded-full transition-all" style={{ width: `${s.completionPct}%` }} />
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
                      <span>{s.completed}/{s.totalSubtopics} done · {s.revisionRequired} rev</span>
                      <span>Weight: {s.examWeightMarks}M</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Filter & Search Bar */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: "ALL", label: `All Topics (${ov.totalSubtopics})` },
                  { id: "COMPLETED", label: `Completed (${ov.completed})` },
                  { id: "PENDING", label: `Pending (${ov.pendingCount})` },
                  { id: "REVISION_DUE", label: `Revision Due (${ov.revisionRequired})` },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setViewTab(f.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                      viewTab === f.id
                        ? "bg-blue-900 text-white"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="relative min-w-[220px]">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter subject, topic, or subtopic..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
                />
              </div>
            </div>

            {/* Hierarchical Subject -> Topic -> Subtopic Tracker */}
            {filteredSubjects.length === 0 ? (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-xs text-slate-500">
                No subtopics match your active filter or search query.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredSubjects.map((subj) => {
                  const isOpen = !!expanded[subj.subject];
                  const subjKeys = subj.topics.flatMap((t) => t.subtopics.map((sb) => sb.key));
                  return (
                    <div key={subj.subject} className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                      <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            aria-label={`Toggle ${subj.subject}`}
                            onClick={() => setExpanded((p) => ({ ...p, [subj.subject]: !p[subj.subject] }))}
                            className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                          >
                            {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                          </button>
                          <div>
                            <div className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2 flex-wrap">
                              <span>{subj.subject}</span>
                              <span className="px-2 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold">
                                {subj.completed}/{subj.totalSubtopics} ({subj.completionPct}%)
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">
                              Learning: {subj.learning} · Revision Required: {subj.revisionRequired} · Weight: {subj.examWeightMarks}M
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
                            <span>Subject Target:</span>
                            <input
                              type="date"
                              value={toDateInputValue(subj.targetDate)}
                              onChange={(e) =>
                                saveRuleAndTarget({
                                  subjectTarget: { subject: subj.subject, targetDate: e.target.value || null },
                                })
                              }
                              className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                            />
                          </label>
                          <button
                            type="button"
                            disabled={Boolean(savingKey)}
                            onClick={() => patchBulk(subjKeys, { status: "Completed" }, subj.subject)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold hover:bg-emerald-100"
                          >
                            Mark Subject Done
                          </button>
                        </div>
                      </div>

                      {isOpen && (
                        <div className="px-4 pb-4 pt-2 border-t border-slate-200 dark:border-slate-800 space-y-4 bg-slate-50/40 dark:bg-slate-950/30">
                          {subj.topics.map((top) => (
                            <div key={top.topic} className="space-y-2">
                              <div className="flex items-center justify-between text-xs">
                                <span className="font-bold text-slate-700 dark:text-slate-200">
                                  {top.topic} ({top.completed}/{top.totalSubtopics})
                                </span>
                              </div>

                              <div className="space-y-2">
                                {top.subtopics.map((sb) => {
                                  const isBusy = savingKey === sb.key || savingKey === `drill-${sb.key}`;
                                  return (
                                    <div
                                      key={sb.key}
                                      className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs"
                                    >
                                      <div className="space-y-1 min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-semibold text-slate-900 dark:text-white">{sb.subtopic}</span>
                                          <span className={`px-2 py-0.5 rounded-full border text-[10px] font-bold ${STATUS_BADGE[sb.status]}`}>
                                            {sb.status}
                                          </span>
                                          {sb.isOverdue && (
                                            <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-800 text-[10px] font-bold flex items-center gap-1">
                                              <Clock className="w-2.5 h-2.5" /> Overdue
                                            </span>
                                          )}
                                        </div>
                                        <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-3 gap-y-0.5">
                                          <span>{sb.questionCount} bank Qs</span>
                                          {sb.autoStats?.questionsAttempted > 0 && (
                                            <span className="text-indigo-700 dark:text-indigo-400 font-medium">
                                              Auto-Synced: {sb.autoStats.pyqsSolved} PYQs · {sb.autoStats.topicTestsCount} Drills · {sb.autoStats.accuracy}% acc
                                            </span>
                                          )}
                                        </div>
                                      </div>

                                      {/* Separate Completion Milestones + Status + Target Date */}
                                      <div className="flex flex-wrap items-center gap-2">
                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => patchSubtopic(sb, { lectureWatched: !sb.lectureWatched })}
                                          title="Watching a lecture alone marks Learning, never Completed"
                                          className={`px-2 py-1 rounded border text-[11px] font-semibold transition ${
                                            sb.lectureWatched
                                              ? "bg-slate-800 text-white border-slate-800"
                                              : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                                          }`}
                                        >
                                          Lecture {sb.lectureWatched ? "✓" : ""}
                                        </button>

                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => patchSubtopic(sb, { conceptCompleted: !sb.conceptCompleted })}
                                          className={`px-2 py-1 rounded border text-[11px] font-semibold transition ${
                                            sb.effectiveConcept
                                              ? "bg-blue-700 text-white border-blue-700"
                                              : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                                          }`}
                                        >
                                          Concept {sb.effectiveConcept ? "✓" : ""}
                                        </button>

                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => patchSubtopic(sb, { pyqPracticed: !sb.pyqPracticed })}
                                          className={`px-2 py-1 rounded border text-[11px] font-semibold transition ${
                                            sb.effectivePyq
                                              ? "bg-indigo-700 text-white border-indigo-700"
                                              : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                                          }`}
                                        >
                                          PYQ {sb.effectivePyq ? "✓" : ""}
                                        </button>

                                        <button
                                          type="button"
                                          disabled={isBusy}
                                          onClick={() => patchSubtopic(sb, { topicTestCompleted: !sb.topicTestCompleted })}
                                          className={`px-2 py-1 rounded border text-[11px] font-semibold transition ${
                                            sb.effectiveTopicTest
                                              ? "bg-emerald-700 text-white border-emerald-700"
                                              : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                                          }`}
                                        >
                                          Topic Test {sb.effectiveTopicTest ? "✓" : ""}
                                        </button>

                                        <select
                                          aria-label={`Status for ${sb.subtopic}`}
                                          disabled={isBusy}
                                          value={sb.status}
                                          onChange={(e) => patchSubtopic(sb, { status: e.target.value })}
                                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px] font-semibold"
                                        >
                                          <option value="Not Started">Not Started</option>
                                          <option value="Learning">Learning</option>
                                          <option value="Completed">Completed</option>
                                          <option value="Revision Required">Revision Required</option>
                                        </select>

                                        {sb.status === "Revision Required" && (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => patchSubtopic(sb, { markRevisedNow: true })}
                                            className="px-2 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold flex items-center gap-1"
                                          >
                                            <Flame className="w-3 h-3" /> Revised
                                          </button>
                                        )}

                                        <input
                                          type="date"
                                          aria-label={`Target date for ${sb.subtopic}`}
                                          value={toDateInputValue(sb.targetDate)}
                                          onChange={(e) => patchSubtopic(sb, { targetDate: e.target.value || null })}
                                          className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-[11px]"
                                        />

                                        {sb.questionCount > 0 && (
                                          <button
                                            type="button"
                                            disabled={isBusy}
                                            onClick={() => launchSubtopicDrill(sb)}
                                            className="px-2.5 py-1 rounded bg-blue-900 hover:bg-blue-800 text-white text-[11px] font-bold flex items-center gap-1"
                                          >
                                            <Play className="w-3 h-3 fill-current" /> Drill
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
