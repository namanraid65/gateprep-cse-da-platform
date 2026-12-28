import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import {
  Bookmark,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Flag,
  Eraser,
  Save,
  Send,
  Sun,
  Moon,
  AlertCircle,
  Menu,
  X,
  ShieldAlert,
  ShieldCheck,
  Maximize2,
  FileText,
  Info,
  User,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { apiRequest, getStoredToken } from "../utils/api";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import RichContent, { resolveAssetUrl } from "../components/RichContent";
import ScientificCalculatorModal from "../components/ScientificCalculatorModal";
import ExamTimer from "../components/ExamTimer";

const STATUS_BADGE = {
  NOT_VISITED: "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700",
  NOT_ANSWERED: "bg-rose-500 text-white border-rose-600 rounded-b-xl",
  ANSWERED: "bg-emerald-600 text-white border-emerald-700 rounded-t-xl",
  MARKED_FOR_REVIEW: "bg-purple-600 text-white border-purple-700 rounded-full",
  ANSWERED_AND_MARKED: "bg-purple-600 text-white border-2 border-emerald-400 rounded-full ring-2 ring-emerald-400/70",
};

const STATUS_LABEL = {
  NOT_VISITED: "Not visited",
  NOT_ANSWERED: "Not answered",
  ANSWERED: "Answered",
  MARKED_FOR_REVIEW: "Marked for review",
  ANSWERED_AND_MARKED: "Answered and marked for review",
};

export default function ExamCbtPage() {
  const { attemptId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { dark, toggleTheme } = useTheme();

  const [attempt, setAttempt] = useState(null);
  const [items, setItems] = useState([]);
  const [idx, setIdx] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [submitModal, setSubmitModal] = useState(false);
  const [calcOpen, setCalcOpen] = useState(false);
  const [qpModalOpen, setQpModalOpen] = useState(false);
  const [instModalOpen, setInstModalOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [checking, setChecking] = useState(false);
  const [proctorCount, setProctorCount] = useState(0);
  const [maxStrikes, setMaxStrikes] = useState(3);
  const [proctorWarning, setProctorWarning] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(!!document.fullscreenElement);
  const [proctorGateAccepted, setProctorGateAccepted] = useState(false);
  const [syncState, setSyncState] = useState("synced"); // "synced" | "saving" | "offline"

  // Local editable response mirrors the currently active question
  const [selOpt, setSelOpt] = useState("");
  const [selOpts, setSelOpts] = useState([]);
  const [natVal, setNatVal] = useState("");

  const deadlineMsRef = useRef(0);
  const skewMsRef = useRef(0);
  const qStartTimeRef = useRef(Date.now());
  const autoSubmitTriggeredRef = useRef(false);
  const lastViolationAtRef = useRef(0);
  const wasFullscreenRef = useRef(!!document.fullscreenElement);
  const fsTransitionUntilRef = useRef(0);
  const draftHydratedRef = useRef(false);
  const clientSeqRef = useRef(1);
  const offlineQueueKey = `gateprep_exam_queue_${attemptId}`;

  const readOfflineQueue = useCallback(() => {
    try {
      const raw = localStorage.getItem(offlineQueueKey);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  }, [offlineQueueKey]);

  const writeOfflineQueue = useCallback(
    (qObj) => {
      try {
        if (!qObj || Object.keys(qObj).length === 0) {
          localStorage.removeItem(offlineQueueKey);
        } else {
          localStorage.setItem(offlineQueueKey, JSON.stringify(qObj));
        }
      } catch {
        // Ignore storage quota errors
      }
    },
    [offlineQueueKey]
  );

  const enqueueOfflineSave = useCallback(
    (payload) => {
      const cur = readOfflineQueue();
      const prev = cur[String(payload.order)];
      cur[String(payload.order)] = {
        ...payload,
        timeSpentDelta: Number(prev?.timeSpentDelta || 0) + Number(payload.timeSpentDelta || 0),
        queuedAt: Date.now(),
      };
      writeOfflineQueue(cur);
      setSyncState("offline");
    },
    [readOfflineQueue, writeOfflineQueue]
  );

  const flushOfflineQueue = useCallback(async () => {
    const queue = readOfflineQueue();
    const orders = Object.keys(queue);
    if (!orders.length) {
      setSyncState("synced");
      return true;
    }
    setSyncState("saving");
    let allOk = true;
    const remaining = { ...queue };
    for (const ordKey of orders) {
      try {
        const { queuedAt, ...payload } = queue[ordKey];
        const res = await apiRequest(`/tests/${attemptId}/response`, {
          method: "PUT",
          body: payload,
        });
        if (res.serverNow) {
          skewMsRef.current = new Date(res.serverNow).getTime() - Date.now();
        }
        delete remaining[ordKey];
      } catch (err) {
        if (err.status === 409 && err.data?.locked) {
          writeOfflineQueue({});
          navigate(`/result/${attemptId}`, { replace: true });
          return false;
        }
        allOk = false;
      }
    }
    writeOfflineQueue(remaining);
    setSyncState(allOk ? "synced" : "offline");
    return allOk;
  }, [attemptId, navigate, readOfflineQueue, writeOfflineQueue]);

  const syncLocalDraftFromItem = (item) => {
    if (!item) return;
    draftHydratedRef.current = false;
    setSelOpt(item.selectedOption || "");
    setSelOpts(Array.isArray(item.selectedOptions) ? item.selectedOptions : []);
    setNatVal(item.natAnswer || "");
    qStartTimeRef.current = Date.now();
    queueMicrotask(() => {
      draftHydratedRef.current = true;
    });
  };

  const fetchAttemptState = useCallback(async () => {
    try {
      const data = await apiRequest(`/tests/${attemptId}`);
      if (data.attempt.status !== "IN_PROGRESS") {
        writeOfflineQueue({});
        navigate(`/result/${attemptId}`, { replace: true });
        return;
      }
      // Merge any unsynced offline saves from browser interruption / network drop
      const pendingQueue = readOfflineQueue();
      const mergedItems = data.items.map((it) => {
        const qItem = pendingQueue[String(it.order)];
        if (!qItem) return it;
        return {
          ...it,
          status: qItem.status,
          selectedOption: qItem.selectedOption,
          selectedOptions: qItem.selectedOptions,
          natAnswer: qItem.natAnswer,
          timeSpentSeconds: (it.timeSpentSeconds || 0) + (qItem.timeSpentDelta || 0),
        };
      });

      setAttempt(data.attempt);
      setItems(mergedItems);
      const startIdx = Math.min(data.attempt.currentQuestionIndex || 0, Math.max(mergedItems.length - 1, 0));
      setIdx(startIdx);
      syncLocalDraftFromItem(mergedItems[startIdx]);

      const srvNow = new Date(data.attempt.serverNow).getTime();
      skewMsRef.current = srvNow - Date.now();
      deadlineMsRef.current = new Date(data.attempt.deadlineAt).getTime();
      setProctorCount(data.attempt.proctoring?.tabSwitchCount || 0);
      setMaxStrikes(data.attempt.proctoring?.maxTabSwitches || 3);

      if (Object.keys(pendingQueue).length > 0) {
        flushOfflineQueue();
      }
    } catch (err) {
      setNotice(err.message);
    } finally {
      setLoading(false);
    }
  }, [attemptId, flushOfflineQueue, navigate, readOfflineQueue, writeOfflineQueue]);

  useEffect(() => {
    fetchAttemptState();
  }, [fetchAttemptState]);

  const handleSubmitExam = useCallback(async () => {
    if (autoSubmitTriggeredRef.current) return;
    autoSubmitTriggeredRef.current = true;
    setSaving(true);
    try {
      await flushOfflineQueue();
      await apiRequest(`/tests/${attemptId}/submit`, { method: "POST" });
      writeOfflineQueue({});
      navigate(`/result/${attemptId}`, { replace: true });
    } catch (err) {
      autoSubmitTriggeredRef.current = false;
      setNotice(err.message);
      setSaving(false);
    }
  }, [attemptId, flushOfflineQueue, navigate, writeOfflineQueue]);

  // Periodic server clock sync & offline-queue flush (1s visual tick is isolated inside <ExamTimer />)
  useEffect(() => {
    if (!attempt || attempt.status !== "IN_PROGRESS") return;

    const serverSync = setInterval(async () => {
      try {
        await flushOfflineQueue();
        const res = await apiRequest(`/tests/${attemptId}/time`);
        if (res.status !== "IN_PROGRESS") {
          writeOfflineQueue({});
          navigate(`/result/${attemptId}`, { replace: true });
        } else {
          skewMsRef.current = new Date(res.serverNow).getTime() - Date.now();
          deadlineMsRef.current = new Date(res.deadlineAt).getTime();
        }
      } catch {
        setSyncState("offline");
      }
    }, 25000);

    const onOnline = () => {
      flushOfflineQueue();
    };
    window.addEventListener("online", onOnline);

    return () => {
      clearInterval(serverSync);
      window.removeEventListener("online", onOnline);
    };
  }, [attempt, attemptId, flushOfflineQueue, navigate, writeOfflineQueue]);

  // Enter native browser fullscreen safely without ever blocking exam controls if Fullscreen API is unavailable/declined
  const enterFullscreen = useCallback((skipFullscreenRequest = false) => {
    setProctorGateAccepted(true);
    if (skipFullscreenRequest) return;
    fsTransitionUntilRef.current = Date.now() + 1500;
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        Promise.resolve(document.documentElement.requestFullscreen())
          .then(() => {
            wasFullscreenRef.current = true;
            setIsFullscreen(true);
          })
          .catch(() => {
            setNotice("Fullscreen unavailable in this browser view — focus & activity monitoring remains active.");
          });
      }
    } catch {
      setNotice("Fullscreen unavailable in this browser view — focus & activity monitoring remains active.");
    }
  }, []);

  // Anti-cheat proctoring: detect tab switches, window focus loss, fullscreen exits, and copy shortcuts
  const reportViolation = useCallback(
    async (type, detail) => {
      if (!attempt || attempt.status !== "IN_PROGRESS" || autoSubmitTriggeredRef.current) return;
      const nowMs = Date.now();
      if (nowMs - lastViolationAtRef.current < 900) return; // debounce paired blur + visibilitychange
      lastViolationAtRef.current = nowMs;

      try {
        const res = await apiRequest(`/tests/${attemptId}/violation`, {
          method: "POST",
          body: { type, detail },
        });
        setProctorCount(res.tabSwitchCount ?? 0);
        setMaxStrikes(res.maxTabSwitches ?? 3);

        if (res.autoSubmitted || res.locked) {
          autoSubmitTriggeredRef.current = true;
          if (document.fullscreenElement && document.exitFullscreen) {
            document.exitFullscreen().catch(() => {});
          }
          navigate(`/result/${attemptId}`, { replace: true });
          return;
        }

        if (type !== "COPY_ATTEMPT") {
          setProctorWarning({
            type,
            detail,
            count: res.tabSwitchCount,
            max: res.maxTabSwitches,
            remainingWarnings: res.remainingWarnings,
          });
        } else {
          setNotice("Copying or developer tools are disabled during a monitored full-length exam.");
        }
      } catch {
        // Ignore transient network failures
      }
    },
    [attempt, attemptId, navigate]
  );

  useEffect(() => {
    const isPractice = Boolean(attempt?.isPracticeMode) || (attempt?.mode && attempt.mode !== "FULL_MOCK" && attempt.mode !== "PYQ_PAPER");
    if (!attempt || attempt.status !== "IN_PROGRESS" || isPractice) return;

    const onVisibilityChange = () => {
      if (document.hidden) {
        reportViolation("TAB_SWITCH", "Switched browser tab or minimized window");
      }
    };

    let blurTimer = null;
    const onWindowBlur = () => {
      if (blurTimer) clearTimeout(blurTimer);
      blurTimer = setTimeout(() => {
        if (Date.now() < fsTransitionUntilRef.current) return;
        if (!autoSubmitTriggeredRef.current && (document.hidden || !document.hasFocus())) {
          reportViolation("WINDOW_BLUR", "Moved focus to another window or application");
        }
      }, 150);
    };

    const onFullscreenChange = () => {
      const active = !!document.fullscreenElement;
      setIsFullscreen(active);
      if (wasFullscreenRef.current && !active && !autoSubmitTriggeredRef.current) {
        reportViolation("FULLSCREEN_EXIT", "Exited fullscreen examination mode");
      }
      wasFullscreenRef.current = active;
    };

    const onContextMenu = (e) => {
      e.preventDefault();
    };

    const onCopyCut = (e) => {
      e.preventDefault();
      reportViolation("COPY_ATTEMPT", "Attempted to copy/cut exam content");
    };

    const onKeyDown = (e) => {
      const k = e.key?.toLowerCase();
      if (
        e.key === "F12" ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c"].includes(k)) ||
        ((e.ctrlKey || e.metaKey) && ["u", "c", "x"].includes(k))
      ) {
        e.preventDefault();
        reportViolation("COPY_ATTEMPT", `Blocked shortcut key (${e.key})`);
      }
    };

    const onBeforeUnload = (e) => {
      if (!autoSubmitTriggeredRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("contextmenu", onContextMenu);
    document.addEventListener("copy", onCopyCut);
    document.addEventListener("cut", onCopyCut);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("beforeunload", onBeforeUnload);

    return () => {
      if (blurTimer) clearTimeout(blurTimer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      document.removeEventListener("contextmenu", onContextMenu);
      document.removeEventListener("copy", onCopyCut);
      document.removeEventListener("cut", onCopyCut);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [attempt, reportViolation]);

  const currentItem = items[idx];

  const hasDraftAnswer = (item, opt, optsArr, nat) => {
    if (!item) return false;
    if (item.question?.qtype === "MCQ") return /^[A-D]$/.test(opt);
    if (item.question?.qtype === "MSQ") return Array.isArray(optsArr) && optsArr.length > 0;
    if (item.question?.qtype === "NAT") return String(nat).trim() !== "";
    return false;
  };

  // Debounced background autosave whenever user edits an option or NAT answer (survives refresh / crash)
  useEffect(() => {
    if (!attempt || attempt.status !== "IN_PROGRESS" || !currentItem || !draftHydratedRef.current || currentItem.checked) return;
    const sameOpt = selOpt === (currentItem.selectedOption || "");
    const sameOpts =
      JSON.stringify([...selOpts].sort()) === JSON.stringify([...(currentItem.selectedOptions || [])].sort());
    const sameNat = natVal === (currentItem.natAnswer || "");
    if (sameOpt && sameOpts && sameNat) return;

    const timer = setTimeout(() => {
      const keepMarked =
        currentItem.status === "MARKED_FOR_REVIEW" || currentItem.status === "ANSWERED_AND_MARKED";
      const answered = hasDraftAnswer(currentItem, selOpt, selOpts, natVal);
      const nextStatus = keepMarked
        ? answered
          ? "ANSWERED_AND_MARKED"
          : "MARKED_FOR_REVIEW"
        : answered
        ? "ANSWERED"
        : "NOT_ANSWERED";

      const deltaSec = Math.max(0, Math.round((Date.now() - qStartTimeRef.current) / 1000));
      qStartTimeRef.current = Date.now();
      const payload = {
        order: currentItem.order,
        status: nextStatus,
        selectedOption: currentItem.question?.qtype === "MCQ" ? selOpt : "",
        selectedOptions: currentItem.question?.qtype === "MSQ" ? selOpts : [],
        natAnswer: currentItem.question?.qtype === "NAT" ? natVal : "",
        timeSpentDelta: deltaSec,
        currentQuestionIndex: idx,
        clientSeq: ++clientSeqRef.current,
      };
      setItems((prev) =>
        prev.map((it, i) =>
          i === idx
            ? {
                ...it,
                status: nextStatus,
                selectedOption: selOpt,
                selectedOptions: selOpts,
                natAnswer: natVal,
                timeSpentSeconds: (it.timeSpentSeconds || 0) + deltaSec,
              }
            : it
        )
      );
      setSyncState("saving");
      apiRequest(`/tests/${attemptId}/response`, { method: "PUT", body: payload })
        .then((res) => {
          if (res.serverNow) skewMsRef.current = new Date(res.serverNow).getTime() - Date.now();
          setSyncState("synced");
        })
        .catch((err) => {
          if (err.status === 409 && err.data?.locked) {
            navigate(`/result/${attemptId}`, { replace: true });
          } else if (err.status >= 400 && err.status < 500) {
            setSyncState("error");
            setNotice(err.message || "Could not save response — please check your answer format.");
          } else {
            enqueueOfflineSave(payload);
          }
        });
    }, 650);
    return () => clearTimeout(timer);
  }, [attempt, attemptId, currentItem, enqueueOfflineSave, idx, natVal, navigate, selOpt, selOpts]);

  // Flush unsaved draft via keepalive fetch if browser tab is closed or refreshed mid-question
  useEffect(() => {
    if (!attempt || attempt.status !== "IN_PROGRESS" || !currentItem || currentItem.checked) return;
    const onPageExit = () => {
      if (autoSubmitTriggeredRef.current) return;
      const keepMarked =
        currentItem.status === "MARKED_FOR_REVIEW" || currentItem.status === "ANSWERED_AND_MARKED";
      const answered = hasDraftAnswer(currentItem, selOpt, selOpts, natVal);
      const nextStatus = keepMarked
        ? answered
          ? "ANSWERED_AND_MARKED"
          : "MARKED_FOR_REVIEW"
        : answered
        ? "ANSWERED"
        : "NOT_ANSWERED";
      const deltaSec = Math.max(0, Math.round((Date.now() - qStartTimeRef.current) / 1000));
      const payload = {
        order: currentItem.order,
        status: nextStatus,
        selectedOption: currentItem.question?.qtype === "MCQ" ? selOpt : "",
        selectedOptions: currentItem.question?.qtype === "MSQ" ? selOpts : [],
        natAnswer: currentItem.question?.qtype === "NAT" ? natVal : "",
        timeSpentDelta: deltaSec,
        currentQuestionIndex: idx,
        clientSeq: ++clientSeqRef.current,
      };
      enqueueOfflineSave(payload);
      const token = getStoredToken();
      const base = (import.meta.env.VITE_API_URL || "").replace(/\/+$/, "");
      try {
        fetch(`${base}/api/tests/${attemptId}/response`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify(payload),
          keepalive: true,
        }).catch(() => {});
      } catch {
        // Offline queue already persisted in localStorage
      }
    };
    window.addEventListener("pagehide", onPageExit);
    return () => window.removeEventListener("pagehide", onPageExit);
  }, [attempt, attemptId, currentItem, enqueueOfflineSave, idx, natVal, selOpt, selOpts]);

  const persistCurrentAndMove = async ({ nextIndex = idx, forceStatus = null, overrideDraft = null }) => {
    if (!currentItem || saving) return;
    if (currentItem.checked) {
      const updatedItems = items.map((it, i) =>
        i === nextIndex && it.status === "NOT_VISITED" ? { ...it, status: "NOT_ANSWERED" } : it
      );
      setItems(updatedItems);
      if (nextIndex !== idx) {
        setIdx(nextIndex);
        syncLocalDraftFromItem(updatedItems[nextIndex]);
      }
      return;
    }
    const opt = overrideDraft ? overrideDraft.selectedOption : selOpt;
    const optsArr = overrideDraft ? overrideDraft.selectedOptions : selOpts;
    const nat = overrideDraft ? overrideDraft.natAnswer : natVal;

    const answered = hasDraftAnswer(currentItem, opt, optsArr, nat);
    const computedStatus =
      forceStatus || (answered ? "ANSWERED" : "NOT_ANSWERED");

    const deltaSec = Math.max(0, Math.round((Date.now() - qStartTimeRef.current) / 1000));
    qStartTimeRef.current = Date.now();

    // Optimistic UI update
    const updatedItems = items.map((it, i) => {
      if (i === idx) {
        return {
          ...it,
          status: computedStatus,
          selectedOption: opt,
          selectedOptions: optsArr,
          natAnswer: nat,
          timeSpentSeconds: (it.timeSpentSeconds || 0) + deltaSec,
        };
      }
      if (i === nextIndex && it.status === "NOT_VISITED") {
        return { ...it, status: "NOT_ANSWERED" };
      }
      return it;
    });
    setItems(updatedItems);
    if (nextIndex !== idx) {
      setIdx(nextIndex);
      syncLocalDraftFromItem(updatedItems[nextIndex]);
    }

    const payload = {
      order: currentItem.order,
      status: computedStatus,
      selectedOption: currentItem.question?.qtype === "MCQ" ? opt : "",
      selectedOptions: currentItem.question?.qtype === "MSQ" ? optsArr : [],
      natAnswer: currentItem.question?.qtype === "NAT" ? nat : "",
      timeSpentDelta: deltaSec,
      currentQuestionIndex: nextIndex,
      clientSeq: ++clientSeqRef.current,
    };

    try {
      setSyncState("saving");
      const res = await apiRequest(`/tests/${attemptId}/response`, {
        method: "PUT",
        body: payload,
      });
      if (res.serverNow) {
        skewMsRef.current = new Date(res.serverNow).getTime() - Date.now();
      }
      setSyncState("synced");
    } catch (err) {
      if (err.status === 409 && err.data?.locked) {
        writeOfflineQueue({});
        navigate(`/result/${attemptId}`, { replace: true });
      } else {
        enqueueOfflineSave(payload);
        setNotice("Network hiccup — response saved locally and will auto-sync.");
      }
    }
  };

  const handleSaveAndNext = () => {
    const nextIdx = idx + 1 < items.length ? idx + 1 : 0;
    persistCurrentAndMove({ nextIndex: nextIdx });
  };

  const handleMarkAndNext = () => {
    const answered = hasDraftAnswer(currentItem, selOpt, selOpts, natVal);
    const nextStatus = answered ? "ANSWERED_AND_MARKED" : "MARKED_FOR_REVIEW";
    const nextIdx = idx + 1 < items.length ? idx + 1 : 0;
    persistCurrentAndMove({ nextIndex: nextIdx, forceStatus: nextStatus });
  };

  const handleClear = () => {
    if (currentItem?.checked) return;
    setSelOpt("");
    setSelOpts([]);
    setNatVal("");
    persistCurrentAndMove({
      nextIndex: idx,
      forceStatus: "NOT_ANSWERED",
      overrideDraft: { selectedOption: "", selectedOptions: [], natAnswer: "" },
    });
  };

  const handleCheckQuestion = async () => {
    if (!currentItem || checking || saving || currentItem.checked) return;
    if (!hasDraftAnswer(currentItem, selOpt, selOpts, natVal)) {
      setNotice("Please select or enter an answer before checking.");
      return;
    }
    setNotice("");
    setChecking(true);
    const deltaSec = Math.max(0, Math.round((Date.now() - qStartTimeRef.current) / 1000));
    qStartTimeRef.current = Date.now();
    try {
      const res = await apiRequest(`/tests/${attemptId}/check`, {
        method: "POST",
        body: {
          order: currentItem.order,
          status: "ANSWERED",
          selectedOption: selOpt,
          selectedOptions: selOpts,
          natAnswer: natVal,
          timeSpentDelta: deltaSec,
          currentQuestionIndex: idx,
        },
      });
      setItems((prev) =>
        prev.map((it, i) =>
          i === idx
            ? {
                ...it,
                status: "ANSWERED",
                selectedOption: res.selectedOption ?? selOpt,
                selectedOptions: res.selectedOptions ?? selOpts,
                natAnswer: res.natAnswer ?? natVal,
                timeSpentSeconds: (it.timeSpentSeconds || 0) + deltaSec,
                checked: true,
                review: res.result,
                question: it.question
                  ? {
                      ...it.question,
                      answerKey: res.result?.answerKey,
                      explanationHtml: res.result?.explanationHtml,
                    }
                  : it.question,
              }
            : it
        )
      );
      setSyncState("synced");
    } catch (err) {
      setNotice(err.message || "Could not verify answer");
    } finally {
      setChecking(false);
    }
  };

  const handleJump = (targetIdx) => {
    if (targetIdx === idx) return;
    // Preserve marked status if previously marked and nothing cleared, otherwise compute
    const keepMarked =
      currentItem?.status === "MARKED_FOR_REVIEW" || currentItem?.status === "ANSWERED_AND_MARKED";
    const answered = hasDraftAnswer(currentItem, selOpt, selOpts, natVal);
    const statusToSave = keepMarked
      ? answered
        ? "ANSWERED_AND_MARKED"
        : "MARKED_FOR_REVIEW"
      : answered
      ? "ANSWERED"
      : "NOT_ANSWERED";
    persistCurrentAndMove({ nextIndex: targetIdx, forceStatus: statusToSave });
    setPaletteOpen(false);
  };

  const handleBookmark = async () => {
    if (!currentItem?.question?._id) return;
    try {
      const res = await apiRequest(`/questions/${currentItem.question._id}/bookmark`, { method: "POST" });
      setItems((prev) =>
        prev.map((it, i) => (i === idx ? { ...it, bookmarked: res.bookmarked } : it))
      );
    } catch (err) {
      setNotice(err.message);
    }
  };

  const sections = useMemo(() => {
    const map = new Map();
    items.forEach((it, i) => {
      if (!map.has(it.sectionName)) map.set(it.sectionName, i);
    });
    return [...map.entries()];
  }, [items]);

  const counts = useMemo(() => {
    const c = { NOT_VISITED: 0, NOT_ANSWERED: 0, ANSWERED: 0, MARKED_FOR_REVIEW: 0, ANSWERED_AND_MARKED: 0 };
    items.forEach((it) => {
      c[it.status] = (c[it.status] || 0) + 1;
    });
    return c;
  }, [items]);

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center text-sm font-semibold">Initializing GATE CBT Session...</div>;
  }

  if (!currentItem) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-red-600">{notice || "Exam not found"}</div>;
  }

  const q = currentItem.question;
  const isPractice = Boolean(attempt?.isPracticeMode) || (attempt?.mode !== "FULL_MOCK" && attempt?.mode !== "PYQ_PAPER");
  const isLockedChecked = isPractice && Boolean(currentItem.checked);
  const checkReview = currentItem.review;
  const correctKeyTokens = String(q?.answerKey || "")
    .split(/[;,]+|\s+OR\s+/i)
    .map((x) => x.trim().toUpperCase())
    .filter(Boolean);
  const startedAtMs = attempt?.startedAt ? new Date(attempt.startedAt).getTime() : Date.now();

  return (
    <div className={`h-screen flex flex-col bg-slate-100 dark:bg-slate-950 ${isPractice ? "select-text" : "select-none"}`}>
      {/* Top GATE Header */}
      <header className="bg-blue-950 text-white px-2.5 sm:px-4 py-2 sm:py-2.5 flex items-center justify-between gap-1.5 sm:gap-4 border-b border-blue-900 shrink-0 relative z-50">
        <div className="min-w-0 flex-1">
          <div className="hidden sm:block text-xs font-semibold text-blue-300 uppercase tracking-wider">
            {isPractice ? `GATEPrep ${attempt?.stream || "CS"} Practice · Instant Check` : `GATEPrep ${attempt?.stream || "CS"} CBT · IIT Pattern`}
          </div>
          <div className="font-bold text-xs sm:text-base truncate">{attempt?.title}</div>
        </div>

        <div className="flex items-center gap-1 sm:gap-2.5 shrink-0">
          <div
            role="status"
            aria-live="polite"
            className={`hidden xl:flex items-center gap-1 px-2 py-1 rounded text-[10px] font-bold border ${
              syncState === "error"
                ? "bg-rose-900/70 border-rose-500 text-rose-200"
                : syncState === "offline"
                ? "bg-amber-900/70 border-amber-500 text-amber-200"
                : syncState === "saving"
                ? "bg-blue-900/70 border-blue-500 text-blue-200"
                : "bg-slate-900 border-slate-700 text-emerald-300"
            }`}
            title="Autosave & network sync status"
          >
            {syncState === "error"
              ? "Save Error"
              : syncState === "offline"
              ? "Offline Queued"
              : syncState === "saving"
              ? "Saving..."
              : "Autosaved"}
          </div>
          {!isPractice && (
            <div
              className={`hidden md:flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-bold border ${
                proctorCount > 0
                  ? "bg-amber-900/60 border-amber-500 text-amber-200"
                  : "bg-emerald-950/70 border-emerald-700 text-emerald-300"
              }`}
              title="Tab-switch & focus proctoring active"
            >
              {proctorCount > 0 ? <ShieldAlert className="w-3.5 h-3.5 text-amber-400" /> : <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />}
              <span>Focus Monitor · {proctorCount}/{maxStrikes}</span>
            </div>
          )}

          {!isPractice && !isFullscreen && (
            <button
              type="button"
              onClick={enterFullscreen}
              className="hidden sm:flex items-center gap-1 px-2.5 py-1.5 rounded bg-blue-800 hover:bg-blue-700 text-xs font-semibold transition"
              title="Lock to Fullscreen Mode"
            >
              <Maximize2 className="w-3.5 h-3.5" /> Fullscreen
            </button>
          )}

          <button
            type="button"
            onClick={() => setQpModalOpen(true)}
            className="flex items-center gap-1 px-1.5 md:px-2.5 py-1.5 rounded bg-blue-900 hover:bg-blue-800 text-xs font-semibold transition"
            title="View Entire Question Paper"
            aria-label="Question Paper"
          >
            <FileText className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Question Paper</span>
          </button>

          <button
            type="button"
            onClick={() => setInstModalOpen(true)}
            className="flex items-center gap-1 px-1.5 md:px-2.5 py-1.5 rounded bg-blue-900 hover:bg-blue-800 text-xs font-semibold transition"
            title="View Examination Instructions"
            aria-label="Instructions"
          >
            <Info className="w-3.5 h-3.5" />
            <span className="hidden md:inline">Instructions</span>
          </button>

          <button
            type="button"
            onClick={() => setCalcOpen((v) => !v)}
            className="flex items-center gap-1.5 px-1.5 sm:px-2.5 py-1.5 rounded bg-blue-900 hover:bg-blue-800 text-xs font-semibold transition"
            title="Open Scientific Calculator"
            aria-label="Calculator"
          >
            <Calculator className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Calculator</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (
                isPractice ||
                window.confirm("Return to Dashboard without submitting? Your server exam timer will KEEP RUNNING until you resume or time expires.")
              ) {
                navigate("/dashboard");
              }
            }}
            className="flex items-center gap-1 px-2 sm:px-2.5 py-1.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] sm:text-xs font-semibold shrink-0"
            title={isPractice ? "Back to Dashboard (progress saved)" : "Leave Exam (server timer keeps running)"}
          >
            {isPractice ? "Exit" : "Leave"}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            className="hidden sm:inline-flex p-1.5 rounded bg-blue-900 hover:bg-blue-800"
            title="Toggle theme"
            aria-label={dark ? "Switch to light mode" : "Switch to dark mode"}
          >
            {dark ? <Sun className="w-4 h-4 text-amber-300" aria-hidden="true" /> : <Moon className="w-4 h-4" aria-hidden="true" />}
          </button>

          <ExamTimer
            isPractice={isPractice}
            startedAtMs={startedAtMs}
            deadlineMsRef={deadlineMsRef}
            skewMsRef={skewMsRef}
            onExpire={handleSubmitExam}
            active={attempt?.status === "IN_PROGRESS"}
          />

          <button
            type="button"
            onClick={() => setSubmitModal(true)}
            className="px-2.5 sm:px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold flex items-center gap-1 transition"
          >
            <Send className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isPractice ? "Finish Practice" : "Submit Test"}</span>
            <span className="sm:hidden">{isPractice ? "Finish" : "Submit"}</span>
          </button>

          <button
            type="button"
            onClick={() => setPaletteOpen((o) => !o)}
            className="lg:hidden p-1.5 rounded bg-blue-900"
            aria-label="Toggle Question Palette"
          >
            {paletteOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Section Tabs Bar */}
      <div className="bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 py-1.5 flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-2 overflow-x-auto">
          {sections.map(([secName, firstIdx]) => (
            <button
              key={secName}
              type="button"
              onClick={() => handleJump(firstIdx)}
              className={`px-3 py-1 rounded text-xs font-bold transition ${
                currentItem.sectionName === secName
                  ? "bg-blue-900 text-white"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200"
              }`}
            >
              {secName}
            </button>
          ))}
        </div>
        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate max-w-[55%]">
          {q?.subject}
          {q?.topic && q.topic !== q.subject ? ` · ${q.topic}` : ""}
          {q?.subtopic ? ` · ${q.subtopic}` : ""}
        </div>
      </div>

      {notice && (
        <div
          role="status"
          aria-live="polite"
          className="bg-amber-50 dark:bg-amber-950/60 border-b border-amber-200 px-4 py-1.5 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2"
        >
          <span className="flex items-center gap-1.5"><AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" /> {notice}</span>
          <button type="button" onClick={() => setNotice("")} className="font-bold shrink-0">Dismiss</button>
        </div>
      )}

      {/* Main Split Workspace */}
      <div className="flex-1 flex min-h-0 relative">
        {/* Question Area */}
        <section className="flex-1 flex flex-col min-w-0 bg-white dark:bg-slate-900">
          {/* Question Sub-header */}
          <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-slate-900">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="font-bold text-sm sm:text-base text-slate-900 dark:text-white">
                Question No. {currentItem.order} of {items.length}
              </span>
              <span className="px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-300 text-xs font-bold">
                {q?.qtype}
              </span>
              {q?.sourceType === "PYQ" && q?.year ? (
                <span className="px-2 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold">
                  GATE {q.year} PYQ
                </span>
              ) : (
                <span className="px-2 py-0.5 rounded bg-teal-100 dark:bg-teal-950 text-teal-800 dark:text-teal-300 text-xs font-semibold">
                  {q?.sourceType === "AI_GENERATED" ? "AI-Validated Practice" : "Verified Practice"}
                </span>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="text-xs font-semibold">
                <span className="text-emerald-700 dark:text-emerald-400">+{currentItem.marks} Mark{currentItem.marks > 1 ? "s" : ""}</span>
                <span className="mx-1.5 text-slate-300">|</span>
                <span className="text-rose-600 dark:text-rose-400">
                  {currentItem.negativeMarks > 0 ? `-${currentItem.negativeMarks.toFixed(2)} Negative` : "No Negative"}
                </span>
              </div>
              <button
                type="button"
                onClick={handleBookmark}
                aria-label={currentItem.bookmarked ? "Remove bookmark" : "Bookmark question for later review"}
                aria-pressed={Boolean(currentItem.bookmarked)}
                className={`p-1.5 rounded border text-xs flex items-center gap-1 transition ${
                  currentItem.bookmarked
                    ? "bg-amber-50 dark:bg-amber-950 border-amber-300 text-amber-700 dark:text-amber-300"
                    : "border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-800"
                }`}
                title="Bookmark question for later review"
              >
                <Bookmark className={`w-4 h-4 ${currentItem.bookmarked ? "fill-current" : ""}`} aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Scrollable Question Statement + Inputs */}
          <div className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-5 select-text">
            <RichContent html={q?.stemHtml} className="text-[15px] text-slate-900 dark:text-slate-100" />
            {q?.codeHtml && <RichContent html={q.codeHtml} isCode />}
            {q?.tablesHtml?.map((tb, ti) => (
              <RichContent key={ti} html={tb} className="overflow-x-auto" />
            ))}
            {q?.stemImg && (
              <div className="my-3 p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white inline-block max-w-full">
                <img
                  src={resolveAssetUrl(q.stemImg)}
                  alt={`Diagram for Question ${currentItem.order}`}
                  decoding="async"
                  className="max-w-full max-h-80 object-contain"
                />
              </div>
            )}

            {/* Answer Interface */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800">
              {q?.qtype === "MCQ" && (
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-500 uppercase">Select One Correct Option:</div>
                  {["A", "B", "C", "D"].map((k) => {
                    const opt = q.options?.[k];
                    const active = selOpt === k;
                    const isRightOpt = isLockedChecked && correctKeyTokens.includes(k);
                    const isWrongPicked = isLockedChecked && active && !isRightOpt;
                    return (
                      <label
                        key={`${currentItem.order}_mcq_${k}`}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border transition ${
                          isLockedChecked ? "cursor-default" : "cursor-pointer"
                        } ${
                          isRightOpt
                            ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 ring-1 ring-emerald-500"
                            : isWrongPicked
                            ? "border-rose-500 bg-rose-50 dark:bg-rose-950/50 ring-1 ring-rose-500"
                            : active
                            ? "border-blue-700 bg-blue-50/70 dark:bg-blue-950/50 ring-1 ring-blue-700"
                            : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q_${currentItem.order}`}
                          checked={active}
                          disabled={isLockedChecked}
                          onChange={() => !isLockedChecked && setSelOpt(k)}
                          className="mt-1 accent-blue-800"
                        />
                        <span className="font-bold text-sm text-slate-700 dark:text-slate-300 mr-1">({k})</span>
                        <div className="flex-1 text-sm">
                          {opt?.html && <RichContent html={opt.html} />}
                          {opt?.img && (
                            <img src={resolveAssetUrl(opt.img)} alt={`Option ${k}`} className="mt-2 max-h-36 bg-white p-1 rounded" />
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {q?.qtype === "MSQ" && (
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-purple-700 dark:text-purple-400 uppercase">
                    Multiple Select Question (MSQ) — Exact set match required (No partial credit):
                  </div>
                  {["A", "B", "C", "D"].map((k) => {
                    const opt = q.options?.[k];
                    const checked = selOpts.includes(k);
                    const isRightOpt = isLockedChecked && correctKeyTokens.includes(k);
                    const isWrongPicked = isLockedChecked && checked && !isRightOpt;
                    const toggleMsq = () => {
                      if (isLockedChecked) return;
                      setSelOpts((prev) =>
                        prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k].sort()
                      );
                    };
                    return (
                      <label
                        key={`${currentItem.order}_msq_${k}`}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border transition ${
                          isLockedChecked ? "cursor-default" : "cursor-pointer"
                        } ${
                          isRightOpt
                            ? "border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 ring-1 ring-emerald-500"
                            : isWrongPicked
                            ? "border-rose-500 bg-rose-50 dark:bg-rose-950/50 ring-1 ring-rose-500"
                            : checked
                            ? "border-purple-700 bg-purple-50/70 dark:bg-purple-950/40 ring-1 ring-purple-700"
                            : "border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50"
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={isLockedChecked}
                          onChange={toggleMsq}
                          className="mt-1 accent-purple-700"
                        />
                        <span className="font-bold text-sm text-slate-700 dark:text-slate-300 mr-1">({k})</span>
                        <div className="flex-1 text-sm">
                          {opt?.html && <RichContent html={opt.html} />}
                          {opt?.img && (
                            <img src={resolveAssetUrl(opt.img)} alt={`Option ${k}`} className="mt-2 max-h-36 bg-white p-1 rounded" />
                          )}
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {q?.qtype === "NAT" && (
                <div className="max-w-xs space-y-3">
                  <div className="text-xs font-semibold text-slate-500 uppercase">
                    Numerical Answer Type (NAT) — Enter numeric value:
                  </div>
                  <input
                    type="text"
                    inputMode="decimal"
                    aria-label={`Numerical answer for question ${currentItem.order}`}
                    value={natVal}
                    disabled={isLockedChecked}
                    onChange={(e) => {
                      if (!isLockedChecked && /^[-+]?\d*\.?\d*$/.test(e.target.value)) setNatVal(e.target.value);
                    }}
                    placeholder="Enter number (e.g. 42 or -1.25)"
                    className="w-full px-4 py-2.5 rounded-lg border-2 border-blue-700 bg-slate-50 dark:bg-slate-950 font-mono text-base font-bold outline-none disabled:opacity-75"
                  />
                  {/* Virtual GATE Numeric Keypad */}
                  {!isLockedChecked && (
                    <div className="grid grid-cols-3 gap-1.5 p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      {["7", "8", "9", "4", "5", "6", "1", "2", "3", "0", ".", "-"].map((key) => (
                        <button
                          key={key}
                          type="button"
                          onClick={() => {
                            if (key === "-") {
                              setNatVal((v) => (v.startsWith("-") ? v.slice(1) : "-" + v));
                            } else if (key === "." && natVal.includes(".")) {
                              return;
                            } else {
                              setNatVal((v) => v + key);
                            }
                          }}
                          className="py-2 rounded bg-white dark:bg-slate-900 hover:bg-blue-50 dark:hover:bg-slate-700 font-mono text-sm font-bold border border-slate-200 dark:border-slate-700"
                        >
                          {key}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => setNatVal((v) => v.slice(0, -1))}
                        className="col-span-2 py-2 rounded bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300 text-xs font-bold"
                      >
                        Backspace
                      </button>
                      <button
                        type="button"
                        onClick={() => setNatVal("")}
                        className="py-2 rounded bg-rose-100 dark:bg-rose-950 text-rose-800 dark:text-rose-300 text-xs font-bold"
                      >
                        Clear
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Instant Answer & Step-by-Step Explanation Card in Practice Mode */}
            {isLockedChecked && checkReview && (
              <div
                className={`mt-4 p-4 sm:p-5 rounded-xl border-2 space-y-3 ${
                  checkReview.isCorrect
                    ? "bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-400 dark:border-emerald-700"
                    : "bg-rose-50/70 dark:bg-rose-950/30 border-rose-400 dark:border-rose-700"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-bold text-sm">
                    {checkReview.isCorrect ? (
                      <>
                        <CheckCircle2 className="w-5 h-5 text-emerald-600" />
                        <span className="text-emerald-800 dark:text-emerald-300">
                          Correct! (+{checkReview.marksAwarded} Mark{checkReview.marksAwarded === 1 ? "" : "s"})
                        </span>
                      </>
                    ) : (
                      <>
                        <XCircle className="w-5 h-5 text-rose-600" />
                        <span className="text-rose-800 dark:text-rose-300">
                          Incorrect ({checkReview.marksAwarded >= 0 ? `+${checkReview.marksAwarded}` : checkReview.marksAwarded} Marks)
                        </span>
                      </>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span>
                      Your Answer: <strong>{checkReview.userAnswerDisplay || "—"}</strong>
                    </span>
                    <span className="px-2.5 py-0.5 rounded bg-emerald-700 text-white font-bold">
                      Correct Answer: {q?.answerKey || checkReview.correctAnswerDisplay}
                    </span>
                  </div>
                </div>
                {q?.explanationHtml && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-700 text-sm text-slate-800 dark:text-slate-200">
                    <RichContent html={q.explanationHtml} />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Bottom Control Bar */}
          <div className="px-4 sm:px-6 py-3 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2 shrink-0">
            <div className="flex flex-wrap items-center gap-2">
              {!isPractice && (
                <button
                  type="button"
                  onClick={handleMarkAndNext}
                  className="px-3.5 py-2 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center gap-1.5 transition"
                >
                  <Flag className="w-3.5 h-3.5" /> Mark for Review &amp; Next
                </button>
              )}
              <button
                type="button"
                disabled={isLockedChecked}
                onClick={handleClear}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1.5 transition disabled:opacity-40"
              >
                <Eraser className="w-3.5 h-3.5" /> Clear Response
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => handleJump(idx - 1)}
                className="px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-semibold flex items-center gap-1 disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" /> Previous
              </button>
              {isPractice && !isLockedChecked && (
                <button
                  type="button"
                  disabled={checking}
                  onClick={handleCheckQuestion}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1.5 transition disabled:opacity-60"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> {checking ? "Checking..." : "Check Answer"}
                </button>
              )}
              <button
                type="button"
                onClick={handleSaveAndNext}
                className="px-5 py-2 rounded-lg bg-blue-800 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 transition"
              >
                <Save className="w-3.5 h-3.5" /> {isLockedChecked ? "Next" : "Save & Next"} <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </section>

        {/* Right Question Palette Sidebar */}
        <aside
          className={`${
            paletteOpen ? "fixed top-[52px] bottom-0 right-0 z-40 flex lg:static lg:top-auto" : "hidden lg:flex"
          } w-80 flex-col bg-slate-50 dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shrink-0 shadow-xl lg:shadow-none`}
        >
          {/* TCS iON Candidate Identity Header */}
          <div className="px-4 py-2.5 bg-blue-900/10 dark:bg-blue-950/50 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-blue-900 text-white flex items-center justify-center shrink-0">
                <User className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 font-semibold">Candidate</div>
                <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{user?.name || "GATE Candidate"}</div>
              </div>
            </div>
            <div className="flex md:hidden gap-1">
              <button type="button" onClick={() => { setPaletteOpen(false); setCalcOpen(true); }} className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-bold">Calc</button>
              <button type="button" onClick={() => setQpModalOpen(true)} className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-bold">QP</button>
              <button type="button" onClick={() => setInstModalOpen(true)} className="px-2 py-1 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-bold">Info</button>
            </div>
          </div>

          <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-2.5 text-[11px]">
            <div className="font-bold text-xs text-slate-900 dark:text-white uppercase tracking-wider">Question Palette Legend</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center gap-2">
                <span className={`w-6 h-6 text-[10px] font-bold flex items-center justify-center border ${STATUS_BADGE.ANSWERED}`}>
                  {counts.ANSWERED}
                </span>
                <span>Answered</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`w-6 h-6 text-[10px] font-bold flex items-center justify-center border ${STATUS_BADGE.NOT_ANSWERED}`}>
                  {counts.NOT_ANSWERED}
                </span>
                <span>Not Answered</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`w-6 h-6 text-[10px] font-bold flex items-center justify-center border ${STATUS_BADGE.NOT_VISITED}`}>
                  {counts.NOT_VISITED}
                </span>
                <span>Not Visited</span>
              </div>
              <div className="flex items-center gap-2">
                <span className={`w-6 h-6 text-[10px] font-bold flex items-center justify-center border ${STATUS_BADGE.MARKED_FOR_REVIEW}`}>
                  {counts.MARKED_FOR_REVIEW}
                </span>
                <span>Marked Review</span>
              </div>
              <div className="col-span-2 flex items-center gap-2">
                <span className={`w-6 h-6 text-[10px] font-bold flex items-center justify-center ${STATUS_BADGE.ANSWERED_AND_MARKED}`}>
                  {counts.ANSWERED_AND_MARKED}
                </span>
                <span>Answered &amp; Marked for Review (Evaluated)</span>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            <div className="text-xs font-bold text-slate-600 dark:text-slate-400 mb-2.5">
              Choose a Question
            </div>
            <div className="grid grid-cols-5 gap-2">
              {items.map((it, i) => (
                <button
                  key={it.order}
                  type="button"
                  onClick={() => handleJump(i)}
                  aria-current={i === idx ? "true" : undefined}
                  aria-label={`Question ${it.order}, ${STATUS_LABEL[it.status] || "Not visited"}`}
                  className={`h-9 text-xs font-bold border transition flex items-center justify-center ${
                    STATUS_BADGE[it.status] || STATUS_BADGE.NOT_VISITED
                  } ${i === idx ? "ring-2 ring-blue-600 ring-offset-1 dark:ring-offset-slate-900 scale-105" : ""}`}
                >
                  {it.order}
                </button>
              ))}
            </div>
          </div>

          <div className="p-4 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setSubmitModal(true)}
              className="w-full py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition"
            >
              {isPractice ? "Finish & Record Practice" : "Finish & Submit Exam"}
            </button>
          </div>
        </aside>
      </div>

      {/* Submit Confirmation Modal */}
      {submitModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="submit-modal-title"
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
            <h3 id="submit-modal-title" className="text-lg font-bold text-slate-900 dark:text-white">Confirm Test Submission</h3>
            <p className="text-xs text-slate-500">
              Once submitted, answers cannot be altered and final GATE scores will be generated immediately.
            </p>
            <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 dark:bg-slate-800/70 p-3.5 rounded-xl">
              <div>Answered: <strong className="text-emerald-600">{counts.ANSWERED + counts.ANSWERED_AND_MARKED}</strong></div>
              <div>Not Answered: <strong className="text-rose-600">{counts.NOT_ANSWERED}</strong></div>
              <div>Marked (Unanswered): <strong className="text-purple-600">{counts.MARKED_FOR_REVIEW}</strong></div>
              <div>Not Visited: <strong>{counts.NOT_VISITED}</strong></div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSubmitModal(false)}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
              >
                Return to Exam
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleSubmitExam}
                className="px-5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
              >
                {saving ? "Grading..." : "Confirm Submit"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proctored Fullscreen Entry Gate (only for strict FULL_MOCK & PYQ_PAPER exams) */}
      {!isPractice && !proctorGateAccepted && !isFullscreen && (
        <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-6 border border-slate-200 dark:border-slate-800 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5 text-blue-900 dark:text-blue-300">
              <ShieldCheck className="w-6 h-6 text-emerald-600 shrink-0" />
              <h3 className="text-lg font-bold">Focus &amp; Activity Monitoring Mode</h3>
            </div>
            <ul className="text-xs text-slate-600 dark:text-slate-300 space-y-2 list-disc pl-5">
              <li>This exam uses browser-level fullscreen and focus/activity monitoring to simulate GATE conditions.</li>
              <li>Switching tabs, minimizing the browser, opening other apps, or exiting fullscreen logs a focus-loss event.</li>
              <li><strong>{maxStrikes} recorded events</strong> will automatically submit and lock your test.</li>
              <li>Right-click, copying, and common shortcuts are blocked where supported by your browser. Note: browser monitoring helps keep practice disciplined, and cannot guarantee cheat-proof proctoring.</li>
            </ul>
            <div className="flex flex-col sm:flex-row items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => enterFullscreen(true)}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold transition"
              >
                Continue in Window Mode
              </button>
              <button
                type="button"
                onClick={() => enterFullscreen(false)}
                className="w-full sm:flex-1 py-2.5 rounded-xl bg-blue-900 hover:bg-blue-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition"
              >
                <Maximize2 className="w-4 h-4" /> Enter Fullscreen &amp; Start Exam
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proctoring Violation Warning Overlay */}
      {!isPractice && proctorWarning && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Focus-Loss Event Detected"
          className="fixed inset-0 z-50 bg-rose-950/85 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl p-6 border-2 border-rose-500 shadow-2xl space-y-4">
            <div className="flex items-center gap-2.5 text-rose-700 dark:text-rose-400">
              <ShieldAlert className="w-7 h-7 shrink-0" aria-hidden="true" />
              <div>
                <h3 className="text-base font-bold">Focus-Loss Event Detected</h3>
                <p className="text-xs font-semibold">
                  Event {proctorWarning.count} of {proctorWarning.max} logged by browser focus monitoring
                </p>
              </div>
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300">
              <strong>Reason:</strong> {String(proctorWarning.detail || "").trim()}. Shifting tabs, opening external windows, or leaving fullscreen is not permitted during GATE CBT.{" "}
              <span className="font-bold text-rose-600">
                {`${proctorWarning.remainingWarnings} ${proctorWarning.remainingWarnings === 1 ? "warning" : "warnings"} remaining before automatic submission!`}
              </span>
            </p>
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => {
                  setProctorWarning(null);
                  enterFullscreen(true);
                }}
                className="sm:flex-1 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold transition"
              >
                Continue in Window Mode
              </button>
              <button
                type="button"
                onClick={() => {
                  setProctorWarning(null);
                  enterFullscreen(false);
                }}
                className="sm:flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold transition"
              >
                Return to Fullscreen
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Question Paper Overview Modal (TCS iON View QP) */}
      {qpModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Complete Question Paper"
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-4xl max-h-[85vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3 bg-blue-950 text-white flex items-center justify-between">
              <span className="font-bold text-sm flex items-center gap-2">
                <FileText className="w-4 h-4" aria-hidden="true" /> Complete Question Paper ({items.length} Questions)
              </span>
              <button
                type="button"
                aria-label="Close question paper modal"
                onClick={() => setQpModalOpen(false)}
                className="hover:text-slate-300"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {items.map((it, i) => (
                <div key={it.order} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-bold text-blue-900 dark:text-blue-300">
                      Q.{it.order} · [{it.question?.qtype}] · {it.sectionName} · +{it.marks}M
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setQpModalOpen(false);
                        handleJump(i);
                      }}
                      className="px-2.5 py-1 rounded bg-blue-900 text-white text-[11px] font-semibold hover:bg-blue-800"
                    >
                      Go to Q.{it.order}
                    </button>
                  </div>
                  <RichContent html={it.question?.stemHtml} className="text-xs" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Official GATE Instructions Modal */}
      {instModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="GATE CSE General Instructions"
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl max-h-[85vh] bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-5 py-3 bg-blue-950 text-white flex items-center justify-between">
              <span className="font-bold text-sm flex items-center gap-2">
                <Info className="w-4 h-4" aria-hidden="true" /> GATE CSE General Instructions &amp; Marking Rules
              </span>
              <button
                type="button"
                aria-label="Close instructions modal"
                onClick={() => setInstModalOpen(false)}
                className="hover:text-slate-300"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-3 text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {isPractice ? (
                <>
                  <p><strong>1. Untimed Practice Mode:</strong> Take your time—practice sessions do not auto-submit or lock your browser window.</p>
                  <p><strong>2. Instant Answer Check:</strong> Click <strong>Check Answer</strong> on any question to immediately see whether you are right or wrong, the official key, and the full explanation.</p>
                  <p><strong>3. Marking Scheme:</strong> 1-Mark MCQ carries <strong>-1/3</strong> negative mark; 2-Mark MCQ carries <strong>-2/3</strong> negative mark. MSQs and NATs carry <strong>zero negative marking</strong>.</p>
                  <p><strong>4. Recording Progress:</strong> Click <strong>Finish Practice</strong> when done to log scores in Performance Analytics and save wrong answers into your Mistake Notebook.</p>
                </>
              ) : (
                <>
                  <p><strong>1. Clock &amp; Auto-Submission:</strong> The countdown timer is controlled strictly by the server. When time expires, the examination submits and grades automatically.</p>
                  <p><strong>2. Marking Scheme:</strong> 1-Mark MCQ carries <strong>-1/3</strong> negative mark; 2-Mark MCQ carries <strong>-2/3</strong> negative mark. MSQs (exact full-set match only, no partial credit) and NATs carry <strong>zero negative marking</strong>.</p>
                  <p><strong>3. Question Palette Evaluation:</strong> Answers saved under both <strong>Answered</strong> (Green) and <strong>Answered &amp; Marked for Review</strong> (Purple with green border) are evaluated in your final score.</p>
                  <p><strong>4. Virtual Scientific Calculator:</strong> Toggle <strong>DEG/RAD</strong> accurately before trigonometric calculations. Memory keys (MC/MR/MS/M+/M-) and inverse/logarithmic functions are supported.</p>
                  <p><strong>5. Proctoring Rules:</strong> Switching browser tabs, shifting focus outside the exam window, or exiting fullscreen logs a server violation strike. <strong>{maxStrikes} strikes</strong> trigger immediate auto-submission.</p>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <ScientificCalculatorModal open={calcOpen} onClose={() => setCalcOpen(false)} />
    </div>
  );
}
