import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarCheck2, CheckCircle2, Circle, Play, RefreshCw, Flame } from "lucide-react";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";

export default function StudyPlannerPage() {
  const navigate = useNavigate();
  const [plan, setPlan] = useState(null);
  const [days, setDays] = useState(14);
  const [dailyMinutes, setDailyMinutes] = useState(90);
  const [selectedMonth, setSelectedMonth] = useState(1);
  const [showAllFocus, setShowAllFocus] = useState(false);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest("/ai/study-plan")
      .then((res) => {
        setPlan(res.plan);
        if (res.plan?.durationDays) setDays(res.plan.durationDays);
        if (res.plan?.dailyMinutes) setDailyMinutes(res.plan.dailyMinutes);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const generatePlan = async () => {
    setGenerating(true);
    setError("");
    try {
      const res = await apiRequest("/ai/study-plan/generate", {
        method: "POST",
        body: { days: Number(days), dailyMinutes: Number(dailyMinutes) },
      });
      setPlan(res.plan);
      setSelectedMonth(1);
    } catch (err) {
      setError(err.message || "Could not generate study plan");
    } finally {
      setGenerating(false);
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
          stream: "CS",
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
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1 max-w-xl">
            <h2 className="font-bold text-base flex items-center gap-2">
              <CalendarCheck2 className="w-5 h-5 text-blue-700" /> Max-Marks GATE Study Schedule Generator
            </h2>
            <p className="text-xs text-slate-500">
              Ranks weak &amp; untouched subtopics by <strong>Expected Recoverable Marks</strong> (5-Year Avg Marks × Paper Appearance % × Accuracy Gap) using spaced repetition (Concept Review → Day +2 → Day +6) so every hour targets maximum GATE score.
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-3 text-xs">
            <div>
              <label className="block font-semibold mb-1">Plan Horizon (Sprint → 11 Months)</label>
              <select
                value={[7, 14, 21, 30, 60, 90, 180, 270, 330, 365].includes(days) ? days : "custom"}
                onChange={(e) => {
                  if (e.target.value !== "custom") setDays(Number(e.target.value));
                }}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              >
                <option value={7}>7 Days (1-Week Sprint)</option>
                <option value={14}>14 Days (2-Week Boost)</option>
                <option value={21}>21 Days (3-Week Cycle)</option>
                <option value={30}>1 Month (30 Days)</option>
                <option value={60}>2 Months (60 Days)</option>
                <option value={90}>3 Months (90 Days)</option>
                <option value={180}>6 Months (180 Days)</option>
                <option value={270}>9 Months (270 Days)</option>
                <option value={330}>11 Months (330 Days · Full GATE Roadmap)</option>
                <option value={365}>12 Months (365 Days · Full Year)</option>
                <option value="custom">Custom ({days} Days)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">Or Exact Days</label>
              <input
                type="number"
                min={7}
                max={365}
                value={days}
                onChange={(e) => setDays(Math.max(7, Math.min(365, Number(e.target.value) || 7)))}
                className="w-20 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 font-semibold"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Daily Study Time</label>
              <select
                value={dailyMinutes}
                onChange={(e) => setDailyMinutes(Number(e.target.value))}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                <option value={60}>60 min / day</option>
                <option value={90}>90 min / day</option>
                <option value={120}>120 min / day</option>
                <option value={180}>180 min / day</option>
              </select>
            </div>
            <button
              type="button"
              disabled={generating}
              onClick={generatePlan}
              className="px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white font-bold flex items-center gap-2 disabled:opacity-60"
            >
              <RefreshCw className={`w-4 h-4 ${generating ? "animate-spin" : ""}`} />
              {generating ? "Building Schedule..." : plan ? "Regenerate Plan" : "Generate My Plan"}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 text-xs text-rose-700 dark:text-rose-300">
            {error}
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
                      <span className="text-rose-700 dark:text-rose-400">· {Math.round(w.accuracy)}% acc</span>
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

            {/* Schedule Tasks Grouped Day-by-Day (strictly capped to dailyMinutes & <= 2-3 topics/day) */}
            <div className="space-y-4">
              {Object.entries(
                (plan.tasks || [])
                  .filter((t) => {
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

                            <button
                              type="button"
                              onClick={() => launchTopicDrill(task)}
                              className="px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-blue-800 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 shrink-0"
                            >
                              <Play className="w-3.5 h-3.5" /> Start Drill
                            </button>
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
