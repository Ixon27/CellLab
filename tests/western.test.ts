import { describe, expect, it, vi } from 'vitest';
import type * as Config from '../src/server/config';
import type { BradfordData } from '../src/shared/bradford';
import type { WesternRunView } from '../src/shared/western';
vi.mock('../src/server/config', async (importOriginal) => {
  const actual = await importOriginal<typeof Config>();
  return { ...actual, PATHS: { ...actual.PATHS, db: ':memory:' } };
});
import { createApp } from '../src/server/app';
import { db, now } from '../src/server/db';
import {
  WESTERN_EMPTY_LANE,
  antibodyMix,
  createWesternData,
  defaultLanes,
  eclMix,
  gelRecipe,
  loadingPlan,
  removeWesternRow,
  renameWesternSample,
  resizeWesternLanes,
  restoreWesternRow,
  setDefaultWesternLanes,
  validateWesternData,
  validateWesternLoading,
  westernAutoRecord,
  westernLaneMap,
  westernLocalCalendarDate,
  westernMarkdown,
} from '../src/shared/western';
import { DEFAULT_LOADING, LOADING_PRESETS, WASH_SUMMARY, WESTERN_RECORD_FIELDS } from '../src/shared/western-defaults';

const app = createApp();
const json = (method: 'POST' | 'PUT', body: unknown) => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
});

describe('Western 계산', () => {
  it.each([
    [1, 20, 0],
    [2, 10, 10],
    [4, 5, 15],
  ])('농도 %s 로딩량', (c, sample, diluent) => {
    expect(loadingPlan(c, DEFAULT_LOADING)).toMatchObject({ sampleUl: sample, diluentUl: diluent, bufferUl: 5, finalUl: 25, ok: true });
  });
  it('저농도와 농도 미정 처리', () => {
    expect(loadingPlan(0.8, DEFAULT_LOADING)).toMatchObject({ ok: false, minConc: 1 });
    expect(loadingPlan(null, DEFAULT_LOADING)).toBeNull();
    expect(loadingPlan(0, DEFAULT_LOADING)).toBeNull();
  });
  it.each([
    { proteinUg: 0, finalUl: 25, sampleBufferX: 5 },
    { proteinUg: -1, finalUl: 25, sampleBufferX: 5 },
    { proteinUg: Infinity, finalUl: 25, sampleBufferX: 5 },
    { proteinUg: 20, finalUl: NaN, sampleBufferX: 5 },
    { proteinUg: 20, finalUl: 0, sampleBufferX: 5 },
    { proteinUg: 20, finalUl: 25, sampleBufferX: 1 },
    { proteinUg: 20, finalUl: 25, sampleBufferX: Infinity },
  ])('로딩 조건의 잘못된 경계 거부: %j', (loading) => {
    expect(() => validateWesternLoading(loading)).toThrow();
    expect(() => validateWesternData({ ...createWesternData(), loading })).toThrow();
  });
  it('양수 소수와 1 초과 buffer 배수를 보존하고 불가능한 조제를 내보내지 않음', () => {
    const loading = { proteinUg: 0.0001, finalUl: 0.0001, sampleBufferX: 1.0001 };
    expect(validateWesternLoading(loading)).toEqual(loading);
    const data = createWesternData();
    data.samples.push({ id: 'low', name: '저농도', concUgPerUl: 0.8, source: null });
    expect(westernAutoRecord(data).r08).toContain('농축 또는 로딩 조건 조정 필요');
    expect(westernAutoRecord(data).r08).not.toContain('-5.0');
  });
  it('분리겔 원문·현장 조성', () => {
    const r = gelRecipe({ kind: 'separating', pct: 10, scaleMl: 10, batches: 1, temedMultiplier: 2 });
    expect(r.rows.find((r) => r.reagent === 'TEMED')).toEqual({ reagent: 'TEMED', originalUl: 5, fieldUl: 10 });
    expect(r.rows.find((r) => r.reagent === 'D.W')?.originalUl).toBe(4017);
    expect(r.totalFieldUl - r.totalOriginalUl).toBe(5);
  });
  it('스태킹겔 배합 배수', () => {
    const r = gelRecipe({ kind: 'stacking', scaleMl: 7.5, batches: 2, temedMultiplier: 2 });
    expect(r.rows.find((r) => r.reagent === 'TEMED')?.fieldUl).toBe(30);
    expect(r.rows.find((r) => r.reagent === 'APS')?.fieldUl).toBe(75);
  });
  it('항체·ECL 계산', () => {
    expect(antibodyMix(1000, 1000)).toEqual({ antibodyUl: 1, diluentUl: 999 });
    expect(eclMix(2)).toEqual({ ecl1: 200, ecl2: 200, tbst: 200, total: 600 });
  });
  it.each([[10, 8, 6], [12, 8, 8], [15, 17, 11]])(
    '%i웰 기본 배치에서 시료 %i개 중 %i개만 연결하고 나머지는 보존한다',
    (wells, sampleCount, placed) => {
      const data = createWesternData();
      data.samples = Array.from({ length: sampleCount }, (_, i) => ({
        id: `sample-${i}`, name: `시료 ${i + 1}`, concUgPerUl: null, source: null,
      }));
      setDefaultWesternLanes(data, wells);
      expect(data.lanes).toEqual([
        WESTERN_EMPTY_LANE, 'Ladder', ...data.samples.slice(0, placed).map((s) => s.name), 'Ladder',
        ...Array(wells - placed - 3).fill(WESTERN_EMPTY_LANE),
      ]);
      expect(data.lanes).toEqual(defaultLanes(data.samples.map((s) => s.name), wells));
      expect(westernLaneMap(data).unassigned.map((s) => s.name)).toEqual(
        Array.from({ length: sampleCount - placed }, (_, i) => `시료 ${placed + i + 1}`),
      );
    },
  );
  it('배치된 후반 레인 때문에 축소할 수 없으면 수동 레이블과 연결을 보존한다', () => {
    const data = createWesternData();
    data.samples.push({ id: 'a', name: '연결 시료', concUgPerUl: null, source: null });
    resizeWesternLanes(data, 12);
    data.lanes[10] = '수동 레이블';
    data.lanes[11] = '연결 시료';
    data.laneSampleIds[11] = 'a';
    resizeWesternLanes(data, 10);
    expect(data.wells).toBe(12);
    expect(data.lanes.slice(10)).toEqual(['수동 레이블', '연결 시료']);
    expect(data.laneSampleIds[11]).toBe('a');
    resizeWesternLanes(data, 15);
    expect(data.lanes.slice(10)).toEqual(['수동 레이블', '연결 시료', ...Array(3).fill(WESTERN_EMPTY_LANE)]);
    expect(data.laneSampleIds[11]).toBe('a');
  });
  it('시료 삭제는 해당 시료 ID와 연결된 레인만 비운다', () => {
    const data = createWesternData();
    data.samples = ['a', 'b'].map((id) => ({ id, name: '동명 시료', concUgPerUl: null, source: null }));
    setDefaultWesternLanes(data);
    data.lanes[7] = data.lanes[8] = '동명 시료';
    data.laneSampleIds[8] = 'a';
    removeWesternRow(data, 'sample', 'a', new Map());
    expect(data.samples.map((sample) => sample.id)).toEqual(['b']);
    expect(data.lanes.slice(2, 4)).toEqual([WESTERN_EMPTY_LANE, '동명 시료']);
    expect(data.lanes.slice(7, 9)).toEqual(['동명 시료', WESTERN_EMPTY_LANE]);
    expect(data.laneSampleIds.slice(2, 4)).toEqual([null, 'b']);
    expect(data.laneSampleIds[8]).toBeNull();
  });
  it('삭제한 행을 다시 끼우되 그동안 바뀐 레인과 새로 기록한 행은 유지한다', () => {
    const data = createWesternData();
    data.samples = ['a', 'b', 'c'].map((id) => ({ id, name: id, concUgPerUl: 5, source: null }));
    setDefaultWesternLanes(data);
    data.lanes[8] = 'b';
    data.laneSampleIds[8] = 'b';
    data.lanes[9] = 'b';
    data.laneSampleIds[9] = 'b';
    const order = new Map<string, number>();
    const b = removeWesternRow(data, 'sample', 'b', order)!;
    const c = removeWesternRow(data, 'sample', 'c', order)!;
    data.samples.push({ id: 'd', name: '새 시료', concUgPerUl: null, source: null });
    data.lanes[8] = '삭제 후 직접 입력';
    expect(restoreWesternRow(data, b, order, (i) => i !== 9)).toBe(2);
    restoreWesternRow(data, c, order, () => true);
    expect(data.samples.map((s) => s.id)).toEqual(['a', 'b', 'c', 'd']);
    expect(data.samples[1]).toMatchObject({ name: 'b', concUgPerUl: 5 });
    expect(data.lanes.slice(3, 5)).toEqual(['b', 'c']);
    expect(data.laneSampleIds.slice(3, 5)).toEqual(['b', 'c']);
    expect(data.lanes.slice(8)).toEqual(['삭제 후 직접 입력', WESTERN_EMPTY_LANE]);
  });
  it('실험실 노트 로딩 프리셋과 원문 기록란', () => {
    expect(LOADING_PRESETS[1]).toMatchObject({ proteinUg: 20, finalUl: 15, sampleBufferX: 5 });
    expect(WESTERN_RECORD_FIELDS).toHaveLength(23);
    expect(WASH_SUMMARY).toHaveLength(7);
    expect(WESTERN_RECORD_FIELDS[22]).toEqual({ key: 'r23', label: '다음 표적 / 재검출 횟수' });
  });
  it('데이터 검증과 모르는 단계 제거', () => {
    const d = createWesternData();
    d.steps.unknown = { done: false, doneAt: null, note: '' };
    expect(validateWesternData(d).steps).not.toHaveProperty('unknown');
    expect(() => validateWesternData({ ...d, wells: 11 })).toThrow();
    expect(() => validateWesternData({ ...d, samples: Array(31).fill({}) })).toThrow();
    expect(() =>
      validateWesternData({
        ...d,
        antibodies: [
          { id: 'a', kind: 'primary', target: '', product: '', dilutionN: 100001, diluent: '', totalUl: 100, start: null, end: null },
        ],
      }),
    ).toThrow();
  });
  it('기존 레인 레이블은 유지하고 모호하지 않은 시료만 이름 변경과 연결한다', () => {
    const { laneSampleIds: _absent, ...legacy } = createWesternData();
    legacy.samples = [
      { id: 'a', name: '고유', concUgPerUl: null, source: null },
      { id: 'b', name: '중복', concUgPerUl: null, source: null },
      { id: 'c', name: '중복', concUgPerUl: null, source: null },
      { id: 'd', name: 'Ladder', concUgPerUl: null, source: null },
    ];
    legacy.lanes = ['사용자 메모', '중복', '고유', 'Ladder', '고유'];
    const data = validateWesternData(legacy);
    expect(westernLaneMap(data).visible).toEqual([...legacy.lanes, ...Array(5).fill(WESTERN_EMPTY_LANE)]);
    expect(data.lanes).toEqual(legacy.lanes);
    renameWesternSample(data, 0, '기록 수정');
    renameWesternSample(data, 1, '다른 시료');
    renameWesternSample(data, 3, '(빈 칸)');
    expect(data.lanes).toEqual(['사용자 메모', '중복', '기록 수정', 'Ladder', '기록 수정']);
  });
  it('배치한 동명이인 시료와 같은 문구의 자유 레이블을 구분한다', () => {
    const data = createWesternData();
    data.samples = ['a', 'b'].map((id) => ({ id, name: '같은 이름', concUgPerUl: null, source: null }));
    setDefaultWesternLanes(data);
    data.lanes[8] = '같은 이름';
    const restored = validateWesternData(data);
    renameWesternSample(restored, 1, '두 번째');
    expect(restored.lanes.slice(2, 4)).toEqual(['같은 이름', '두 번째']);
    expect(restored.lanes[8]).toBe('같은 이름');
  });
});
describe('Western API', () => {
  it('POST에서 선택한 제목과 실험일을 저장한다', async () => {
    const response = await app.request('/api/western', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '  날짜를 지정한 Western  ', performedAt: '2024-02-29' }),
    });
    expect(response.status).toBe(201);
    const { run } = (await response.json()) as WesternRunView;
    const persisted = await app.request(`/api/western/${run.id}`);
    expect(persisted.status).toBe(200);
    expect(((await persisted.json()) as WesternRunView).run).toMatchObject({
      title: '날짜를 지정한 Western',
      performed_at: '2024-02-29T00:00:00.000Z',
    });
    const list = (await (await app.request('/api/western')).json()) as WesternRunView['run'][];
    expect(list.find((item) => item.id === run.id)).toMatchObject({ title: '날짜를 지정한 Western', performed_at: '2024-02-29T00:00:00.000Z' });
  });
  it.each(['', null, '2023-02-29', '2024-04-31', '2024-2-29', '2024-02-29T00:00:00Z'])(
    'POST에서 잘못된 실험일을 거부한다: %j',
    async (performedAt) => {
      const title = '잘못된 실험일의 Western';
      const response = await app.request('/api/western', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, performedAt }),
      });
      expect(response.status).toBe(400);
      const runs = (await (await app.request('/api/western')).json()) as WesternRunView['run'][];
      expect(runs.some((run) => run.title === title)).toBe(false);
    },
  );
  it('Bradford 시료 농도와 희석배수 기록 가져오기', async () => {
    const timestamp = now();
    const d: BradfordData = {
      wavelengthNm: 595,
      fit: 'linear',
      subtractBlank: true,
      standards: [0, 125, 250, 500, 1000].map((conc) => ({
        conc,
        reps: [
          { abs: 0.05 + 0.001 * conc, excluded: false },
          { abs: 0.05 + 0.001 * conc, excluded: false },
        ],
      })),
      samples: [
        {
          name: 'HeLa',
          dilution: 5,
          cultureId: null,
          reps: [
            { abs: 0.55, excluded: false },
            { abs: 0.55, excluded: false },
          ],
        },
        { name: '측정되지 않은 시료', dilution: 1, cultureId: null, reps: [{ abs: null, excluded: false }] },
        { name: '기록 범위 밖 시료', dilution: 1, cultureId: null, reps: [{ abs: 0.01, excluded: false }] },
      ],
      notes: '',
    };
    db.prepare('INSERT INTO bradford_assays(id,title,performed_at,data,created_at,updated_at) VALUES(?,?,?,?,?,?)').run(
      'western-assay',
      '정량 실험',
      timestamp,
      JSON.stringify(d),
      timestamp,
      timestamp,
    );
    const res = await app.request('/api/western', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromBradford: { id: 'western-assay', sampleIndexes: [0] } }),
    });
    expect(res.status).toBe(201);
    const v = (await res.json()) as WesternRunView;
    expect(v.run.id).toHaveLength(12);
    const localDay = westernLocalCalendarDate(new Date(v.run.created_at));
    expect(v.run).toMatchObject({ title: `정량 실험 · Western ${localDay}`, performed_at: `${localDay}T00:00:00.000Z` });
    expect(v.data.samples[0].concUgPerUl).toBeCloseTo(2.5);
    expect(v.data.samples[0].source).toMatchObject({
      bradfordId: 'western-assay', sampleIndex: 0, assayTitle: '정량 실험', sampleName: 'HeLa',
    });
    expect(v.data.samples[0].source?.importedConcUgPerUl).toBeCloseTo(2.5);
    expect(v.data.record.r07).toContain('희석배수 5');
    const md = westernMarkdown(v);
    expect(md).toContain('## 로딩표');
    expect(md).toContain('r07');
    expect(md).toContain('정량 실험');
    expect(md).toContain('8.0');
    expect((await app.request(`/api/western/${v.run.id}`)).status).toBe(200);
    const override = { proteinUg: 30, finalUl: 20, sampleBufferX: 4 };
    const customResponse = await app.request('/api/western', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromBradford: { id: 'western-assay', sampleIndexes: [0] }, loading: override, performedAt: '2026-12-07' }),
    });
    expect(customResponse.status).toBe(201);
    const custom = (await customResponse.json()) as WesternRunView;
    expect(custom.run.performed_at).toBe('2026-12-07T00:00:00.000Z');
    expect(custom.run.title).toBe('정량 실험 · Western 2026-12-07');
    expect(custom.data.loading).toEqual(override);
    expect(custom.data.samples[0].concUgPerUl).toBeCloseTo(2.5);
    expect(loadingPlan(custom.data.samples[0].concUgPerUl, custom.data.loading)).toMatchObject({
      sampleUl: 12, diluentUl: 3, bufferUl: 5, finalUl: 20, ok: true,
    });
    expect(custom.data.record.r08).toContain('12.0 / 3.0 / 5.0');
    expect(custom.data.record.r09).toContain('30 µg / 20 µL / 4X');
    const persisted = await app.request(`/api/western/${custom.run.id}`);
    expect(((await persisted.json()) as WesternRunView).data.loading).toEqual(override);
    v.data.lanes[0] = '보존할 수동 레이블';
    const put = await app.request(`/api/western/${v.run.id}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: '수정한 실험', status: 'in_progress', data: v.data }),
    });
    expect(((await put.json()) as WesternRunView).run.title).toBe('수정한 실험');
    const append = await app.request(`/api/western/${v.run.id}/import-bradford`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'western-assay', sampleIndexes: [1, 2] }),
    });
    expect(append.status).toBe(200);
    const imported = (await append.json()) as WesternRunView;
    expect(imported.data.lanes).toEqual(v.data.lanes);
    expect(imported.data.samples[1]).toMatchObject({
      name: '측정되지 않은 시료',
      concUgPerUl: null,
      source: { sampleIndex: 1, importedConcUgPerUl: null, flags: ['no_data'] },
    });
    expect(imported.data.samples[2]).toMatchObject({
      concUgPerUl: null,
      source: { importedConcUgPerUl: null, flags: ['below_range'], warnings: [expect.stringContaining('농도 미정')] },
    });
    expect(imported.data.record.r07).toContain('농도 미정');
    expect((await app.request(`/api/western/${v.run.id}`, { method: 'DELETE' })).status).toBe(200);
    expect((await app.request(`/api/western/${v.run.id}`)).status).toBe(404);
  });
  it('한국 오전 8시 30분, 긴 원본 제목과 선택한 시료를 저장·표시·내보낸다', async () => {
    const localClock = new Date('2026-12-06T23:30:00.000Z');
    vi.spyOn(localClock, 'getTimezoneOffset').mockReturnValue(-540);
    const performedAt = westernLocalCalendarDate(localClock);
    expect(performedAt).toBe('2026-12-07');
    // The suffix would otherwise split the surrogate pair at the title limit.
    const assayTitle = '정'.repeat(178) + '\u{10400}' + '량'.repeat(20);
    const samples = Array.from({ length: 32 }, (_, i) => ({
      name: `시료 ${i + 1} · ${'표'.repeat(185)}`, dilution: 1, cultureId: null,
      reps: [{ abs: null, excluded: false }],
    }));
    const d: BradfordData = {
      wavelengthNm: 595, fit: 'linear', subtractBlank: false, notes: '',
      standards: [{ conc: 0, reps: [{ abs: null, excluded: false }] }], samples,
    };
    const created = '2026-12-01T00:00:00.000Z';
    db.prepare('INSERT INTO bradford_assays(id,title,performed_at,data,created_at,updated_at) VALUES(?,?,?,?,?,?)')
      .run('western-long-source', assayTitle, created, JSON.stringify(d), created, created);
    const id = 'western-long-source';
    const sampleIndexes = Array.from({ length: 28 }, (_, i) => 30 - i);
    const response = await app.request('/api/western', json('POST', { fromBradford: { id, sampleIndexes }, performedAt }));
    expect(response.status).toBe(201);
    const { run } = (await response.json()) as WesternRunView;
    const title = '정'.repeat(178) + ' · Western 2026-12-07';
    expect(run).toMatchObject({ title, performed_at: '2026-12-07T00:00:00.000Z' });

    const saved = (await (await app.request(`/api/western/${run.id}`)).json()) as WesternRunView;
    expect(saved.data.samples.map((sample) => sample.source?.sampleIndex)).toEqual(sampleIndexes);
    expect(saved.data.samples[0].source?.assayTitle).toBe(assayTitle);
    expect(saved.data.lanes).toHaveLength(10);
    expect(westernLaneMap(saved.data).unassigned.map((sample) => sample.source?.sampleIndex)).toEqual(sampleIndexes.slice(6));
    const list = (await (await app.request('/api/western')).json()) as WesternRunView['run'][];
    expect(list.find((item) => item.id === run.id)).toMatchObject({ title, performed_at: '2026-12-07T00:00:00.000Z' });
    const markdown = westernMarkdown(saved);
    expect(markdown).toContain(`# ${title}\n\n실험일: 2026-12-07`);
    expect(markdown).toContain('## 레인 배치 (10웰)');
    expect(markdown).toContain('### 미배치 시료 (22개)');
    expect(markdown).toContain(`- ${samples[3].name}`);
    expect(markdown).not.toContain('## 웰 수를 초과한 기존 기록');

    const tooMany = await app.request('/api/western', json('POST', {
      title: '보내기 실패', performedAt, fromBradford: { id, sampleIndexes: samples.map((_, i) => i) },
    }));
    expect(tooMany.status).toBe(400);
    const afterRejected = (await (await app.request('/api/western')).json()) as WesternRunView['run'][];
    expect(afterRejected.some((item) => item.title === '보내기 실패')).toBe(false);
  });
  it('기존 초과 레인은 읽기와 관련 없는 저장에서 보존하고, 새 초과 레인은 거부한다', async () => {
    const timestamp = '2024-02-29T00:00:00.000Z';
    const legacy = createWesternData();
    legacy.samples.push({ id: 'old', name: '보존된 시료', concUgPerUl: null, source: null });
    legacy.lanes.push('보존된 레이블', '보존된 시료');
    legacy.laneSampleIds.push(null, 'old');
    db.prepare('INSERT INTO western_runs(id,title,performed_at,status,data,created_at,updated_at) VALUES(?,?,?,\'planned\',?,?,?)')
      .run('legacy-oversize', '기존 기록', timestamp, JSON.stringify(legacy), timestamp, timestamp);
    const get = () => app.request('/api/western/legacy-oversize');
    const opened = (await (await get()).json()) as WesternRunView;
    expect(opened.run.updated_at).toBe(timestamp);
    const map = westernLaneMap(opened.data);
    expect(map.visible).toEqual(legacy.lanes.slice(0, 10));
    expect(map.overflow).toEqual(['보존된 레이블', '보존된 시료']);
    expect(map.unassigned.map((s) => s.id)).toEqual(['old']);
    const saved = await app.request('/api/western/legacy-oversize', json('PUT', { data: { ...opened.data, notes: '보관' } }));
    expect(saved.status).toBe(200);
    const stored = (await (await get()).json()) as WesternRunView;
    expect(stored.data.laneSampleIds[11]).toBe('old');
    expect(stored.data.lanes).toEqual(legacy.lanes);
    expect(westernMarkdown(stored)).toContain('11. 보존된 레이블\n12. 보존된 시료');

    const response = await app.request('/api/western', json('POST', {}));
    const fresh = (await response.json()) as WesternRunView;
    const update = await app.request(`/api/western/${fresh.run.id}`, json('PUT', { data: legacy }));
    expect(update.status).toBe(400);
    expect(((await (await app.request(`/api/western/${fresh.run.id}`)).json()) as WesternRunView).data.lanes).toEqual(fresh.data.lanes);
  });
  it.each([
    { proteinUg: 0, finalUl: 20, sampleBufferX: 5 },
    { proteinUg: 20, finalUl: -1, sampleBufferX: 5 },
    { proteinUg: 20, finalUl: 20, sampleBufferX: 1 },
    { proteinUg: 20, finalUl: 20, sampleBufferX: 0 },
    { proteinUg: '20', finalUl: 20, sampleBufferX: 5 },
    { proteinUg: null, finalUl: 20, sampleBufferX: 5 },
  ])('생성 시 잘못된 로딩 override 거부: %j', async (loading) => {
    const response = await app.request('/api/western', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ loading }),
    });
    expect(response.status).toBe(400);
  });
  it('override 없는 신규 실험은 기존 기본값 유지', async () => {
    const response = await app.request('/api/western', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    });
    expect(response.status).toBe(201);
    expect(((await response.json()) as WesternRunView).data.loading).toEqual(DEFAULT_LOADING);
  });
  it('잘못된 Bradford 선택은 400', async () => {
    const res = await app.request('/api/western', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromBradford: { id: 'western-assay', sampleIndexes: [] } }),
    });
    expect(res.status).toBe(400);
  });
});
