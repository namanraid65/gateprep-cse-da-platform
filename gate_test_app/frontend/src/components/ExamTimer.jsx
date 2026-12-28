import React, { useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";

function formatSeconds(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const r = String(s % 60).padStart(2, "0");
  return `${h}:${m}:${r}`;
}

/**
 * Isolated 1-second exam timer so countdown ticks NEVER re-render the full 1,500-line ExamCbtPage
 * (question stem, KaTeX formulas, options, palette buttons, or modals).
 */
function ExamTimerInner({
  isPractice,
  startedAtMs,
  deadlineMsRef,
  skewMsRef,
  onExpire,
  active,
}) {
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;
  const expiredFiredRef = useRef(false);

  const computeSeconds = () => {
    const serverNowEst = Date.now() + (skewMsRef.current || 0);
    if (isPractice) {
      return Math.max(0, Math.floor((serverNowEst - (startedAtMs || Date.now())) / 1000));
    }
    return Math.max(0, Math.floor(((deadlineMsRef.current || 0) - serverNowEst) / 1000));
  };

  const [seconds, setSeconds] = useState(computeSeconds);

  useEffect(() => {
    if (!active) return;
    setSeconds(computeSeconds());
    expiredFiredRef.current = false;
    const tick = setInterval(() => {
      const next = computeSeconds();
      setSeconds(next);
      if (!isPractice && next <= 0 && !expiredFiredRef.current) {
        expiredFiredRef.current = true;
        onExpireRef.current?.();
      }
    }, 1000);
    return () => clearInterval(tick);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, isPractice, startedAtMs]);

  const isCritical = !isPractice && seconds <= 300;
  const ariaLabel = isPractice
    ? `Practice elapsed time ${formatSeconds(seconds)}`
    : isCritical
    ? `Critical: ${formatSeconds(seconds)} remaining`
    : `Time remaining ${formatSeconds(seconds)}`;

  return (
    <div
      role="timer"
      aria-live={isCritical ? "polite" : "off"}
      aria-label={ariaLabel}
      className={`px-2 sm:px-3 py-1 sm:py-1.5 rounded-lg font-mono text-xs sm:text-sm font-bold flex items-center gap-1.5 sm:gap-2 ${
        isCritical ? "bg-rose-600 animate-pulse" : "bg-slate-900 border border-blue-800"
      }`}
      title={isPractice ? "Practice elapsed time (untimed)" : "Remaining server exam time"}
    >
      <Clock className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-400" aria-hidden="true" />
      <span data-testid="exam-timer">{formatSeconds(seconds)}</span>
    </div>
  );
}

const ExamTimer = React.memo(ExamTimerInner);
export default ExamTimer;
