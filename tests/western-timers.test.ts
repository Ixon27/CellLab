import { describe, expect, it } from 'vitest';
import { createWesternTimerStore } from '../src/web/state/western-timers';

function memoryStorage() {
  const items = new Map<string, string>();
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => { items.set(key, value); },
    removeItem: (key: string) => { items.delete(key); },
    items,
  };
}

const first = { runId: 'run-one', stepId: 'step-one', title: '첫 타이머' };
const second = { runId: 'run-two', stepId: 'step-one', title: '두 번째 타이머' };

describe('Western 타이머', () => {
  it('실험과 단계별로 기한을 복구하고 지난 알림을 한 번씩만 처리한다', () => {
    const storage = memoryStorage();
    const initial = createWesternTimerStore(storage);
    const third = { ...first, stepId: 'step-two' };
    initial.toggle(first, 1_000, 0);
    initial.toggle(second, 2_000, 0);
    initial.toggle(third, 3_000, 0);

    const reopened = createWesternTimerStore(storage);
    expect(reopened.expire(2_500)).toEqual([
      { ...first, state: 'running', deadline: 1_000 },
      { ...second, state: 'running', deadline: 2_000 },
    ]);
    expect(reopened.expire(2_999)).toEqual([]);
    expect(reopened.timer(first.runId, first.stepId)?.state).toBe('finished');
    expect(createWesternTimerStore(storage).expire(3_000)).toEqual([{ ...third, state: 'running', deadline: 3_000 }]);
  });

  it('일시정지한 시간은 흐르지 않고 초기화한 타이머는 다시 알리지 않는다', () => {
    const storage = memoryStorage();
    const initial = createWesternTimerStore(storage);
    initial.toggle(first, 1_000, 0);
    initial.toggle(first, 1_000, 750);
    const reopened = createWesternTimerStore(storage);
    expect(reopened.expire(10_000)).toEqual([]);
    reopened.toggle(first, 2_000, 10_000);
    expect(reopened.expire(10_249)).toEqual([]);
    expect(reopened.expire(10_250)).toMatchObject([{ runId: first.runId }]);
    reopened.reset(first.runId, first.stepId);
    expect(storage.items.size).toBe(0);
    expect(createWesternTimerStore(storage).expire(20_000)).toEqual([]);
  });
});
