import { useEffect, useState, useSyncExternalStore } from 'react';
import { westernTimers } from '../state/western-timers';
import { smallBtnCls } from './Dialog';
import { useToast } from './Toast';

export function WesternTimerHost() {
  const toast = useToast();
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | undefined;
    function schedule() {
      clearTimeout(timeout);
      let nearest = Infinity;
      for (const timer of westernTimers.snapshot().values()) {
        if (timer.state === 'running' && timer.deadline < nearest) nearest = timer.deadline;
      }
      if (Number.isFinite(nearest)) timeout = setTimeout(check, Math.min(2_147_483_647, Math.max(0, nearest - Date.now())));
    }
    function check() {
      for (const timer of westernTimers.expire(Date.now())) {
        toast(`${timer.title} 타이머 종료`, { link: { label: '실험 열기', href: `/western/${timer.runId}#wr-checklist` } });
      }
      schedule();
    }
    const unsubscribe = westernTimers.subscribe(schedule);
    check();
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      unsubscribe();
      clearTimeout(timeout);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [toast]);
  return null;
}

export function StepTimer({
  runId, runTitle, stepId, title, minutes,
}: {
  runId: string; runTitle: string; stepId: string; title: string; minutes: number;
}) {
  const timer = useSyncExternalStore(westernTimers.subscribe, () => westernTimers.timer(runId, stepId));
  const [, tick] = useState(0);
  const running = timer?.state === 'running';
  const finished = timer?.state === 'finished';
  useEffect(() => {
    if (!running) return;
    const interval = setInterval(() => tick((v) => v + 1), 250);
    return () => clearInterval(interval);
  }, [running]);
  const remaining = running ? Math.max(0, Math.ceil((timer.deadline - Date.now()) / 1000))
    : timer?.state === 'paused' ? Math.ceil(timer.remaining / 1000)
    : finished ? 0 : minutes * 60;
  return (
    <div className="flex items-center gap-2 text-xs" data-finished={finished || undefined}>
      <span className="font-mono tabular-nums" role="timer" aria-label={`${title} 남은 시간`}>
        {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
      </span>
      {finished && <span className="text-fg-muted">타이머 종료</span>}
      <button
        className={smallBtnCls}
        disabled={finished}
        onClick={() => westernTimers.toggle({ runId, stepId, title: `${runTitle} · ${title}` }, minutes * 60_000, Date.now())}
      >
        {running ? '일시정지' : timer?.state === 'paused' ? '계속' : '시작'}
      </button>
      <button className={smallBtnCls} onClick={() => westernTimers.reset(runId, stepId)}>
        초기화
      </button>
    </div>
  );
}
