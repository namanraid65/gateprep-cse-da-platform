import React, { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ClipboardCheck,
  Trophy,
  Target,
  AlertTriangle,
  ArrowRight,
  Play,
  BookOpen,
  Bot,
  CalendarCheck2,
  Search,
  Sparkles,
  Flame,
  CheckCircle2,
  Circle,
  Compass,
  RefreshCw,
} from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import AppShell from "../components/AppShell";
import { apiRequest } from "../utils/api";
import { useAuth } from "../context/AuthContext";

export default function DashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const stream = "CS";

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [activeTests, setActiveTests] = useState([]);
  const [recs, setRecs] = useState([]);
  const [recQuery, setRecQuery] = useState("");
  const [recLoading, setRecLoading] = useState(true);
  const [startingKey, setStartingKey] = useState("");
  const [rescheduling, setRescheduling] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const tzOffsetMinutes = -new Date().getTimezoneOffset();
      const [overviewRes, activeRes] = await Promise.all([
        apiRequest(`/analytics/overview?stream=${stream}&tzOffsetMinutes=${tzOffsetMinutes}`),
        apiRequest("/tests/active").catch(() => ({ activeAttempts: [] })),
      ]);
      setData(overviewRes);
      setActiveTests(activeRes.activeAttempts || []);
    } catch (err) {
      setError(err.message || "Unable to load dashboard analytics. Please retry.");
    } finally {
      setLoading(false);
    }

    setRecLoading(true);
    apiRequest(`/ai/recommendations?stream=${stream}`)
      .then((r) => setRecs(r.recommendations || []))
      .catch(() => {})
      .finally(() => setRecLoading(false));
  }, [stream]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const handleSemanticSearch = async (e) => {
    e.preventDefault();
    if (!recQuery.trim()) return;
    setRecLoading(true);
    try {
      const res = await apiRequest("/ai/recommendations/search", {
        method: "POST",
        body: { query: recQuery.trim(), topK: 4, stream },
      });
      setRecs(res.results || []);
    } catch {
      // keep existing suggestions
    } finally {
      setRecLoading(false);
    }
  };

  const toggleTodayTask = async (planId, taskId, curCompleted) => {
    try {
      await apiRequest(`/ai/study-plan/${planId}/task/${taskId}`, {
        method: "PATCH",
        body: { completed: !curCompleted },
      });
      await loadDashboard();
    } catch (err) {
      setError(err.message || "Could not update task status");
    }
  };

  const handleRescheduleMissed = async (planId) => {
    if (!planId) return;
    setRescheduling(true);
    try {
      await apiRequest(`/ai/study-plan/${planId}/reschedule`, { method: "POST" });
      await loadDashboard();
    } catch (err) {
      setError(err.message || "Could not reschedule missed tasks");
    } finally {
      setRescheduling(false);
    }
  };

  const launchDrill = async (payload, key) => {
    setStartingKey(key);
    setError("");
    try {
      const res = await apiRequest("/tests/start", {
        method: "POST",
        body: { stream, negativeMarkingEnabled: true, ...payload },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message || "Could not launch practice session");
      setStartingKey("");
    }
  };

  const launchMistakeDrill = async (key = "today_mistake_drill") => {
    setStartingKey(key);
    setError("");
    try {
      const res = await apiRequest("/mistakes/practice-test", {
        method: "POST",
        body: { stream, onlyUnresolved: true, count: 15, durationMinutes: 25 },
      });
      navigate(`/exam/${res.attemptId}`);
    } catch (err) {
      setError(err.message || "Could not launch mistake revision drill");
      setStartingKey("");
    }
  };

  if (loading) {
    return (
      <AppShell title="Dashboard">
        <div className="py-16 text-center text-sm text-slate-500" role="status">
          Loading your GATE {stream} preparation telemetry...
        </div>
      </AppShell>
    );
  }

  const kpis = data?.kpis || {};
  const readiness = data?.readiness || { calibrated: false, projectedScore: 0, maxScore: 100, band: "Not Calibrated" };
  const dailyGoal = data?.dailyGoal;
  const po = data?.plannerOverview;
  const revisionTasks = data?.todayRevisionTasks || [];
  const upcomingMock = data?.upcomingMock;
  const continueLearning = data?.continueLearning;

  const dueMistakeItems =
    po?.mistakeRevisionsDue ??
    (po?.revisionDueToday || []).filter((r) => r.source === "MISTAKE_NOTEBOOK");
  const dueMistakeCount =
    typeof po?.mistakeRevisionsDueCount === "number"
      ? po.mistakeRevisionsDueCount
      : dueMistakeItems.length;
  const unresolvedMistakeCount =
    typeof po?.unresolvedMistakesCount === "number" ? po.unresolvedMistakesCount : 0;
  const primaryWeakTopic = data?.weakTopics?.[0] || null;
  const primaryMistakeTopic = !primaryWeakTopic ? po?.weakTopicsFromMistakes?.[0] || null : null;

  const dailyPct = po?.dailyGoalProgress
    ? po.dailyGoalProgress.pct
    : dailyGoal?.targetMinutes
    ? Math.min(100, Math.round(((dailyGoal.completedMinutes || 0) / dailyGoal.targetMinutes) * 100))
    : 0;

  return (
    <AppShell title={`Welcome back, ${user?.name?.split(" ")[0] || "Aspirant"}`}>
      <div className="space-y-6">
        {error && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-300 flex items-center justify-between gap-3"
          >
            <span>{error}</span>
            <button
              type="button"
              onClick={loadDashboard}
              className="px-3 py-1 rounded bg-rose-600 text-white font-semibold flex items-center gap-1 shrink-0"
            >
              <RefreshCw className="w-3 h-3" /> Retry
            </button>
          </div>
        )}

        {/* Top Context Bar: Stream Selector, Streak & Interrupted Exam Resume */}
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span className="font-semibold text-slate-500">Exam Mode:</span>
              <span className="px-3 py-1 rounded-lg bg-blue-900 text-white font-bold">
                GATE CSE (CS)
              </span>
            </div>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-800 dark:text-amber-300">
              <Flame className="w-3.5 h-3.5 text-amber-500" />
              {kpis.studyStreakDays > 0
                ? `${kpis.studyStreakDays}-Day Study Streak`
                : kpis.studiedToday
                ? "Active Today"
                : "0-Day Streak — Start Today"}
              {kpis.lastActiveStudyDate && (
                <span className="font-normal text-[11px] opacity-80">· Last: {kpis.lastActiveStudyDate}</span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-500 font-medium">Readiness:</span>
            <span
              className={`px-2.5 py-1 rounded-lg font-bold ${
                readiness.calibrated
                  ? "bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              }`}
            >
              {readiness.calibrated
                ? `${readiness.projectedScore}/${readiness.maxScore} · ${readiness.band} (${readiness.confidence || "Low"} Confidence)`
                : "Insufficient Data"}
            </span>
          </div>
        </div>

        {/* Urgent Resume Interrupted Session Banner */}
        {activeTests.length > 0 && (() => {
          const act = activeTests[0];
          const isPrac = Boolean(act.isPracticeMode) || (act.mode !== "FULL_MOCK" && act.mode !== "PYQ_PAPER");
          const secs = isPrac ? act.elapsedSeconds || 0 : act.remainingSeconds || 0;
          return (
            <div className="bg-amber-50 dark:bg-amber-950/50 border-2 border-amber-400 dark:border-amber-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 shadow-xs">
              <div className="space-y-0.5">
                <div className="text-xs font-bold uppercase tracking-wider text-amber-800 dark:text-amber-300">
                  {isPrac ? "Practice Session In Progress · Resume Available" : "Interrupted Examination In Progress · Resume Available"}
                </div>
                <div className="text-sm font-bold text-slate-900 dark:text-white">{act.title}</div>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  Answered {act.answeredCount}/{act.questionCount} Qs ·{" "}
                  <strong>
                    {Math.floor(secs / 60)}m {secs % 60}s
                  </strong>{" "}
                  {isPrac ? "elapsed (untimed practice)" : "left on server timer"}
                </div>
              </div>
              <Link
                to={`/exam/${act._id}`}
                className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> {isPrac ? "Resume Practice" : "Resume Exam"}
              </Link>
            </div>
          );
        })()}

        {/* ==================== 1. WHAT HAVE I ACHIEVED? ==================== */}
        <section aria-labelledby="dash-achieved-heading" className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 id="dash-achieved-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              1. What Have I Achieved?
            </h2>
            <span className="text-xs text-slate-500">
              Active GATE {stream} Bank: <strong>{kpis.totalBankQuestions || 0}</strong> verified questions
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {/* Overall Syllabus Completion */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Syllabus Completion</span>
                <BookOpen className="w-4 h-4 text-blue-700 dark:text-blue-400" />
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <div className="text-2xl font-bold text-slate-900 dark:text-white">{kpis.syllabusCompletionPct || 0}%</div>
                <Link to="/syllabus" className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline">
                  Syllabus Tracker →
                </Link>
              </div>
              <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-700 dark:bg-blue-500 rounded-full transition-all"
                  style={{ width: `${Math.min(100, kpis.syllabusCompletionPct || 0)}%` }}
                />
              </div>
              <div className="text-xs text-slate-500 flex flex-wrap items-center justify-between gap-1">
                <span>
                  {kpis.completedSubtopics || 0} / {kpis.totalSubtopicsCount || 0} subtopics
                </span>
                {(kpis.revisionRequiredCount > 0 || kpis.learningCount > 0) && (
                  <span className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                    {kpis.learningCount || 0} learning · {kpis.revisionRequiredCount || 0} rev due
                  </span>
                )}
              </div>
            </div>

            {/* Preparation Readiness */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">GATE Readiness</span>
                <Compass className="w-4 h-4 text-emerald-600" />
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-white">
                {readiness.calibrated ? `~${readiness.projectedScore} / ${readiness.maxScore}` : "Insufficient Data"}
              </div>
              <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-full transition-all"
                  style={{ width: `${Math.min(100, readiness.calibrated ? readiness.projectedScore || 0 : 0)}%` }}
                />
              </div>
              <div className="text-xs text-slate-500">
                {readiness.calibrated
                  ? `${readiness.band} · ${readiness.confidence} confidence (${readiness.coveredSubjects}/${readiness.totalSubjects} subjects, ${readiness.fullMocksCompleted || 0} full mock${readiness.fullMocksCompleted === 1 ? "" : "s"}). Estimate only.`
                  : readiness.reason || `Attempt more tests to assess GATE ${stream} readiness`}
              </div>
            </div>

            {/* Tests & Questions */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Tests Completed</span>
                <ClipboardCheck className="w-4 h-4 text-indigo-600" />
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-white">{kpis.totalTests || 0}</div>
              <div className="text-xs text-slate-500">
                {kpis.totalQuestionsSolved || 0} attempted · Question coverage:{" "}
                <strong>{kpis.uniqueCoveragePct || 0}%</strong> ({kpis.uniqueQuestionsAttempted || 0}/{kpis.totalBankQuestions || 0})
              </div>
            </div>

            {/* Accuracy & Best Score */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Accuracy &amp; Peak</span>
                <Trophy className="w-4 h-4 text-amber-600" />
              </div>
              <div className="text-2xl font-bold text-slate-900 dark:text-white">{kpis.overallAccuracy || 0}%</div>
              <div className="text-xs text-slate-500">
                Avg: <strong>{kpis.averageScorePct ?? 0}%</strong> · Best: <strong>{kpis.bestScorePct ?? 0}%</strong>
              </div>
            </div>
          </div>

          {kpis.totalTests === 0 && (
            <div className="bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-bold text-blue-900 dark:text-blue-200">Welcome to GATEPrep! Your baseline is ready to calibrate.</div>
                <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                  All progress stats reflect real attempts only. Start your first 10-question diagnostic test to populate accuracy, readiness, and weak topics.
                </p>
              </div>
              <Link
                to="/practice"
                className="px-4 py-2 rounded-lg bg-blue-900 hover:bg-blue-800 text-white font-bold flex items-center gap-1.5 shrink-0"
              >
                <BookOpen className="w-3.5 h-3.5" /> Browse Topic Practice
              </Link>
            </div>
          )}
        </section>

        {/* ==================== 2. WHAT SHOULD I STUDY TODAY? ==================== */}
        <section aria-labelledby="dash-today-heading" className="space-y-3">
          <h2 id="dash-today-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            2. What Should I Study Today?
          </h2>

          {/* Today Summary Card: Due Mistake Revisions, One Weak Topic & 15-Question Drill */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-blue-700 dark:text-blue-400" /> Today
              </h3>
              <div className="flex flex-wrap items-center gap-2.5 text-[11px] font-semibold">
                <button
                  type="button"
                  disabled={startingKey === "daily_challenge"}
                  onClick={async () => {
                    setStartingKey("daily_challenge");
                    try {
                      const res = await apiRequest("/daily-challenge/start", { method: "POST", body: {} });
                      if (res?.attemptId) navigate(`/exam/${res.attemptId}`);
                    } catch (err) {
                      setError(err?.message || "Could not start today's challenge");
                    } finally {
                      setStartingKey("");
                    }
                  }}
                  className="px-2.5 py-1 rounded-md bg-blue-900 hover:bg-blue-800 text-white transition disabled:opacity-60"
                >
                  {startingKey === "daily_challenge" ? "Starting..." : "Daily 5-Q Challenge"}
                </button>
                <Link to="/formula-book" className="text-blue-700 dark:text-blue-400 hover:underline">
                  Formula Book
                </Link>
                <Link to="/study-planner" className="text-blue-700 dark:text-blue-400 hover:underline">
                  Study Planner →
                </Link>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              {/* 1. Due Mistake Revisions */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">Due Mistake Revisions</span>
                    <Link to="/mistakes" className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline">
                      Notebook
                    </Link>
                  </div>
                  {dueMistakeCount > 0 ? (
                    <>
                      <div className="text-lg font-bold text-amber-700 dark:text-amber-400">{dueMistakeCount} due</div>
                      <p className="text-[11px] text-slate-500 truncate">
                        {dueMistakeItems[0]?.label || "Scheduled for spaced revision today"}
                      </p>
                    </>
                  ) : unresolvedMistakeCount > 0 ? (
                    <>
                      <div className="text-lg font-bold text-slate-900 dark:text-white">0 due</div>
                      <p className="text-[11px] text-slate-500">
                        {unresolvedMistakeCount} unresolved mistake(s) tracked; none due today.
                      </p>
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-500 pt-1">
                      Not enough data yet — no mistake revisions logged.
                    </p>
                  )}
                </div>
              </div>

              {/* 2. One Weak Topic */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-2">
                <div className="space-y-1">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">Weak Topic Focus</span>
                  {primaryWeakTopic ? (
                    <>
                      <div className="font-bold text-slate-900 dark:text-white line-clamp-1">{primaryWeakTopic.topic}</div>
                      <p className="text-[11px] text-slate-500">
                        {primaryWeakTopic.subject} ·{" "}
                        <span className="font-semibold text-rose-600">{primaryWeakTopic.accuracy}% acc</span>{" "}
                        ({primaryWeakTopic.incorrect} incorrect)
                      </p>
                    </>
                  ) : primaryMistakeTopic ? (
                    <>
                      <div className="font-bold text-slate-900 dark:text-white line-clamp-1">{primaryMistakeTopic.topic}</div>
                      <p className="text-[11px] text-slate-500">
                        {primaryMistakeTopic.subject} · {primaryMistakeTopic.mistakeCount} mistake(s) logged
                      </p>
                    </>
                  ) : (
                    <p className="text-[11px] text-slate-500 pt-1">
                      Not enough data yet — complete a practice session or mock test to identify a weak topic.
                    </p>
                  )}
                </div>
              </div>

              {/* 3. 15-Question Drill */}
              <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex flex-col justify-between gap-2">
                <div className="space-y-1">
                  <span className="font-semibold text-slate-600 dark:text-slate-300">15-Question Drill</span>
                  <p className="text-[11px] text-slate-500">
                    {primaryWeakTopic
                      ? `Up to 15 practice Qs on ${primaryWeakTopic.topic} (instant answers).`
                      : primaryMistakeTopic
                      ? `Practice up to 15 Qs targeting ${primaryMistakeTopic.topic} (logged mistake).`
                      : dueMistakeCount > 0
                      ? "Practice up to 15 unresolved questions from your Mistake Notebook."
                      : "No weak topic yet — run a 15-Q baseline practice to calibrate."}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={startingKey === "today_15q_drill"}
                  onClick={() => {
                    if (primaryWeakTopic) {
                      launchDrill(
                        {
                          mode: "TOPIC",
                          subjects: [primaryWeakTopic.subject],
                          subtopics: [primaryWeakTopic.topic],
                          questionCount: 15,
                          durationMinutes: 30,
                          title: `Today's 15-Q Drill: ${primaryWeakTopic.topic}`,
                        },
                        "today_15q_drill"
                      );
                    } else if (dueMistakeCount > 0) {
                      launchMistakeDrill("today_15q_drill");
                    } else {
                      launchDrill(
                        {
                          mode: "CUSTOM",
                          stream,
                          questionCount: 15,
                          durationMinutes: 30,
                          title: "Today's 15-Q Baseline Practice",
                        },
                        "today_15q_drill"
                      );
                    }
                  }}
                  className="w-full py-2 px-3 rounded-lg bg-blue-900 hover:bg-blue-800 text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-60"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {startingKey === "today_15q_drill"
                    ? "Starting..."
                    : primaryWeakTopic
                    ? "Start Weak-Topic Drill"
                    : dueMistakeCount > 0
                    ? "Revise Due Mistakes"
                    : "Start 15-Q Baseline"}
                </button>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Today's Study Plan + Daily Goal Progress */}
            <div className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-bold text-slate-900 dark:text-white flex items-center gap-2 text-sm">
                    <CalendarCheck2 className="w-4 h-4 text-emerald-600" /> Today&apos;s Study Plan &amp; Daily Goal Progress
                  </h3>
                  <p className="text-xs text-slate-500">
                    {dailyGoal
                      ? `${po?.dailyGoalProgress?.completedMinutes ?? dailyGoal.completedMinutes}/${po?.dailyGoalProgress?.targetMinutes ?? dailyGoal.targetMinutes} mins completed (${po?.dailyGoalProgress?.completedTasks ?? dailyGoal.completedTasks}/${po?.dailyGoalProgress?.totalTasks ?? dailyGoal.totalTasks} tasks · ${dailyPct}%)`
                      : "Create a personalized study plan to schedule realistic daily goals & spaced revisions."}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  {po?.missedTasksCount > 0 && po?.planId && (
                    <button
                      type="button"
                      disabled={rescheduling}
                      onClick={() => handleRescheduleMissed(po.planId)}
                      className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold shrink-0"
                    >
                      {rescheduling ? "Moving..." : `Reschedule ${po.missedTasksCount} Missed`}
                    </button>
                  )}
                  <Link to="/study-planner" className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline flex items-center gap-1">
                    Open Study Planner <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              </div>

              {dailyGoal ? (
                <>
                  <div className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-600 rounded-full transition-all" style={{ width: `${dailyPct}%` }} />
                  </div>
                  <div className="space-y-2.5">
                    {(po?.todaysStudyPlan?.length ? po.todaysStudyPlan : revisionTasks.length ? revisionTasks : dailyGoal.tasks).slice(0, 4).map((t) => (
                      <div
                        key={t.taskId}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-800/40 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-start gap-2.5 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => toggleTodayTask(dailyGoal.planId, t.taskId, t.completed)}
                            aria-label={`Mark ${t.title} ${t.completed ? "incomplete" : "complete"}`}
                            className="mt-0.5 text-slate-400 hover:text-emerald-600 shrink-0"
                          >
                            {t.completed ? <CheckCircle2 className="w-4 h-4 text-emerald-600" /> : <Circle className="w-4 h-4" />}
                          </button>
                          <div className="min-w-0">
                            <div className={`font-semibold truncate ${t.completed ? "line-through text-slate-400" : "text-slate-800 dark:text-slate-200"}`}>
                              {t.title}
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {t.subject} · {t.estimatedMinutes} mins · {t.revisionStage ? `${t.revisionStage.replace("_", " ")} · ` : ""}{t.activityType?.replace(/_/g, " ")}
                            </div>
                            {t.reason && (
                              <div className="text-[10px] text-indigo-700 dark:text-indigo-400 mt-0.5 truncate">
                                Why: {t.reason}
                              </div>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={startingKey === t.taskId}
                          onClick={() =>
                            launchDrill(
                              t.activityType === "MOCK_CHECKPOINT"
                                ? { mode: "FULL_MOCK", title: t.title }
                                : { mode: "TOPIC", subjects: [t.subject], subtopics: [t.topic], questionCount: 10, durationMinutes: 20, title: `Goal Drill: ${t.topic}` },
                              t.taskId
                            )
                          }
                          className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-blue-800 hover:bg-blue-900 text-white font-semibold flex items-center gap-1 shrink-0"
                        >
                          <Play className="w-3 h-3" /> {startingKey === t.taskId ? "Starting..." : "Start"}
                        </button>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2.5">
                  <p className="text-xs text-slate-500">
                    No active daily plan yet. Set how many days are left for GATE {stream} and your daily study hours to get realistic spaced-repetition tasks.
                  </p>
                  <Link
                    to="/study-planner"
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold"
                  >
                    <CalendarCheck2 className="w-3.5 h-3.5" /> Build My Daily Plan
                  </Link>
                </div>
              )}

              {/* Revision Due Today + Pending PYQs Mini-Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-amber-500" /> Revision Due Today ({po?.revisionDueToday?.length || 0})
                    </span>
                    <Link to="/mistakes" className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline">
                      Mistakes →
                    </Link>
                  </div>
                  {po?.revisionDueToday?.length ? (
                    <div className="space-y-1.5 text-[11px]">
                      {po.revisionDueToday.slice(0, 3).map((r) => (
                        <div key={`${r.source}-${r.id}`} className="p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{r.label}</div>
                          <div className="text-[10px] text-slate-500">{r.subject} · {r.stage}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">All spaced revisions caught up for today.</p>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-blue-900 dark:text-blue-300 flex items-center gap-1.5">
                      <BookOpen className="w-3.5 h-3.5 text-blue-600" />{" "}
                      Pending PYQs ({(po?.pendingPyqs?.length || 0) > 3 ? `top 3 of ${po.pendingPyqs.length}` : po?.pendingPyqs?.length || 0})
                    </span>
                    <Link to="/pyqs" className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline">
                      All Papers →
                    </Link>
                  </div>
                  {po?.pendingPyqs?.length ? (
                    <div className="space-y-1.5 text-[11px]">
                      {po.pendingPyqs.slice(0, 3).map((p) => {
                        const pk = `pend_pyq_${p.key}`;
                        return (
                          <div key={p.key} className="p-2 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{p.subtopic}</div>
                              <div className="text-[10px] text-slate-500">{p.subject} · {p.availablePyqs} Qs pending</div>
                            </div>
                            <button
                              type="button"
                              disabled={startingKey === pk}
                              onClick={() =>
                                launchDrill(
                                  { mode: "TOPIC", subjects: [p.subject], subtopics: [p.subtopic], sourceTypes: ["PYQ"], questionCount: Math.min(10, Math.max(5, p.availablePyqs)), durationMinutes: 20, title: `Pending PYQs: ${p.subtopic}` },
                                  pk
                                )
                              }
                              className="px-2 py-1 rounded bg-blue-800 hover:bg-blue-700 text-white text-[10px] font-bold shrink-0"
                            >
                              {startingKey === pk ? "..." : "Drill"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">Open Syllabus Tracker to check off topic PYQs.</p>
                  )}
                </div>
              </div>
            </div>

            {/* Continue Learning + Upcoming Mock Tests */}
            <div className="space-y-4">
              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <Target className="w-4 h-4 text-blue-700" /> Continue Learning
                </h3>
                {continueLearning ? (
                  <div className="space-y-2.5 text-xs">
                    <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                      <div className="font-semibold text-slate-800 dark:text-slate-200 line-clamp-2">{continueLearning.title}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {continueLearning.kind === "plan_task"
                          ? `${continueLearning.subject} · ${continueLearning.topic}`
                          : `Last Score: ${continueLearning.scorePct}%`}
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <Link
                        to="/practice"
                        className="py-2 px-3 rounded-lg bg-blue-900 hover:bg-blue-800 text-white font-semibold flex items-center justify-center gap-1.5"
                      >
                        <BookOpen className="w-3.5 h-3.5" /> Practice
                      </Link>
                      <Link
                        to="/ai-tutor"
                        className="py-2 px-3 rounded-lg bg-indigo-700 hover:bg-indigo-600 text-white font-semibold flex items-center justify-center gap-1.5"
                      >
                        <Bot className="w-3.5 h-3.5" /> AI Tutor
                      </Link>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 space-y-2.5">
                    <p>Explore topic-wise PYQs or ask the Faculty AI Tutor about any concept.</p>
                    <div className="grid grid-cols-2 gap-2">
                      <Link to="/practice" className="py-2 px-3 rounded-lg bg-blue-900 text-white font-semibold text-center">
                        Topic Practice
                      </Link>
                      <Link to="/ai-tutor" className="py-2 px-3 rounded-lg bg-indigo-700 text-white font-semibold text-center">
                        AI Tutor
                      </Link>
                    </div>
                  </div>
                )}
              </div>

              <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
                <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <Play className="w-4 h-4 text-emerald-600" /> Upcoming Mock Test
                </h3>
                <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                  <div className="font-semibold text-slate-800 dark:text-slate-100">{upcomingMock?.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {upcomingMock?.fromPlan && upcomingMock?.scheduledDate
                      ? `Scheduled for ${upcomingMock.scheduledDate} (Day ${upcomingMock.day})`
                      : upcomingMock?.daysSinceLastMock != null
                      ? `Last mock taken ${upcomingMock.daysSinceLastMock} day(s) ago`
                      : "65 Qs · 100 Marks · 180 Mins IIT Pattern"}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={startingKey === "full_mock"}
                    onClick={() => launchDrill({ mode: "FULL_MOCK", title: `GATE ${stream} Full Mock Test` }, "full_mock")}
                    className="flex-1 py-2 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Play className="w-3.5 h-3.5" /> {startingKey === "full_mock" ? "Starting..." : "Start Full Mock"}
                  </button>
                  <Link
                    to="/mock-tests"
                    className="py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    Configure
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ==================== 3. WHAT SHOULD I IMPROVE? ==================== */}
        <section aria-labelledby="dash-improve-heading" className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 id="dash-improve-heading" className="text-sm font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              3. What Should I Improve?
            </h2>
            <Link to="/analytics" className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline flex items-center gap-1">
              Full Performance Analytics <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Weak Topics */}
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">Priority Weak Topics</h3>
              </div>
              {data?.weakTopics?.length ? (
                <div className="space-y-2.5">
                  {data.weakTopics.slice(0, 4).map((wt) => {
                    const k = `weak_${wt.subject}_${wt.topic}`;
                    return (
                      <div key={k} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 dark:text-slate-200 truncate">{wt.topic}</div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {wt.subject} · <span className="text-rose-600 font-bold">{wt.accuracy}% acc</span> ({wt.attempted} Qs)
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={startingKey === k}
                          onClick={() =>
                            launchDrill(
                              { mode: "TOPIC", subjects: [wt.subject], subtopics: [wt.topic], questionCount: 10, durationMinutes: 20, title: `Fix Weak Topic: ${wt.topic}` },
                              k
                            )
                          }
                          className="px-2.5 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold shrink-0"
                        >
                          {startingKey === k ? "..." : "Practice"}
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-xs text-slate-500">
                  Need more attempts per topic to statistically rank priority weak areas. Individual wrong answers still show under Today&apos;s Focus and Mistake Notebook.
                </p>
              )}
            </div>

            {/* Subject-Wise Performance (Single Focused Chart) */}
            <div className="lg:col-span-2 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h3 className="font-bold text-sm text-slate-900 dark:text-white">Subject-Wise Performance (%)</h3>
                  <p className="text-xs text-slate-500">Accuracy across subjects you have actually tested</p>
                </div>
                <Link to="/adaptive-test" className="text-xs font-semibold text-indigo-700 dark:text-indigo-400 hover:underline">
                  Adaptive ML Drill →
                </Link>
              </div>
              {data?.subjectPerformance?.length ? (
                <div className="h-60 min-w-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={data.subjectPerformance} margin={{ top: 5, right: 16, left: 0, bottom: 16 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                      <XAxis
                        dataKey="subject"
                        tick={{ fontSize: 11 }}
                        interval={0}
                        tickFormatter={(s) =>
                          ({
                            "General Aptitude": "GA",
                            "Engineering Mathematics": "EM",
                            "Digital Logic": "DL",
                            "Computer Organization and Architecture": "COA",
                            "Programming and Data Structures": "PDS",
                            Algorithms: "Algo",
                            "Theory of Computation": "TOC",
                            "Compiler Design": "CD",
                            "Operating System": "OS",
                            Databases: "DBMS",
                            "Computer Networks": "CN",
                          }[s] || (s.length > 8 ? `${s.slice(0, 7)}…` : s))
                        }
                      />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} tickFormatter={(v) => `${v}%`} />
                      <Tooltip formatter={(val) => [`${val}%`, "Accuracy"]} />
                      <Bar dataKey="accuracy" name="Accuracy %" fill="#1e3a8a" radius={[4, 4, 0, 0]} isAnimationActive={false} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-48 flex items-center justify-center text-xs text-slate-500 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                  Attempt at least one test to view your subject-wise performance chart.
                </div>
              )}
            </div>
          </div>

          {/* Semantic Concept Search */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-indigo-600" /> Smart Question Finder (Semantic Search)
                </h3>
                <p className="text-xs text-slate-500">
                  Find verified PYQs &amp; practice questions matching your weak areas or any GATE concept.
                </p>
              </div>
              <form onSubmit={handleSemanticSearch} className="flex items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    value={recQuery}
                    onChange={(e) => setRecQuery(e.target.value)}
                    aria-label="Search GATE concept"
                    placeholder="Search concept (e.g. BCNF, A*, deadlock)..."
                    className="pl-8 pr-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs w-56"
                  />
                </div>
                <button
                  type="submit"
                  disabled={recLoading}
                  className="px-3 py-1.5 rounded-lg bg-indigo-700 text-white text-xs font-semibold hover:bg-indigo-600"
                >
                  {recLoading ? "..." : "Find"}
                </button>
              </form>
            </div>

            {recLoading ? (
              <p className="text-xs text-slate-500">Loading recommendations...</p>
            ) : recs.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {recs.slice(0, 4).map((r) => (
                  <div key={r.uid} className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 text-xs space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-blue-700 dark:text-blue-400">{r.uid}</span>
                      <span className="px-2 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950 text-indigo-800 dark:text-indigo-300 text-[10px] font-bold">
                        {r.subject} · {r.topic}
                      </span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-200 line-clamp-2">{r.stem_text}</p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-500">Recommendations populate once you complete tests or search concepts.</p>
            )}
          </div>

          {/* Recent Test Results */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Recent Test Results</h3>
              <Link to="/history" className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline">
                View All History
              </Link>
            </div>
            {data?.recentTests?.length ? (
              <>
                <div className="space-y-3 md:hidden">
                  {data.recentTests.map((t) => (
                    <div key={t._id} className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">{t.title}</span>
                        <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[10px] font-semibold shrink-0">
                          {t.status}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-slate-600 dark:text-slate-300">
                        <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-medium">
                          {t.stream || "CS"} · {t.mode === "CUSTOM" ? "PRACTICE" : t.mode}
                        </span>
                        <span className="font-bold text-blue-900 dark:text-blue-300">
                          {t.summary?.marksObtained ?? 0} / {t.summary?.maxMarks ?? 0} ({t.summary?.accuracy ?? 0}%)
                        </span>
                        <Link to={`/result/${t._id}`} className="text-blue-700 dark:text-blue-400 font-semibold hover:underline">
                          Review →
                        </Link>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="py-2.5 pr-4">Test Name</th>
                        <th className="py-2.5 px-3">Stream / Mode</th>
                        <th className="py-2.5 px-3">Score</th>
                        <th className="py-2.5 px-3">Accuracy</th>
                        <th className="py-2.5 px-3">Status</th>
                        <th className="py-2.5 pl-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.recentTests.map((t) => (
                        <tr key={t._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3 pr-4 font-semibold text-slate-800 dark:text-slate-200">{t.title}</td>
                          <td className="py-3 px-3">
                            <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[11px] font-medium">
                              {t.stream || "CS"} · {t.mode === "CUSTOM" ? "PRACTICE" : t.mode}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-bold text-blue-900 dark:text-blue-300">
                            {t.summary?.marksObtained ?? 0} / {t.summary?.maxMarks ?? 0}
                          </td>
                          <td className="py-3 px-3">{t.summary?.accuracy ?? 0}%</td>
                          <td className="py-3 px-3">
                            <span className="px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 text-[11px] font-semibold">
                              {t.status}
                            </span>
                          </td>
                          <td className="py-3 pl-3 text-right">
                            <Link to={`/result/${t._id}`} className="text-blue-700 dark:text-blue-400 font-semibold hover:underline">
                              Review Solutions →
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500">No completed tests yet. Your recent test scores will appear here.</p>
            )}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
