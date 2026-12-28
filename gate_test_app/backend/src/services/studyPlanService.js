import { StudyPlan } from "../models/StudyPlan.js";
import { TestAttempt } from "../models/TestAttempt.js";
import { computeStudentSyllabusProgress } from "./syllabusProgressService.js";
import { getMistakeNotebookData } from "./mistakeService.js";

function toIsoDate(d = new Date()) {
  return new Date(d).toISOString().slice(0, 10);
}

function addDaysIso(baseIso, offsetDays) {
  const dt = new Date(`${baseIso}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + offsetDays);
  return dt.toISOString().slice(0, 10);
}

function diffDaysIso(fromIso, toIso) {
  const a = new Date(`${fromIso}T00:00:00.000Z`).getTime();
  const b = new Date(`${toIso}T00:00:00.000Z`).getTime();
  return Math.round((b - a) / 86400000);
}

/**
 * Intelligently reschedules incomplete tasks whose scheduledDate < todayIso
 * into upcoming capacity-checked days without overloading dailyMinutes or maxTasksPerDay.
 */
export async function rescheduleMissedTasks(plan, todayIso = toIsoDate()) {
  if (!plan || !Array.isArray(plan.tasks)) {
    return { plan, rescheduledCount: 0, movedTasks: [] };
  }

  const missed = plan.tasks.filter(
    (t) => !t.completed && t.scheduledDate && t.scheduledDate < todayIso
  );
  if (!missed.length) {
    return { plan, rescheduledCount: 0, movedTasks: [] };
  }

  const dailyBudget = Math.max(30, Number(plan.dailyMinutes) || 90);
  const maxPerDay = dailyBudget <= 120 ? 2 : dailyBudget < 240 ? 3 : 4;
  const studyDaysPerWeek = Math.min(7, Math.max(5, Number(plan.preferences?.studyDaysPerWeek) || 7));
  const planStartIso =
    plan.tasks.map((t) => t.scheduledDate).filter(Boolean).sort()[0] || todayIso;

  const dateMins = new Map();
  const dateCount = new Map();
  for (const t of plan.tasks) {
    if (!t.scheduledDate || t.scheduledDate < todayIso) continue;
    dateMins.set(t.scheduledDate, (dateMins.get(t.scheduledDate) || 0) + (t.estimatedMinutes || 0));
    dateCount.set(t.scheduledDate, (dateCount.get(t.scheduledDate) || 0) + 1);
  }

  const priorityRank = (t) => {
    if (t.activityType === "MOCK_CHECKPOINT") return 4;
    if (t.activityType === "SPACED_REVISION" || /^DAY_/.test(t.revisionStage || "")) return 3;
    if ((t.mistakeCount || 0) > 0) return 2;
    return 1;
  };
  missed.sort(
    (a, b) =>
      priorityRank(b) - priorityRank(a) ||
      (b.mistakeCount || 0) - (a.mistakeCount || 0) ||
      (b.potentialGain || 0) - (a.potentialGain || 0)
  );

  const movedTasks = [];
  const horizon = Math.max(plan.durationDays || 14, 14) + 30;
  let maxDaySeen = plan.durationDays || 14;

  for (const task of missed) {
    const dur = Math.min(dailyBudget, Math.max(15, Number(task.estimatedMinutes) || 40));
    let placedDate = null;

    for (let offset = 0; offset <= horizon; offset++) {
      const candIso = addDaysIso(todayIso, offset);
      const dayNum = Math.max(1, diffDaysIso(planStartIso, candIso) + 1);
      if (((dayNum - 1) % 7) >= studyDaysPerWeek) continue;

      const usedM = dateMins.get(candIso) || 0;
      const usedC = dateCount.get(candIso) || 0;
      if (usedC < maxPerDay && usedM + dur <= dailyBudget) {
        placedDate = candIso;
        dateMins.set(candIso, usedM + dur);
        dateCount.set(candIso, usedC + 1);
        task.rescheduledFromDate = task.rescheduledFromDate || task.scheduledDate;
        task.scheduledDate = candIso;
        task.day = dayNum;
        if (dayNum > maxDaySeen) maxDaySeen = dayNum;
        if (!String(task.reason || "").includes("Rescheduled")) {
          task.reason = task.reason
            ? `${task.reason} · Rescheduled from ${task.rescheduledFromDate}`
            : `Rescheduled from ${task.rescheduledFromDate}`;
        }
        movedTasks.push({
          taskId: task.taskId,
          title: task.title,
          from: task.rescheduledFromDate,
          to: candIso,
          day: dayNum,
        });
        break;
      }
    }
    if (!placedDate) {
      // Fallback: place cleanly at end + 1 day if horizon was tight
      const tailIso = addDaysIso(todayIso, 1);
      task.rescheduledFromDate = task.rescheduledFromDate || task.scheduledDate;
      task.scheduledDate = tailIso;
      task.day = Math.max(1, diffDaysIso(planStartIso, tailIso) + 1);
    }
  }

  plan.durationDays = Math.max(plan.durationDays || 14, maxDaySeen);
  plan.tasks.sort((a, b) => (a.day || 0) - (b.day || 0));
  await plan.save();

  return { plan, rescheduledCount: movedTasks.length, movedTasks };
}

/**
 * Builds the 6-section daily preparation overview uniting StudyPlan, SyllabusProgress,
 * MistakeNotebook, and TestAttempts for the Dashboard and Study Planner.
 */
export async function buildDailyStudyOverview(userId, _stream = "CS", todayIso = toIsoDate(), preloaded = {}) {
  const validStream = "CS";
  const [activePlan, syllabusData, mistakeData, activeAttempts, lastMock] = await Promise.all([
    preloaded.activePlan !== undefined
      ? Promise.resolve(preloaded.activePlan)
      : StudyPlan.findOne({ userId, stream: validStream, status: "ACTIVE" })
          .sort({ createdAt: -1 })
          .lean()
          .then(async (p) => p || StudyPlan.findOne({ userId, status: "ACTIVE" }).sort({ createdAt: -1 }).lean()),
    preloaded.syllabusData !== undefined
      ? Promise.resolve(preloaded.syllabusData)
      : computeStudentSyllabusProgress(userId, validStream),
    preloaded.mistakeData !== undefined
      ? Promise.resolve(preloaded.mistakeData)
      : getMistakeNotebookData(userId, { stream: validStream, status: "unresolved" }),
    TestAttempt.find({ userId, status: "IN_PROGRESS" }).select("title mode stream deadlineAt").lean(),
    TestAttempt.findOne({ userId, stream: validStream, mode: "FULL_MOCK", status: { $in: ["SUBMITTED", "AUTO_SUBMITTED"] } })
      .sort({ submittedAt: -1 })
      .select("submittedAt title")
      .lean(),
  ]);

  const tasks = activePlan?.tasks || [];
  const overdueTasks = tasks.filter((t) => !t.completed && t.scheduledDate && t.scheduledDate < todayIso);
  const exactTodayPending = tasks.filter((t) => !t.completed && t.scheduledDate === todayIso);
  const exactTodayAll = tasks.filter((t) => t.scheduledDate === todayIso);
  const upcomingTasks = tasks.filter((t) => !t.completed && t.scheduledDate && t.scheduledDate > todayIso);

  const firstPendingDay = tasks.find((t) => !t.completed && (!t.scheduledDate || t.scheduledDate >= todayIso))?.day;
  // Never surface completed historical tasks as new today tasks when falling back
  const todaysTasks =
    exactTodayAll.length > 0
      ? exactTodayAll
      : firstPendingDay !== undefined
      ? tasks.filter((t) => !t.completed && t.day === firstPendingDay)
      : [];

  const missedTasks = overdueTasks;
  const completedTodayMins = exactTodayAll.filter((t) => t.completed).reduce((a, b) => a + (b.estimatedMinutes || 0), 0);
  const scheduledTodayMins = todaysTasks.reduce((a, b) => a + (b.estimatedMinutes || 0), 0);
  const targetMinutes = activePlan?.dailyMinutes || scheduledTodayMins || 90;

  // Build completed syllabus topic set so plan/syllabus revision lists skip already-completed subtopics
  const completedSyllabusSet = new Set(
    (syllabusData?.views?.completed || []).map(
      (s) => `${String(s.subject || "").toLowerCase()}::${String(s.subtopic || "").toLowerCase()}`
    )
  );

  // Revision Due Today — deduplicated across sources by stable id & topic key
  const planRevToday = tasks
    .filter(
      (t) =>
        !t.completed &&
        (t.activityType === "SPACED_REVISION" || /^DAY_/.test(t.revisionStage || "")) &&
        (!t.scheduledDate || t.scheduledDate <= todayIso) &&
        !completedSyllabusSet.has(`${String(t.subject || "").toLowerCase()}::${String(t.topic || "").toLowerCase()}`)
    )
    .slice(0, 6)
    .map((t) => ({
      id: t.taskId,
      source: "STUDY_PLAN",
      subject: t.subject,
      topic: t.topic,
      label: t.title,
      stage: t.revisionStage || "SPACED_REVISION",
      dueDate: t.scheduledDate,
    }));

  const mistakeRevDueAll = mistakeData?.revisionSchedule?.due || [];
  const mistakeRevDue = mistakeRevDueAll.slice(0, 6).map((m) => ({
    id: m._id.toString(),
    source: "MISTAKE_NOTEBOOK",
    subject: m.subject,
    topic: m.subtopic || m.topic,
    label: `${m.uid}: ${m.errorCategory} (Missed ${m.wrongCount}×)`,
    stage: `Stage ${Number(m.revisionStage || 0) + 1}`,
    dueDate: m.nextRevisionAt ? toIsoDate(m.nextRevisionAt) : todayIso,
  }));

  const syllabusRevDue = (syllabusData?.views?.revisionDue || []).slice(0, 6).map((s) => ({
    id: s.key,
    source: "SYLLABUS_TRACKER",
    subject: s.subject,
    topic: s.subtopic,
    label: `${s.subtopic}: Marked Revision Required`,
    stage: "SYLLABUS_REV",
    dueDate: todayIso,
  }));

  const dedupedRevisions = [];
  const seenRevKeys = new Set();
  for (const r of [...planRevToday, ...mistakeRevDue, ...syllabusRevDue]) {
    const idKey = `${r.source}:${r.id}`;
    const topicKey = r.source === "MISTAKE_NOTEBOOK"
      ? idKey
      : `topic:${String(r.subject || "").toLowerCase()}::${String(r.topic || "").toLowerCase()}`;
    if (seenRevKeys.has(idKey) || seenRevKeys.has(topicKey)) continue;
    seenRevKeys.add(idKey);
    seenRevKeys.add(topicKey);
    dedupedRevisions.push(r);
  }
  const revisionDueToday = dedupedRevisions.slice(0, 8);

  // Pending PYQs (active subtopics not yet PYQ-practiced)
  const pendingPyqs = (syllabusData?.views?.pending || [])
    .filter((s) => !s.effectivePyq && s.questionCount > 0)
    .sort((a, b) => (b.questionCount || 0) - (a.questionCount || 0))
    .slice(0, 5)
    .map((s) => ({
      key: s.key,
      subject: s.subject,
      topic: s.topic,
      subtopic: s.subtopic,
      availablePyqs: s.questionCount,
      pyqsSolved: s.autoStats?.pyqsSolved || 0,
      status: s.status,
    }));

  // Upcoming Tests
  const plannedMocks = tasks
    .filter((t) => !t.completed && t.activityType === "MOCK_CHECKPOINT")
    .slice(0, 3)
    .map((t) => ({
      taskId: t.taskId,
      title: t.title,
      scheduledDate: t.scheduledDate,
      day: t.day,
      estimatedMinutes: t.estimatedMinutes,
      kind: "PLANNED_MOCK",
    }));

  const weakTopicsCombined = (mistakeData?.stats?.byTopic || []).slice(0, 5).map((t) => ({
    subject: t.subject,
    topic: t.topic,
    mistakeCount: t.count,
    unresolvedMistakes: t.unresolved,
    marksLost: t.marksLost,
  }));

  return {
    stream: validStream,
    planId: activePlan?._id || null,
    planTitle: activePlan?.title || null,
    todaysStudyPlan: todaysTasks,
    hasExactTodayTasks: exactTodayAll.length > 0,
    overdueTasks: overdueTasks.slice(0, 8),
    upcomingTasksCount: upcomingTasks.length,
    missedTasksCount: missedTasks.length,
    missedTasks: missedTasks.slice(0, 8),
    revisionDueToday,
    mistakeRevisionsDueCount: mistakeRevDueAll.length,
    mistakeRevisionsDue: mistakeRevDue.slice(0, 3),
    unresolvedMistakesCount: mistakeData?.stats?.unresolved ?? (mistakeData?.mistakes || []).length,
    weakTopicsFromMistakes: weakTopicsCombined,
    pendingPyqs,
    upcomingTests: {
      activeInProgress: activeAttempts,
      plannedMocks,
      daysSinceLastMock: lastMock?.submittedAt
        ? Math.max(0, Math.floor((Date.now() - new Date(lastMock.submittedAt).getTime()) / 86400000))
        : null,
    },
    dailyGoalProgress: {
      targetMinutes,
      scheduledMinutes: scheduledTodayMins,
      completedMinutes: completedTodayMins,
      pct: targetMinutes > 0 ? Math.min(100, Math.round((completedTodayMins / targetMinutes) * 100)) : 0,
      completedTasks: todaysTasks.filter((t) => t.completed).length,
      totalTasks: todaysTasks.length,
      pendingTasks: todaysTasks.filter((t) => !t.completed).length,
    },
  };
}
