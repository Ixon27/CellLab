const storageKey = 'celllab.western-timers.v1';
type TimerScope = { runId: string; stepId: string; title: string };
type TimerState =
  | { state: 'running'; deadline: number }
  | { state: 'paused'; remaining: number }
  | { state: 'finished' };
export type WesternTimer = TimerScope & TimerState;
type TimerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const key = (runId: string, stepId: string) => JSON.stringify([runId, stepId]);

function readTimers(storage?: TimerStorage): Map<string, WesternTimer> {
  try {
    const value: unknown = JSON.parse(storage?.getItem(storageKey) ?? '[]');
    if (Array.isArray(value)) {
      const timers = value.filter((timer): timer is WesternTimer =>
        timer && typeof timer.runId === 'string' && typeof timer.stepId === 'string' && typeof timer.title === 'string' &&
        (timer.state === 'finished' ||
          (timer.state === 'running' && Number.isFinite(timer.deadline)) ||
          (timer.state === 'paused' && Number.isFinite(timer.remaining) && timer.remaining > 0)),
      );
      return new Map(timers.map((timer) => [key(timer.runId, timer.stepId), timer]));
    }
  } catch {
    // Still support timers in memory if local storage is unavailable.
  }
  return new Map();
}

export function createWesternTimerStore(storage?: TimerStorage) {
  let timers = readTimers(storage);
  const listeners = new Set<() => void>();
  function commit(next: Map<string, WesternTimer>) {
    timers = next;
    try {
      if (timers.size) storage?.setItem(storageKey, JSON.stringify([...timers.values()]));
      else storage?.removeItem(storageKey);
    } catch {
      // Timer and notification state is already updated in memory.
    }
    for (const listener of listeners) listener();
  }
  return {
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    snapshot: () => timers,
    timer: (runId: string, stepId: string) => timers.get(key(runId, stepId)),
    toggle(scope: TimerScope, duration: number, now: number) {
      const id = key(scope.runId, scope.stepId);
      const timer = timers.get(id);
      if (timer?.state === 'finished' || (timer?.state === 'running' && timer.deadline <= now)) return;
      const next = new Map(timers);
      next.set(id, timer?.state === 'running'
        ? { ...scope, state: 'paused', remaining: timer.deadline - now }
        : { ...scope, state: 'running', deadline: now + (timer?.remaining ?? duration) });
      commit(next);
    },
    reset(runId: string, stepId: string) {
      const id = key(runId, stepId);
      if (!timers.has(id)) return;
      const next = new Map(timers);
      next.delete(id);
      commit(next);
    },
    removeRun(runId: string) {
      const next = new Map(timers);
      for (const [id, timer] of timers) if (timer.runId === runId) next.delete(id);
      if (next.size !== timers.size) commit(next);
    },
    expire(now: number) {
      const due: WesternTimer[] = [];
      let next: Map<string, WesternTimer> | undefined;
      for (const [id, timer] of timers) {
        if (timer.state !== 'running' || timer.deadline > now) continue;
        next ??= new Map(timers);
        next.set(id, { runId: timer.runId, stepId: timer.stepId, title: timer.title, state: 'finished' });
        due.push(timer);
      }
      if (next) commit(next);
      return due;
    },
  };
}

function getStorage() {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export const westernTimers = createWesternTimerStore(getStorage());
