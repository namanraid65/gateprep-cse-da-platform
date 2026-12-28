import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  CalendarCheck2,
  CheckCircle2,
  Circle,
  Play,
  RefreshCw,
  Flame,
  UserCheck,
  SlidersHorizontal,
  Plus,
  Trash2,
  CalendarClock,
  AlertTriangle,
} from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

export default function StudyPlannerPage() {
  const { user } = useAuth();
  const stream = "CS";
  const navigate = useNavigate();
  const [plan, setPlan] = useState(null);
  const [todayOverview, setTodayOverview] = useState(null);
  const [syllabusSubjects, setSyllabusSubjects] = useState([]);
  const [days, setDays] = useState(14);
  const [dailyMinutes, setDailyMinutes] = useState(90);
  const [paceMode, setPaceMode] = useState("daily"); // "daily" | "weekly"
  const [dailyHoursInput, setDailyHoursInput] = useState(1.5);
  const [weeklyHoursInput, setWeeklyHoursInput] = useState(10.5);
  const [studyDaysPerWeek, setStudyDaysPerWeek] = useState(7);
  const [prioritySubjects, setPrioritySubjects] = useState([]);
  const [subjectConfidence, setSubjectConfidence] = useState({});
  const [strategy, setStrategy] = useState("auto");
  const [showConfidenceGrid, setShowConfidenceGrid] = useState(true);
  const [selectedMonth, setSelectedMonth] = useState(1);
  const [showAllFocus, setShowAllFocus] = useState(false);
  const [taskFilter, setTaskFilter] = useState("ALL"); // ALL | PENDING | COMPLETED
  const [manualOpen, setManualOpen] = useState(false);
  const [manualForm, setManualForm] = useState({
    subject: "",
    topic: "",
    title: "",
    activityType: "CONCEPT_REVIEW",
    scheduledDate: new Date().toISOString().slice(0, 10),
    estimatedMinutes: 40,
    reason: "",
  });
  const [rescheduling, setRescheduling] = useState(false);
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiRequest(`/ai/study-plan?stream=${stream}`).catch(() => null),
      apiRequest(`/questions/meta/syllabus?stream=${stream}`).catch(() => null),
    ])
      .then(([res, syl]) => {
        if (syl?.syllabus) {
          const names = syl.syllabus.map((s) => s.subject);
          setSyllabusSubjects(names);
          setManualForm((prev) => ({ ...prev, subject: prev.subject || names[0] || "Algorithms" }));
        }
        if (res?.todayOverview) setTodayOverview(res.todayOverview);
        if (res?.plan) {
          setPlan(res.plan);
          if (res.plan.durationDays) setDays(res.plan.durationDays);
          if (res.plan.dailyMinutes) {
            setDailyMinutes(res.plan.dailyMinutes);
            setDailyHoursInput(Number((res.plan.dailyMinutes / 60).toFixed(2)));
          }
          const pref = res.plan.preferences || {};
          if (pref.studyDaysPerWeek) setStudyDaysPerWeek(pref.studyDaysPerWeek);
          const sd = pref.studyDaysPerWeek || 7;
          if (res.plan.dailyMinutes) {
            setWeeklyHoursInput(Number(((res.plan.dailyMinutes * sd) / 60).toFixed(1)));
          }
          if (Array.isArray(pref.prioritySubjects)) setPrioritySubjects(pref.prioritySubjects);
          if (pref.subjectConfidence && typeof pref.subjectConfidence === "object") {
            setSubjectConfidence(pref.subjectConfidence);
          }
          if (pref.strategy) setStrategy(pref.strategy);
        } else {
          setPlan(null);
        }
      })
      .finally(() => setLoading(false));
  }, [stream]);

  const togglePrioritySubject = (subj) => {
    setPrioritySubjects((prev) =>
      prev.includes(subj) ? prev.filter((s) => s !== subj) : [...prev, subj]
    );
  };

  const movePrioritySubject = (index, delta) => {
    setPrioritySubjects((prev) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, moved);
      return copy;
    });
  };

  const setConfidenceFor = (subj, lvl) => {
    setSubjectConfidence((prev) => ({ ...prev, [subj]: lvl }));
  };

  const computedDailyMinutes =
    paceMode === "weekly"
      ? Math.max(30, Math.min(600, Math.round((Number(weeklyHoursInput || 1) * 60) / Math.max(5, studyDaysPerWeek))))
      : Math.max(30, Math.min(600, Math.round(Number(dailyHoursInput || 0.5) * 60)));

  const handleDailyHoursChange = (val) => {
    const hrs = Math.max(0.5, Math.min(10, Number(val) || 0.5));
    setDailyHoursInput(hrs);
    const dm = Math.round(hrs * 60);
    setDailyMinutes(dm);
    setWeeklyHoursInput(Number(((dm * studyDaysPerWeek) / 60).toFixed(1)));
  };

  const handleWeeklyHoursChange = (val) => {
    const hrs = Math.max(3, Math.min(70, Number(val) || 3));
    setWeeklyHoursInput(hrs);
    const dm = Math.max(30, Math.min(600, Math.round((hrs * 60) / Math.max(5, studyDaysPerWeek))));
    setDailyMinutes(dm);
    setDailyHoursInput(Number((dm / 60).toFixed(2)));
  };

  const handleStudyDaysChange = (sd) => {
    setStudyDaysPerWeek(sd);
    if (paceMode === "weekly") {
      const dm = Math.max(30, Math.min(600, Math.round((Number(weeklyHoursInput || 7) * 60) / sd)));
      setDailyMinutes(dm);
      setDailyHoursInput(Number((dm / 60).toFixed(2)));
    } else {
      setWeeklyHoursInput(Number(((dailyMinutes * sd) / 60).toFixed(1)));
    }
  };

  const handleTargetDateChange = (isoDate) => {
    if (!isoDate) return;
    const target = new Date(`${isoDate}T00:00:00`);
    const now = new Date();
    const diffDays = Math.ceil((target.getTime() - now.getTime()) / 86400000);
    if (Number.isFinite(diffDays)) {
      setDays(Math.max(7, Math.min(365, diffDays)));
    }
  };

  const generatePlan = async () => {
    setGenerating(true);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest("/ai/study-plan/generate", {
        method: "POST",
        body: {
          stream,
          days: Number(days),
          dailyMinutes: computedDailyMinutes,
          studyDaysPerWeek: Number(studyDaysPerWeek),
          prioritySubjects,
          subjectConfidence,
          strategy,
        },
      });
      setPlan(res.plan);
      if (res.todayOverview) setTodayOverview(res.todayOverview);
      setSelectedMonth(1);
    } catch (err) {
      setError(err.message || "Could not generate study plan");
    } finally {
      setGenerating(false);
    }
  };

  const handleRescheduleMissed = async () => {
    if (!plan) return;
    setRescheduling(true);
    setError("");
    setNotice("");
    try {
      const res = await apiRequest(`/ai/study-plan/${plan._id}/reschedule`, { method: "POST" });
      setPlan(res.plan);
      setTodayOverview((prev) => (prev ? { ...prev, missedTasksCount: 0, missedTasks: [] } : prev));
      setNotice(
        res.rescheduledCount > 0
          ? `Intelligently rescheduled ${res.rescheduledCount} missed task(s) across upcoming days within your ${plan.dailyMinutes}m/day cap.`
          : "No missed past tasks needed rescheduling."
      );
    } catch (err) {
      setError(err.message || "Could not reschedule missed tasks");
    } finally {
      setRescheduling(false);
    }
  };

  const handleAddManualTask = async (e) => {
    e.preventDefault();
    if (!plan) return;
    setError("");
    setNotice("");
    try {
      const res = await apiRequest(`/ai/study-plan/${plan._id}/task`, {
        method: "POST",
        body: {
          ...manualForm,
          estimatedMinutes: Number(manualForm.estimatedMinutes) || 40,
        },
      });
      setPlan(res.plan);
      setManualForm((p) => ({ ...p, topic: "", title: "", reason: "" }));
      setManualOpen(false);
      setNotice("Manual study task added to your schedule!");
    } catch (err) {
      setError(err.message || "Could not add manual task");
    }
  };

  const handleDeleteTask = async (taskId) => {
    if (!plan) return;
    try {
      const res = await apiRequest(`/ai/study-plan/${plan._id}/task/${taskId}`, { method: "DELETE" });
      setPlan(res.plan);
    } catch (err) {
      setError(err.message || "Could not remove task");
    }
  };

  const toggleTask = async (taskId, current) => {
    if (!plan) return;
    try {
      const res = await apiRequest(`/ai/study-plan/${plan._id}/task/${taskId}`, {
        method: "PATCH",
        body: { completed: !current },
      });
      setPlan(res.plan);
    } catch (err) {
      setError(err.message || "Failed to update task");
    }
  };

  const launchTopicDrill = async (task) => {
    try {
      const isAll = task.subject === "All Subjects";
      const res = await apiRequest("/tests/start", {
        method: "POST",
        body: {
          mode: isAll ? "ADAPTIVE" : "TOPIC",
          stream,
          subjects: isAll ? [] : [task.subject],
          topics: isAll ? [] : [task.topic],
          questionCount: 10,
          durationMinutes: 25,
        },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message || "Could not start drill");
    }
  };

  const totalTasks = plan?.tasks?.length || 0;
  const completedTasks = (plan?.tasks || []).filter((t) => t.completed).length;
  const progressPct = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

  return (
    <AppShell title="Personalized Spaced-Repetition Study Planner">
      <div className="space-y-6">
        {/* Generator Controls */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 max-w-xl">
              <h2 className="font-bold text-base flex items-center gap-2">
                <CalendarCheck2 className="w-5 h-5 text-blue-700" /> Max-Marks GATE Study Schedule Generator
              </h2>
              <p className="text-xs text-slate-500">
                Enter exact <strong>days left for GATE</strong> (or target exam date) and how much you study{" "}
                <strong>per day or per week</strong>. We enforce realistic daily limits and target maximum GATE marks first.
              </p>
            </div>
            <button
              type="button"
              disabled={generating}
              onClick={generatePlan}
              className="px-4 py-2.5 rounded-lg bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold flex items-center gap-2 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${generating ? "animate-spin" : ""}`} />
              {generating ? "Building Schedule..." : plan ? "Regenerate Plan" : "Generate My Plan"}
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
            {/* 1. How many days left for GATE */}
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-2">
              <label className="block font-bold text-slate-700 dark:text-slate-200">
                How many days are left for GATE?
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={7}
                  max={365}
                  value={days}
                  onChange={(e) => setDays(Math.max(7, Math.min(365, Number(e.target.value) || 7)))}
                  aria-label="Days left for GATE"
                  className="w-24 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-sm"
                />
                <span className="text-slate-500 font-medium">days (~{(days / 30).toFixed(1)} months)</span>
              </div>
              <div className="flex flex-wrap gap-1">
                {[
                  { d: 14, lbl: "14d" },
                  { d: 30, lbl: "1M" },
                  { d: 90, lbl: "3M" },
                  { d: 180, lbl: "6M" },
                  { d: 330, lbl: "11M" },
                  { d: 365, lbl: "1Y" },
                ].map((q) => (
                  <button
                    key={q.d}
                    type="button"
                    onClick={() => setDays(q.d)}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                      days === q.d
                        ? "bg-blue-900 text-white border-blue-900"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {q.lbl}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2 pt-1">
                <span className="text-[11px] text-slate-500">Or pick Exam Date:</span>
                <input
                  type="date"
                  onChange={(e) => handleTargetDateChange(e.target.value)}
                  className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                />
              </div>
            </div>

            {/* 2. Study hours per day OR per week */}
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between">
                <label className="font-bold text-slate-700 dark:text-slate-200">How much can you study?</label>
                <div className="inline-flex rounded-lg border border-slate-300 dark:border-slate-700 overflow-hidden text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setPaceMode("daily")}
                    className={`px-2.5 py-1 ${
                      paceMode === "daily" ? "bg-blue-900 text-white" : "bg-white dark:bg-slate-900 text-slate-600"
                    }`}
                  >
                    Per Day
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaceMode("weekly")}
                    className={`px-2.5 py-1 ${
                      paceMode === "weekly" ? "bg-blue-900 text-white" : "bg-white dark:bg-slate-900 text-slate-600"
                    }`}
                  >
                    Per Week
                  </button>
                </div>
              </div>

              {paceMode === "daily" ? (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="0.5"
                    min={0.5}
                    max={10}
                    value={dailyHoursInput}
                    onChange={(e) => handleDailyHoursChange(e.target.value)}
                    aria-label="Hours per day"
                    className="w-24 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-sm"
                  />
                  <span className="text-slate-500 font-medium">
                    hrs / day ({computedDailyMinutes} mins · {Number(((computedDailyMinutes * studyDaysPerWeek) / 60).toFixed(1))}h/wk)
                  </span>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="1"
                    min={3}
                    max={70}
                    value={weeklyHoursInput}
                    onChange={(e) => handleWeeklyHoursChange(e.target.value)}
                    aria-label="Hours per week"
                    className="w-24 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold text-sm"
                  />
                  <span className="text-slate-500 font-medium">
                    hrs / week (= {computedDailyMinutes} mins / study day)
                  </span>
                </div>
              )}

              <div className="flex flex-wrap gap-1">
                {(paceMode === "daily" ? [1, 1.5, 2, 3, 4, 6] : [7, 10, 14, 21, 28, 35]).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => (paceMode === "daily" ? handleDailyHoursChange(val) : handleWeeklyHoursChange(val))}
                    className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                      (paceMode === "daily" ? Number(dailyHoursInput) === val : Number(weeklyHoursInput) === val)
                        ? "bg-blue-900 text-white border-blue-900"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {val}h{paceMode === "daily" ? "/d" : "/wk"}
                  </button>
                ))}
              </div>
            </div>

            {/* 3. Active Study Days Per Week */}
            <div className="p-3.5 rounded-xl bg-slate-50/70 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-2">
              <label className="block font-bold text-slate-700 dark:text-slate-200">
                Active Study Days per Week
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {[
                  { n: 5, lbl: "5 Days (Wknds Off)" },
                  { n: 6, lbl: "6 Days (Sun Off)" },
                  { n: 7, lbl: "7 Days (Daily)" },
                ].map((opt) => (
                  <button
                    key={opt.n}
                    type="button"
                    onClick={() => handleStudyDaysChange(opt.n)}
                    className={`px-2 py-2 rounded-lg text-[11px] font-semibold border transition ${
                      studyDaysPerWeek === opt.n
                        ? "bg-emerald-700 text-white border-emerald-700"
                        : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
                    }`}
                  >
                    {opt.lbl}
                  </button>
                ))}
              </div>
              <div className="text-[11px] text-slate-500">
                {studyDaysPerWeek === 7
                  ? "Weekly mock checkpoints run every 7th day."
                  : `${7 - studyDaysPerWeek} rest day(s) kept free every week; mock runs Day ${studyDaysPerWeek}.`}
              </div>
            </div>
          </div>
        </div>

        {/* Personalization Questionnaire: Interests & Subject Confidence */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-bold text-sm flex items-center gap-2 text-slate-900 dark:text-white">
                <UserCheck className="w-4 h-4 text-emerald-600" /> Personalize Your Schedule (What Do You Know &amp; Want First?)
              </h3>
              <p className="text-xs text-slate-500">
                Tell GATEPrep which subjects you enjoy starting with and your current comfort level—every student gets a unique plan tailored to them.
              </p>
            </div>
            <div className="flex items-center gap-2 text-xs">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={strategy}
                onChange={(e) => setStrategy(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              >
                <option value="auto">Auto (Start With My Interests + Max Marks)</option>
                <option value="interest_first">My Interest Subjects Strictly First</option>
                <option value="max_marks">Pure Max 5Y Marks ROI First</option>
                <option value="weakest_first">Beginner / Weakest Confidence First</option>
              </select>
            </div>
          </div>

          {/* 1. Sequential Study Order (Interest / Priority Subjects) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                1. Click subjects in the exact order you want to finish them (1st → 2nd → 3rd…)
              </label>
              {prioritySubjects.length > 0 && (
                <button
                  type="button"
                  onClick={() => setPrioritySubjects([])}
                  className="text-xs text-blue-700 hover:underline shrink-0"
                >
                  Clear ({prioritySubjects.length})
                </button>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {syllabusSubjects.map((s) => {
                const orderIdx = prioritySubjects.indexOf(s);
                const active = orderIdx !== -1;
                return (
                  <button
                    key={s}
                    type="button"
                    onClick={() => togglePrioritySubject(s)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                      active
                        ? "bg-emerald-700 text-white border-emerald-700"
                        : "bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-emerald-500"
                    }`}
                  >
                    {active ? `${orderIdx + 1}. ` : ""}{s}
                  </button>
                );
              })}
            </div>

            {prioritySubjects.length > 0 && (
              <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 space-y-2">
                <div className="text-[11px] font-bold text-emerald-900 dark:text-emerald-300">
                  Your Study Sequence (planner finishes each subject&apos;s topics before moving to the next):
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {prioritySubjects.map((s, idx) => (
                    <div
                      key={s}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 text-[11px] font-semibold"
                    >
                      <span className="w-4 h-4 rounded-full bg-emerald-700 text-white text-[10px] font-bold flex items-center justify-center">
                        {idx + 1}
                      </span>
                      <span>{s}</span>
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => movePrioritySubject(idx, -1)}
                        aria-label={`Move ${s} earlier`}
                        className="px-1 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                      >
                        ←
                      </button>
                      <button
                        type="button"
                        disabled={idx === prioritySubjects.length - 1}
                        onClick={() => movePrioritySubject(idx, 1)}
                        aria-label={`Move ${s} later`}
                        className="px-1 text-slate-500 hover:text-slate-900 dark:hover:text-white disabled:opacity-30"
                      >
                        →
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePrioritySubject(s)}
                        aria-label={`Remove ${s} from sequence`}
                        className="px-1 text-rose-500 hover:text-rose-700"
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 2. Per-Subject Confidence Level */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-200">
                2. How confident are you in each subject?
                <span className="font-normal text-slate-500 ml-1.5">
                  (Strong = skip basics, light drills only · Beginner = extra foundation)
                </span>
              </label>
              <button
                type="button"
                onClick={() => setShowConfidenceGrid((v) => !v)}
                className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                {showConfidenceGrid ? "Hide Grid" : "Edit Confidence"}
              </button>
            </div>

            {showConfidenceGrid && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {syllabusSubjects.map((s) => {
                  const lvl = subjectConfidence[s] || "moderate";
                  return (
                    <div
                      key={s}
                      className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40 flex flex-col gap-1.5 text-[11px]"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200 leading-snug">
                        {s}
                      </span>
                      <div className="flex items-center gap-1 shrink-0">
                        {[
                          { id: "beginner", label: "Beginner", cls: "bg-rose-600 text-white border-rose-600" },
                          { id: "moderate", label: "Moderate", cls: "bg-blue-700 text-white border-blue-700" },
                          { id: "strong", label: "Strong", cls: "bg-emerald-600 text-white border-emerald-600" },
                        ].map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setConfidenceFor(s, opt.id)}
                            className={`px-2 py-0.5 rounded border font-semibold transition ${
                              lvl === opt.id
                                ? opt.cls
                                : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-500"
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" /> {notice}
          </div>
        )}

        {plan && (todayOverview?.missedTasksCount > 0 || (plan.tasks || []).some((t) => !t.completed && t.scheduledDate && t.scheduledDate < new Date().toISOString().slice(0, 10))) && (
          <div className="bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <div className="font-bold text-amber-900 dark:text-amber-300">Missed Study Tasks Detected</div>
                <div className="text-slate-600 dark:text-slate-300">
                  We can automatically shift missed tasks into upcoming available slots without overloading your {plan.dailyMinutes}m/day cap.
                </div>
              </div>
            </div>
            <button
              type="button"
              disabled={rescheduling}
              onClick={handleRescheduleMissed}
              className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold flex items-center gap-1.5 shrink-0"
            >
              <CalendarClock className="w-3.5 h-3.5" /> {rescheduling ? "Rescheduling..." : "Reschedule Missed Tasks"}
            </button>
          </div>
        )}

        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500">Loading study plan...</div>
        ) : !plan ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              No active study plan yet. Click <strong>Generate My Plan</strong> above to create a spaced-repetition schedule from your attempt history.
            </p>
          </div>
        ) : (
          <>
            {/* Progress, Max-Marks Impact & Weak Topics */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-slate-500">Plan Completion</span>
                  <span className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                    {completedTasks} / {totalTasks} ({progressPct}%)
                  </span>
                </div>
                <div className="w-full h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                  <div className="h-full bg-emerald-600 transition-all" style={{ width: `${progressPct}%` }} />
                </div>
                <div className="text-xs text-slate-500">{plan.title}</div>
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-2 text-xs">
                  <div className="p-2 rounded-lg bg-blue-50 dark:bg-blue-950/40">
                    <div className="text-[10px] text-slate-500 font-semibold">5Y Weightage Targeted</div>
                    <div className="font-bold text-blue-800 dark:text-blue-300">
                      ~{Number(plan.estimatedMarksCoverage || (plan.weakTopics || []).reduce((a, w) => a + (w.avg_marks || 0), 0)).toFixed(1)} Marks
                    </div>
                  </div>
                  <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/40">
                    <div className="text-[10px] text-slate-500 font-semibold">Est. Recoverable Gain</div>
                    <div className="font-bold text-emerald-700 dark:text-emerald-400">
                      +{Number(plan.expectedScoreBoost || (plan.weakTopics || []).reduce((a, w) => a + (w.potential_gain || 0), 0)).toFixed(1)} Marks
                    </div>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="font-bold text-xs uppercase text-slate-500 flex items-center gap-1.5">
                    <Flame className="w-4 h-4 text-amber-500" />
                    Top Score-ROI Subtopics Prioritized ({(plan.weakTopics || []).length} scheduled)
                  </div>
                  {(plan.weakTopics || []).length > 10 && (
                    <button
                      type="button"
                      onClick={() => setShowAllFocus((v) => !v)}
                      className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      {showAllFocus ? "Show Top 10" : `Show All ${(plan.weakTopics || []).length}`}
                    </button>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {(showAllFocus ? plan.weakTopics || [] : (plan.weakTopics || []).slice(0, 10)).map((w, i) => (
                    <span
                      key={i}
                      className="px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-semibold flex items-center gap-1.5 flex-wrap"
                    >
                      <span>
                        {w.topic}
                        {w.subject && w.subject !== w.topic ? ` (${w.subject})` : ""}
                      </span>
                      <span className="text-rose-700 dark:text-rose-400">
                        · {w.accuracy != null && w.attempted !== false ? `${Math.round(w.accuracy)}% acc` : "Unattempted"}
                      </span>
                      {w.avg_marks > 0 && (
                        <span className="px-1.5 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                          ~{w.avg_marks}M ({w.appearance_pct || 100}% 5Y)
                        </span>
                      )}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            {/* Multi-Month 3-Phase Roadmap Summary (for 2–12 Month plans) */}
            {plan.roadmapPhases?.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {plan.roadmapPhases.map((ph) => (
                  <div
                    key={ph.phase}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span className="text-blue-700 dark:text-blue-400 uppercase">{ph.label}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                        Days {ph.start_day}–{ph.end_day}
                      </span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300">{ph.goal}</p>
                  </div>
                ))}
              </div>
            )}

            {/* Month Tabs when schedule spans > 30 days */}
            {(plan.durationDays || 0) > 30 && (
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-1.5">
                <span className="text-xs font-bold text-slate-500 mr-2">Browse by Month:</span>
                {Array.from({ length: Math.ceil((plan.durationDays || 30) / 30) }, (_, mIdx) => {
                  const mNum = mIdx + 1;
                  const sDay = mIdx * 30 + 1;
                  const eDay = Math.min(plan.durationDays, mNum * 30);
                  return (
                    <button
                      key={mNum}
                      type="button"
                      onClick={() => setSelectedMonth(mNum)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                        selectedMonth === mNum
                          ? "bg-blue-900 text-white"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
                      }`}
                    >
                      Month {mNum} (D{sDay}–{eDay})
                    </button>
                  );
                })}
              </div>
            )}

            {/* Manual Task & Filter Controls */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { id: "ALL", label: `All Tasks (${totalTasks})` },
                    { id: "PENDING", label: `Pending (${totalTasks - completedTasks})` },
                    { id: "COMPLETED", label: `Completed (${completedTasks})` },
                  ].map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTaskFilter(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                        taskFilter === f.id
                          ? "bg-blue-900 text-white"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setManualOpen((v) => !v)}
                  className="px-3.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Manual Task
                </button>
              </div>

              {manualOpen && (
                <form onSubmit={handleAddManualTask} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <select
                    value={manualForm.subject}
                    onChange={(e) => setManualForm((p) => ({ ...p, subject: e.target.value }))}
                    className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  >
                    {(syllabusSubjects.length ? syllabusSubjects : ["Algorithms", "Operating System", "Databases"]).map((s) => (
                      <option key={s} value={s}>{s}</option>
                    ))}
                  </select>
                  <input
                    required
                    value={manualForm.topic}
                    onChange={(e) => setManualForm((p) => ({ ...p, topic: e.target.value }))}
                    placeholder="Topic / Subtopic (e.g. BCNF)"
                    className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                  <input
                    required
                    value={manualForm.title}
                    onChange={(e) => setManualForm((p) => ({ ...p, title: e.target.value }))}
                    placeholder="Task title (e.g. Solve 15 BCNF PYQs)"
                    className="px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={manualForm.scheduledDate}
                      onChange={(e) => setManualForm((p) => ({ ...p, scheduledDate: e.target.value }))}
                      className="flex-1 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                    />
                    <input
                      type="number"
                      min={10}
                      max={240}
                      value={manualForm.estimatedMinutes}
                      onChange={(e) => setManualForm((p) => ({ ...p, estimatedMinutes: e.target.value }))}
                      title="Duration in minutes"
                      className="w-16 px-2 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center"
                    />
                  </div>
                  <input
                    value={manualForm.reason}
                    onChange={(e) => setManualForm((p) => ({ ...p, reason: e.target.value }))}
                    placeholder="Why / Note (optional)"
                    className="sm:col-span-2 lg:col-span-3 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
                  />
                  <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold">
                    Save Manual Task
                  </button>
                </form>
              )}
            </div>

            {/* Schedule Tasks Grouped Day-by-Day (strictly capped to dailyMinutes & <= 2-3 topics/day) */}
            <div className="space-y-4">
              {Object.entries(
                (plan.tasks || [])
                  .filter((t) => {
                    if (taskFilter === "PENDING" && t.completed) return false;
                    if (taskFilter === "COMPLETED" && !t.completed) return false;
                    if ((plan.durationDays || 0) <= 30) return true;
                    const sDay = (selectedMonth - 1) * 30 + 1;
                    const eDay = selectedMonth * 30;
                    return t.day >= sDay && t.day <= eDay;
                  })
                  .reduce((acc, t) => {
                    const k = t.day || 1;
                    if (!acc[k]) acc[k] = [];
                    acc[k].push(t);
                    return acc;
                  }, {})
              )
                .sort((a, b) => Number(a[0]) - Number(b[0]))
                .map(([dayNum, dayTasks]) => {
                  const dayMinsTotal = dayTasks.reduce((sum, t) => sum + (t.estimatedMinutes || 0), 0);
                  const dateLabel = dayTasks[0]?.scheduledDate || "";
                  return (
                    <div
                      key={dayNum}
                      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
                    >
                      <div className="px-4 py-2.5 bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="font-bold text-slate-900 dark:text-white">
                          Day {dayNum} {dateLabel ? `· ${dateLabel}` : ""}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 font-semibold">
                            {dayTasks.length} topic{dayTasks.length === 1 ? "" : "s"}
                          </span>
                          <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-bold">
                            {dayMinsTotal} / {plan.dailyMinutes || dailyMinutes} mins
                          </span>
                        </div>
                      </div>
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {dayTasks.map((task) => (
                          <div
                            key={task.taskId}
                            className={`p-4 flex flex-wrap items-center justify-between gap-3 transition ${
                              task.completed ? "opacity-75" : ""
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <button
                                type="button"
                                onClick={() => toggleTask(task.taskId, task.completed)}
                                className="mt-0.5 text-slate-400 hover:text-emerald-600 shrink-0"
                                title="Toggle completion"
                              >
                                {task.completed ? (
                                  <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                                ) : (
                                  <Circle className="w-5 h-5" />
                                )}
                              </button>
                              <div className="space-y-1 min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                                  <span className="px-2 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 font-semibold">
                                    {task.activityType.replace(/_/g, " ")}
                                  </span>
                                  {task.revisionStage && (
                                    <span className="px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-800 dark:text-blue-300 font-bold">
                                      {task.revisionStage.replace("_", " ")}
                                    </span>
                                  )}
                                  {task.rescheduledFromDate && (
                                    <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
                                      Rescheduled ({task.rescheduledFromDate})
                                    </span>
                                  )}
                                  {task.mistakeCount > 0 && (
                                    <span className="px-2 py-0.5 rounded bg-rose-100 text-rose-800 font-bold">
                                      {task.mistakeCount} Mistakes
                                    </span>
                                  )}
                                  <span className="text-slate-500">
                                    {task.targetDifficulty} · {task.estimatedMinutes} mins
                                  </span>
                                  {task.avgMarks > 0 && (
                                    <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 font-bold">
                                      Weight: ~{task.avgMarks}M ({task.appearancePct || 100}% 5Y)
                                      {task.potentialGain > 0 ? ` · +${task.potentialGain}M gain` : ""}
                                    </span>
                                  )}
                                </div>
                                <div className={`font-bold text-sm ${task.completed ? "line-through text-slate-500" : ""}`}>
                                  {task.title}
                                </div>
                                {task.reason && (
                                  <div className="text-[11px] text-slate-500">
                                    <strong>Why:</strong> {task.reason}
                                  </div>
                                )}
                                {task.recommendedQuestions?.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                                    <span>Recommended PYQs:</span>
                                    {task.recommendedQuestions.map((rq) => (
                                      <span key={rq.uid} className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 font-mono">
                                        {rq.uid}
                                      </span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {task.source === "MANUAL" && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteTask(task.taskId)}
                                  title="Delete manual task"
                                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-rose-600"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => launchTopicDrill(task)}
                                className="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-800 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                              >
                                <Play className="w-3.5 h-3.5" /> Start Drill
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
