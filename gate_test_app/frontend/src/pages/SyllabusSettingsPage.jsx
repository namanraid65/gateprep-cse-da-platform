import React, { useEffect, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Save,
  Settings2,
  CheckCircle2,
  EyeOff,
} from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";

export default function SyllabusSettingsPage() {
  const [config, setConfig] = useState(null);
  const [subtopicCounts, setSubtopicCounts] = useState({});
  const [expanded, setExpanded] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const loadConfig = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await apiRequest("/questions/meta/syllabus-config");
      setConfig(res.config);
      setSubtopicCounts(res.subtopicCounts || {});
    } catch (err) {
      setError(err.message || "Failed to load syllabus configuration");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const updateYear = (yr) => {
    const num = Number(yr) || 2027;
    setConfig((prev) => ({
      ...prev,
      examYear: num,
      title: `GATE CSE ${num}`,
    }));
  };

  const toggleSubject = (sIdx) => {
    setConfig((prev) => {
      const subjects = prev.subjects.map((s, i) =>
        i === sIdx ? { ...s, enabled: !s.enabled } : s
      );
      return { ...prev, subjects };
    });
  };

  const updateWeight = (sIdx, field, val) => {
    const n = Math.max(0, Math.min(30, Number(val) || 0));
    setConfig((prev) => {
      const subjects = prev.subjects.map((s, i) =>
        i === sIdx ? { ...s, [field]: n } : s
      );
      return { ...prev, subjects };
    });
  };

  const toggleTopic = (sIdx, tIdx) => {
    setConfig((prev) => {
      const subjects = prev.subjects.map((s, si) => {
        if (si !== sIdx) return s;
        return {
          ...s,
          topics: s.topics.map((t, ti) =>
            ti === tIdx
              ? {
                  ...t,
                  enabled: !t.enabled,
                  subtopics: t.subtopics.map((sb) => ({ ...sb, enabled: !t.enabled })),
                }
              : t
          ),
        };
      });
      return { ...prev, subjects };
    });
  };

  const toggleSubtopic = (sIdx, tIdx, sbIdx) => {
    setConfig((prev) => {
      const subjects = prev.subjects.map((s, si) => {
        if (si !== sIdx) return s;
        return {
          ...s,
          topics: s.topics.map((t, ti) => {
            if (ti !== tIdx) return t;
            const nextSubs = t.subtopics.map((sb, sbi) =>
              sbi === sbIdx ? { ...sb, enabled: !sb.enabled } : sb
            );
            return {
              ...t,
              enabled: nextSubs.some((x) => x.enabled),
              subtopics: nextSubs,
            };
          }),
        };
      });
      return { ...prev, subjects };
    });
  };

  const handleSave = async () => {
    if (!config) return;
    setSaving(true);
    setMsg("");
    setError("");
    try {
      const res = await apiRequest("/questions/meta/syllabus-config", {
        method: "PUT",
        body: {
          examYear: Number(config.examYear),
          title: config.title,
          subjects: config.subjects,
        },
      });
      setConfig(res.config);
      setMsg(
        `Saved ${res.config.title} syllabus! Out-of-syllabus subjects & subtopics are now hidden across Practice, Custom Tests, Mocks, Adaptive ML Tests, and Question Bank.`
      );
      window.dispatchEvent(new Event("gateprep-syllabus-updated"));
    } catch (err) {
      setError(err.message || "Failed to save syllabus configuration");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setSaving(true);
    setMsg("");
    setError("");
    try {
      const res = await apiRequest("/questions/meta/syllabus-config/reset", { method: "POST" });
      setConfig(res.config);
      setMsg("Reset to canonical GATE CSE 2027 syllabus (Legacy removed topics excluded).");
      window.dispatchEvent(new Event("gateprep-syllabus-updated"));
    } catch (err) {
      setError(err.message || "Failed to reset syllabus");
    } finally {
      setSaving(false);
    }
  };

  if (loading || !config) {
    return (
      <AppShell title="Yearly Syllabus Configuration">
        <div className="py-16 text-center text-sm text-slate-500">Loading configurable GATE syllabus...</div>
      </AppShell>
    );
  }

  const enabledSubjects = config.subjects.filter((s) => s.enabled);
  const totalMockQs = enabledSubjects.reduce((acc, s) => acc + (s.m1 || 0) + (s.m2 || 0), 0);
  const totalMockMarks = enabledSubjects.reduce((acc, s) => acc + (s.m1 || 0) + 2 * (s.m2 || 0), 0);

  return (
    <AppShell title="Yearly GATE Syllabus & Weightage Configuration">
      <div className="space-y-6">
        {/* Top Config Controls */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-2xl">
              <h2 className="font-bold text-base flex items-center gap-2 text-slate-900 dark:text-white">
                <Settings2 className="w-5 h-5 text-blue-700" /> Dynamic Yearly Syllabus Manager
              </h2>
              <p className="text-xs text-slate-500">
                GATE syllabus topics and weightages can evolve every year. Toggle which subjects, topics, and subtopics
                are active for your target exam year—anything toggled OFF (like Legacy Out-of-Syllabus topics) is
                automatically excluded from Practice, Custom Tests, Full Mocks, Adaptive Tests, and Question Bank.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={saving}
                onClick={handleReset}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold flex items-center gap-1.5 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset Default
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSave}
                className="px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-60"
              >
                <Save className="w-3.5 h-3.5" /> {saving ? "Saving..." : "Save Syllabus Config"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <label className="block font-semibold mb-1">Target GATE Year</label>
              <input
                type="number"
                min={2024}
                max={2040}
                value={config.examYear}
                onChange={(e) => updateYear(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-bold"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Active Syllabus Label</label>
              <input
                type="text"
                value={config.title}
                onChange={(e) => setConfig((p) => ({ ...p, title: e.target.value }))}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              />
            </div>
            <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900">
              <div className="text-slate-500">Active Subjects</div>
              <div className="font-bold text-sm text-blue-900 dark:text-blue-200">
                {enabledSubjects.length} / {config.subjects.length} Included
              </div>
            </div>
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900">
              <div className="text-slate-500">Mock Blueprint Total</div>
              <div className="font-bold text-sm text-emerald-800 dark:text-emerald-300">
                {totalMockQs} Qs · {totalMockMarks} Marks
              </div>
            </div>
          </div>

          {msg && (
            <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" /> {msg}
            </div>
          )}
          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">{error}</div>
          )}
        </div>

        {/* Subject + Topic + Subtopic Toggles */}
        <div className="space-y-3">
          {config.subjects.map((subj, sIdx) => {
            const isOpen = !!expanded[subj.name];
            const subTotal = subj.topics.reduce(
              (acc, t) =>
                acc +
                t.subtopics.reduce(
                  (a, sb) => a + (subtopicCounts[`${subj.name}::${t.name}::${sb.name}`] || 0),
                  0
                ),
              0
            );
            const enabledSubs = subj.topics.reduce(
              (acc, t) => acc + t.subtopics.filter((sb) => sb.enabled).length,
              0
            );
            const totalSubs = subj.topics.reduce((acc, t) => acc + t.subtopics.length, 0);

            return (
              <div
                key={subj.name}
                className={`rounded-xl border transition overflow-hidden ${
                  subj.enabled
                    ? "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800"
                    : "bg-slate-50/70 dark:bg-slate-950/60 border-dashed border-slate-300 dark:border-slate-800 opacity-80"
                }`}
              >
                <div className="px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => setExpanded((p) => ({ ...p, [subj.name]: !p[subj.name] }))}
                      className="p-1 rounded hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      {isOpen ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                    </button>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">{subj.name}</span>
                        {!subj.enabled && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold">
                            <EyeOff className="w-3 h-3" /> Excluded (Out of Syllabus)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {enabledSubs}/{totalSubs} subtopics active · {subTotal} bank questions
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    {subj.enabled && (
                      <div className="flex items-center gap-2">
                        <label className="text-[11px] text-slate-500 flex items-center gap-1">
                          1M:
                          <input
                            type="number"
                            min={0}
                            max={30}
                            value={subj.m1}
                            onChange={(e) => updateWeight(sIdx, "m1", e.target.value)}
                            className="w-12 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center font-semibold"
                          />
                        </label>
                        <label className="text-[11px] text-slate-500 flex items-center gap-1">
                          2M:
                          <input
                            type="number"
                            min={0}
                            max={30}
                            value={subj.m2}
                            onChange={(e) => updateWeight(sIdx, "m2", e.target.value)}
                            className="w-12 px-1.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center font-semibold"
                          />
                        </label>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => toggleSubject(sIdx)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                        subj.enabled
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 hover:bg-emerald-200"
                          : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300 hover:bg-slate-300"
                      }`}
                    >
                      {subj.enabled ? "In Syllabus" : "Enable in Syllabus"}
                    </button>
                  </div>
                </div>

                {isOpen && (
                  <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/40 dark:bg-slate-950/30">
                    {subj.topics.map((top, tIdx) => (
                      <div key={top.name} className="space-y-2">
                        {subj.topics.length > 1 && (
                          <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={top.enabled}
                              disabled={!subj.enabled}
                              onChange={() => toggleTopic(sIdx, tIdx)}
                              className="rounded border-slate-300"
                            />
                            {top.name}
                          </label>
                        )}
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {top.subtopics.map((sb, sbIdx) => {
                            const cnt = subtopicCounts[`${subj.name}::${top.name}::${sb.name}`] || 0;
                            return (
                              <label
                                key={sb.name}
                                className={`flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer transition ${
                                  subj.enabled && sb.enabled
                                    ? "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700"
                                    : "bg-slate-100/70 dark:bg-slate-900/40 border-slate-200 dark:border-slate-800 text-slate-400"
                                }`}
                              >
                                <input
                                  type="checkbox"
                                  checked={subj.enabled && sb.enabled}
                                  disabled={!subj.enabled}
                                  onChange={() => toggleSubtopic(sIdx, tIdx, sbIdx)}
                                  className="mt-0.5 rounded border-slate-300"
                                />
                                <div className="min-w-0">
                                  <div className="font-medium leading-snug">{sb.name}</div>
                                  <div className="text-[10px] text-slate-500">{cnt} Qs</div>
                                </div>
                              </label>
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
      </div>
    </AppShell>
  );
}
