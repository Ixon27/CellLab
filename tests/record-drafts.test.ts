import { describe, expect, it, vi } from 'vitest';
import { reviseProtocolRun, runDeviations, type ProtocolRun } from '../src/shared/protocol-run';
import { changeRunStep, failedObservationPhotos, RECORDED_PROTOCOL, rememberObservationPhotos, runProtocolSwitch, submitObservation, typedRunStep } from '../src/web/cells/operations/record-drafts';

describe('관찰 저장 복구', () => {
  it('부분 실패를 기록에 남기고 본문이 그대로인 재시도에서 성공한 첨부와 본문을 다시 쓰지 않는다', async () => {
    const id = 'partial-observation';
    const first = new File(['a'], 'first.png', { type: 'image/png' });
    const second = new File(['b'], 'second.png', { type: 'image/png' });
    const writeBody = vi.fn(async (_id: string | null) => id);
    const bodySaved = vi.fn();
    const upload = vi.fn(async (_id: string, file: File) => {
      if (file === second) throw new Error('연결 끊김');
      return file.name;
    });
    const result = await submitObservation({ logId: null, bodyChanged: true, photos: [{ key: 'first', file: first }, { key: 'second', file: second }], writeBody, bodySaved, upload });
    expect(result.uploaded).toEqual(['first.png']);
    expect(result.failed).toEqual([{ key: 'second', file: second, error: '연결 끊김' }]);
    expect(writeBody.mock.calls).toEqual([[null]]);
    expect(bodySaved.mock.calls).toEqual([[id]]);
    rememberObservationPhotos(id, result.failed);
    try {
      const retry = vi.fn(async (_id: string, file: File) => file.name);
      const recovered = await submitObservation({ logId: id, bodyChanged: false, photos: failedObservationPhotos(id), writeBody, bodySaved, upload: retry });
      expect(recovered.uploaded).toEqual(['second.png']);
      expect(retry.mock.calls).toEqual([[id, second]]);
      expect(writeBody).toHaveBeenCalledTimes(1);
    } finally {
      rememberObservationPhotos(id, []);
    }
  });

  it('복구 중 새 본문을 기존 ID에 먼저 쓰고, 본문이 거절되면 사진을 올리지 않는다', async () => {
    const photos = [{ key: 'failed', file: new File(['x'], 'failed.png'), error: '연결 끊김' }];
    const calls: string[] = [];
    const options = {
      logId: 'saved-id', bodyChanged: true, photos,
      writeBody: async (id: string | null) => { calls.push(`write:${id}`); return id!; },
      bodySaved: (id: string) => { calls.push(`saved:${id}`); },
      upload: async (id: string) => { calls.push(`upload:${id}`); },
    };
    await expect(submitObservation({ ...options, writeBody: async () => { throw new Error('본문 오류'); } })).rejects.toThrow('본문 오류');
    expect(calls).toEqual([]);
    await submitObservation(options);
    expect(calls).toEqual(['write:saved-id', 'saved:saved-id', 'upload:saved-id']);
  });
});

describe('이번만 수정', () => {
  it('입력 중인 변경만 기록에 넣고, 취소·원래대로는 다른 단계의 스냅샷을 건드리지 않는다', () => {
    const saved: ProtocolRun = {
      protocolId: 'test-snapshot', title: '기존 기록', version: '1', protocolUpdatedAt: '2026-01-01',
      steps: [
        { index: 0, section: null, original: '기존 첫 단계', modified: '이전에 기록한 변경' },
        { index: 1, section: null, original: '기존 둘째 단계', modified: '' },
      ],
    };
    const opening = { deviations: [{ index: 0, text: '이전에 기록한 변경' }, { index: 1, text: '' }] };
    const before = saved.steps[0].modified;
    const typed = changeRunStep(opening, 0, typedRunStep('  이번 편집의 변경  ', saved.steps[0].original, before))!;
    expect(reviseProtocolRun(saved, typed.deviations).steps).toEqual([
      { ...saved.steps[0], modified: '이번 편집의 변경' }, saved.steps[1],
    ]);
    expect(changeRunStep(typed, 0, before)).toEqual(opening);
    expect(changeRunStep(typed, 0, typedRunStep('기존 첫 단계', saved.steps[0].original, before))).toEqual({ deviations: [{ index: 1, text: '' }] });
    expect(typedRunStep('  ', saved.steps[0].original, before)).toBe(before);
  });

  it('전환할 때만 새 수정 또는 아직 열려 있는 편집을 보호한다', () => {
    const run = { protocolId: 'current', protocolUpdatedAt: '2026-01-01', deviations: [] };
    const edited = changeRunStep(run, 0, '')!;
    expect(runProtocolSwitch(edited, 'current', null, true)).toBe('stay');
    expect(runProtocolSwitch(run, 'another', null, true)).toBe('confirm');
    expect(runProtocolSwitch(run, 'another', null, false)).toBe('switch');
    expect(runProtocolSwitch(edited, '', null, false)).toBe('confirm');
    expect(runProtocolSwitch(edited, RECORDED_PROTOCOL, null, false)).toBe('confirm');
    expect(runProtocolSwitch(changeRunStep(edited, 0, null), '', null, false)).toBe('switch');
  });

  it('기록에 이미 있던 변경은 제외하고 추가 변경과 저장된 생략의 복원은 보호한다', () => {
    const saved: ProtocolRun = {
      protocolId: 'current', title: '이전 기록', version: '1', protocolUpdatedAt: '2026-01-01',
      steps: [
        { index: 0, section: null, original: '첫 단계', modified: null },
        { index: 1, section: null, original: '둘째 단계', modified: '' },
      ],
    };
    const recorded = { deviations: runDeviations(saved) };
    const restoredStep = changeRunStep(recorded, 1, null);
    expect(runProtocolSwitch(recorded, 'current', saved, false)).toBe('switch');
    expect(runProtocolSwitch(restoredStep, 'current', saved, false)).toBe('confirm');
    expect(runProtocolSwitch(restoredStep, RECORDED_PROTOCOL, saved, true)).toBe('stay');
    expect(runProtocolSwitch(changeRunStep(recorded, 0, '추가 편집'), '', saved, false)).toBe('confirm');
    expect(runProtocolSwitch(null, RECORDED_PROTOCOL, saved, false)).toBe('switch');
  });
});
