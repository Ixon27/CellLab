import { parse } from 'node-html-parser';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LogDto } from '../src/shared/cell-line';
import { CONDITION_SNAPSHOT_HEADING } from '../src/shared/culture-plan';
import { JournalNote } from '../src/web/cells/JournalNote';

const at = '2026-01-01T00:00:00.000Z';

function readout(fields: Partial<LogDto> = {}) {
  const log: LogDto = {
    id: 'log', cultureId: 'culture', at, type: 'observation', createdAt: at,
    confluencyPct: null, cellsPerMl: null, viabilityPct: null, totalCells: null, mycoplasma: null,
    extra: {}, note: '', feed: null, morphology: null, photos: [], passage: null,
    operation: null, count: null, thaw: null, protocolRun: null,
    ...fields,
  };
  return parse(renderToStaticMarkup(createElement(JournalNote, { log })));
}

describe('날짜별 기록 수행자 / 메모', () => {
  it('leads with the multiline memo, keeps metadata secondary, and folds the recorded details', () => {
    const memo = '첫 줄 <메모>\n둘째 줄';
    const morphology = '형태 관찰 첫 줄\n상세 관찰 둘째 줄';
    const page = readout({
      note: `${memo}\n\n${CONDITION_SNAPSHOT_HEADING}\n조건 세트: 검토한 조건 (profile12345)\n조건 메모: 기존 조건 유지`,
      morphology,
      extra: { 수행자: '기록자 A', morphology, countDilution: '43', 온도: '기록값', 미기록: ' ' },
      photos: [{ id: 'photo', logId: 'log', originalName: 'image.png', mime: 'image/png', bytes: 10, createdAt: at, url: '/photos/photo' }],
      protocolRun: {
        protocolId: 'private-run-id', title: '기록한 프로토콜', version: '2', protocolUpdatedAt: at,
        steps: [
          { index: 0, section: '관찰', original: '기존 단계', modified: '수행한 단계' },
          { index: 1, section: '관찰', original: '생략한 단계', modified: '' },
        ],
      },
    });
    expect(page.children.slice(0, 3).map((node) => node.textContent)).toEqual([memo, '수행자 기록자 A사진 1장', 'SOP 변경 2단계']);
    const detail = page.querySelector('details');
    expect(detail?.hasAttribute('open')).toBe(false);
    expect(detail?.querySelector('summary')?.textContent).toBe('기록 상세');
    expect(detail?.textContent).toContain(`형태: ${morphology}`);
    expect(detail?.textContent).toContain('온도: 기록값');
    expect(detail?.textContent).toContain('조건 세트: 검토한 조건');
    expect(detail?.textContent).toContain('프로토콜 · 기록한 프로토콜 (2)');
    expect(detail?.textContent).toContain('기존 단계 → 수행한 단계');
    expect(detail?.textContent).toContain('생략한 단계 → 이번에는 생략');
    for (const hidden of [memo, '수행자', '사진', 'countDilution', 'profile12345', 'private-run-id', '미기록']) {
      expect(detail?.textContent).not.toContain(hidden);
    }
  });

  it('promotes a short recorded zero without repeating it or inventing missing feed fields', () => {
    const page = readout({
      type: 'medium_change', viabilityPct: 0, cellsPerMl: 0, totalCells: 0,
      feed: { mode: 'unspecified', removedMl: null, addedMl: 0, mediumLabel: null, mediumProductId: null, mediumDetail: null, replacesMedium: true },
    });
    expect(page.children[0]?.textContent).toBe('생존율 0%');
    expect(page.querySelectorAll('details li').map((node) => node.textContent)).toEqual([
      '추가 0 mL', '생세포 0 cells/mL', '총 세포 0개',
    ]);
  });

  it('keeps a snapshot-only record folded after storage trims its leading newline', () => {
    const snapshot = `${CONDITION_SNAPSHOT_HEADING}\n등록 지침: 보존된 지침`;
    const page = readout({ note: snapshot });
    expect(page.children.map((node) => node.tagName.toLowerCase())).toEqual(['details']);
    expect(page.querySelector('details p')?.textContent).toBe(snapshot);
  });

  it('marks legacy automatic feed snapshots on nonspecific records without changing the memo or snapshot', () => {
    const snapshot = `${CONDITION_SNAPSHOT_HEADING}\n조건 세트: 보존한 조건\n이름의 둘째 줄 (profile12345)\n조건 수정 시각: ${at}\n작업: 관찰·배지 교체\n등록 지침: 이전 기록에 첨부된 지침\n${CONDITION_SNAPSHOT_HEADING}\n인용된 제목`;
    const label = '이전 버전이 자동 첨부한 조건 · 배지 교체 기록 아님';
    const memo = `기록자가 적은 메모\n${CONDITION_SNAPSHOT_HEADING}\n기록자 본문`;
    for (const type of ['note', 'treatment', 'mycoplasma'] as const) {
      const page = readout({ type, note: `${memo}\n\n${snapshot}` });
      expect(page.querySelector('.cell-log-note-text')?.textContent).toBe(memo);
      expect(page.querySelector('summary')?.textContent).toBe(`기록 상세 · ${label}`);
      expect(page.querySelector('details p')?.textContent).toBe(snapshot);
    }
    const snapshotOnly = readout({ type: 'note', note: snapshot });
    expect(snapshotOnly.querySelector('.cell-log-note-text')).toBeNull();
    expect(snapshotOnly.querySelector('details p')?.textContent).toBe(snapshot);

    const unrelated = snapshot.replace('작업: 관찰·배지 교체', '작업: 해동');
    const userNote = readout({ type: 'note', note: unrelated });
    expect(userNote.querySelector('details')).toBeNull();
    expect(userNote.querySelector('.cell-log-note-text')?.textContent).toBe(unrelated);
    for (const fields of [{ type: 'observation' }, { type: 'medium_change' }, { type: 'note', operation: 'end' }] satisfies Partial<LogDto>[]) {
      const realRecord = readout({ ...fields, note: snapshot });
      expect(realRecord.querySelector('summary')?.textContent).toBe('기록 상세');
      expect(realRecord.querySelector('details p')?.textContent).toContain('등록 지침: 이전 기록에 첨부된 지침');
    }
  });

  it('needs no disclosure for notes-only, metadata-only, or truly empty records', () => {
    for (const [fields, text] of [
      [{ note: '메모만' }, '메모만'],
      [{ extra: { 수행자: '기록자 A' } }, '수행자 기록자 A'],
      [{ note: ' ', extra: { 수행자: ' ', countDilution: '1' } }, '—'],
    ] satisfies [Partial<LogDto>, string][]) {
      const page = readout(fields);
      expect(page.textContent).toBe(text);
      expect(page.querySelector('details')).toBeNull();
    }
  });
});
