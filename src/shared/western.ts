import type { SampleFlag } from './bradford';
import {
  DEFAULT_LOADING,
  DEFAULT_TEMED_MULTIPLIER,
  ECL_PER_MEMBRANE,
  SEPARATING_RECIPES,
  STACKING_RECIPES,
  WESTERN_RECORD_FIELDS,
  WESTERN_STEPS,
} from './western-defaults';

interface WesternBradfordSource {
  bradfordId: string;
  sampleIndex: number;
  assayTitle?: string;
  sampleName?: string;
  importedConcUgPerUl?: number | null;
  flags?: SampleFlag[];
  warnings?: string[];
}

export interface WesternData {
  gel: {
    separatingPct: 5 | 8 | 10 | 12 | 15;
    separatingScale: 5 | 10;
    stackingScale: 5 | 7.5 | 10;
    batches: number;
    temedMultiplier: number;
  };
  loading: { proteinUg: number; finalUl: number; sampleBufferX: number };
  samples: { id: string; name: string; concUgPerUl: number | null; source: WesternBradfordSource | null }[];
  wells: number;
  lanes: string[];
  // Keep the original lane strings for old records and exports; null marks a literal label.
  laneSampleIds: (string | null)[];
  lanesEdited: boolean;
  membranes: number;
  antibodies: {
    id: string;
    kind: 'primary' | 'secondary';
    target: string;
    product: string;
    dilutionN: number;
    diluent: string;
    totalUl: number;
    start: string | null;
    end: string | null;
  }[];
  steps: Record<string, { done: boolean; doneAt: string | null; note: string }>;
  record: Record<string, string>;
  notes: string;
}
export interface WesternRunMeta {
  id: string;
  title: string;
  performed_at: string;
  status: 'planned' | 'in_progress' | 'done';
  protocol_id: string | null;
  created_at: string;
  updated_at: string;
}
export interface WesternRunView {
  run: WesternRunMeta;
  data: WesternData;
}
export interface GelRow {
  reagent: string;
  originalUl: number;
  fieldUl: number;
}
export function gelRecipe(
  o:
    | { kind: 'separating'; pct: 5 | 8 | 10 | 12 | 15; scaleMl: 5 | 10; batches: number; temedMultiplier: number }
    | { kind: 'stacking'; scaleMl: 5 | 7.5 | 10; batches: number; temedMultiplier: number },
) {
  if (!Number.isInteger(o.batches) || o.batches < 1 || o.batches > 10 || !Number.isFinite(o.temedMultiplier) || o.temedMultiplier <= 0)
    throw new Error('겔 배합 조건이 올바르지 않습니다');
  const recipe = o.kind === 'separating' ? SEPARATING_RECIPES[o.scaleMl]?.[o.pct] : STACKING_RECIPES[o.scaleMl];
  if (!recipe) throw new Error('겔 조성표를 찾을 수 없습니다');
  const rows: GelRow[] = Object.entries(recipe).map(([reagent, n]) => ({
    reagent,
    originalUl: n * o.batches,
    fieldUl: n * o.batches * (reagent === 'TEMED' ? o.temedMultiplier : 1),
  }));
  return { rows, totalOriginalUl: rows.reduce((s, r) => s + r.originalUl, 0), totalFieldUl: rows.reduce((s, r) => s + r.fieldUl, 0) };
}
export function validateWesternLoading(raw: unknown): WesternData['loading'] {
  const l = object(raw);
  if (
    typeof l.proteinUg !== 'number' ||
    !Number.isFinite(l.proteinUg) ||
    l.proteinUg <= 0 ||
    typeof l.finalUl !== 'number' ||
    !Number.isFinite(l.finalUl) ||
    l.finalUl <= 0 ||
    typeof l.sampleBufferX !== 'number' ||
    !Number.isFinite(l.sampleBufferX) ||
    l.sampleBufferX <= 1
  )
    throw new Error('목표 단백질량과 최종 부피는 양수, sample buffer 배수는 1보다 큰 유한수여야 합니다');
  return { proteinUg: l.proteinUg, finalUl: l.finalUl, sampleBufferX: l.sampleBufferX };
}
export function loadingPlan(concUgPerUl: number | null, l: WesternData['loading']) {
  if (concUgPerUl === null || !Number.isFinite(concUgPerUl) || concUgPerUl <= 0) return null;
  const bufferUl = l.finalUl / l.sampleBufferX,
    room = l.finalUl - bufferUl,
    sampleUl = l.proteinUg / concUgPerUl;
  return { sampleUl, diluentUl: room - sampleUl, bufferUl, finalUl: l.finalUl, ok: sampleUl <= room, minConc: l.proteinUg / room };
}
export function antibodyMix(dilutionN: number, totalUl: number) {
  return { antibodyUl: totalUl / dilutionN, diluentUl: totalUl - totalUl / dilutionN };
}
export function eclMix(membranes: number) {
  const ecl1 = ECL_PER_MEMBRANE.ecl1 * membranes,
    ecl2 = ECL_PER_MEMBRANE.ecl2 * membranes,
    tbst = ECL_PER_MEMBRANE.tbst * membranes;
  return { ecl1, ecl2, tbst, total: ecl1 + ecl2 + tbst };
}
export const WESTERN_WELLS = [10, 12, 15] as const;
export const WESTERN_DEFAULT_WELLS = WESTERN_WELLS[0];
export const WESTERN_MAX_SAMPLES = 30;
export const WESTERN_MAX_ANTIBODIES = 20;
export const WESTERN_EMPTY_LANE = '(빈 칸)';

// The existing default layout includes two blank labels and two Ladder labels.
export const westernDefaultLaneCapacity = (wells: number) => wells - 4;

export function defaultLanes(sampleNames: string[], wells: number = WESTERN_DEFAULT_WELLS): string[] {
  const lanes = Array<string>(wells).fill(WESTERN_EMPTY_LANE);
  const placed = Math.min(sampleNames.length, westernDefaultLaneCapacity(wells));
  lanes[1] = 'Ladder';
  for (let i = 0; i < placed; i++) lanes[i + 2] = sampleNames[i];
  lanes[placed + 2] = 'Ladder';
  return lanes;
}

export function setDefaultWesternLanes(data: WesternData, wells = data.wells) {
  data.wells = wells;
  const placed = data.samples.slice(0, westernDefaultLaneCapacity(wells));
  data.lanes = defaultLanes(placed.map((sample) => sample.name), wells);
  data.laneSampleIds = data.lanes.map((_, i) => placed[i - 2]?.id ?? null);
  data.lanesEdited = false;
}

export function hasManualWesternLanes(data: WesternData): boolean {
  if (data.lanesEdited) return true;
  // A new sample may not have been placed yet. Compare only the placed samples in sample order.
  const placed = new Set(data.laneSampleIds);
  const samples = data.samples.filter((sample) => placed.has(sample.id));
  const expected = defaultLanes(samples.map((sample) => sample.name), data.wells);
  return data.lanes.length !== expected.length ||
    data.lanes.some((label, i) => label !== expected[i] || data.laneSampleIds[i] !== (samples[i - 2]?.id ?? null));
}

export function westernLaneMap(data: WesternData) {
  const { lanes, laneSampleIds, wells } = data;
  const visible = lanes.length === wells
    ? lanes
    : Array.from({ length: wells }, (_, i) => lanes[i] ?? WESTERN_EMPTY_LANE);
  const overflow = lanes.length > wells ? lanes.slice(wells) : [];
  const linked = new Set(overflow.length ? laneSampleIds.slice(0, wells) : laneSampleIds);
  return { visible, overflow, unassigned: data.samples.filter((sample) => !linked.has(sample.id)) };
}

export function canResizeWesternLanes(data: WesternData, wells: number): boolean {
  return wells >= data.wells || !data.lanes.some((label, i) =>
    i >= wells && (data.laneSampleIds[i] !== null || (label.trim() !== '' && label.trim() !== WESTERN_EMPTY_LANE))
  );
}

export function resizeWesternLanes(data: WesternData, wells: number) {
  if (!canResizeWesternLanes(data, wells)) return;
  if (wells < data.wells && data.lanes.length > wells) {
    data.lanes.length = wells;
    data.laneSampleIds.length = wells;
  }
  while (data.lanes.length < wells) {
    data.lanes.push(WESTERN_EMPTY_LANE);
    data.laneSampleIds.push(null);
  }
  data.wells = wells;
}

export type RemovedWesternRow = { position: number } & (
  | { kind: 'sample'; row: WesternData['samples'][number]; lanes: { index: number; label: string }[] }
  | { kind: 'antibody'; row: WesternData['antibodies'][number] }
);

export function removeWesternRow(data: WesternData, kind: RemovedWesternRow['kind'], id: string, order: Map<string, number>): RemovedWesternRow | undefined {
  const rows = kind === 'sample' ? data.samples : data.antibodies;
  const index = rows.findIndex((row) => row.id === id);
  if (index === -1) return;
  // New rows append; keeping the deleted rows' ordinals lets any of them be restored first.
  for (const row of rows) if (!order.has(row.id)) order.set(row.id, order.size);
  const position = order.get(id)!;
  if (kind === 'antibody') {
    const [row] = data.antibodies.splice(index, 1);
    return { position, kind, row };
  }
  const [row] = data.samples.splice(index, 1);
  const lanes: { index: number; label: string }[] = [];
  data.laneSampleIds.forEach((sampleId, i) => {
    if (sampleId !== id) return;
    lanes.push({ index: i, label: data.lanes[i] });
    data.laneSampleIds[i] = null;
    data.lanes[i] = WESTERN_EMPTY_LANE;
  });
  return { position, kind, row, lanes };
}

export function restoreWesternRow(data: WesternData, removed: RemovedWesternRow, order: ReadonlyMap<string, number>, laneUnchanged: (i: number) => boolean): number {
  const rows = removed.kind === 'sample' ? data.samples : data.antibodies;
  const after = rows.findIndex((row) => (order.get(row.id) ?? Infinity) > removed.position);
  const index = after === -1 ? rows.length : after;
  if (removed.kind === 'antibody') {
    data.antibodies.splice(index, 0, removed.row);
    return 0;
  }
  data.samples.splice(index, 0, removed.row);
  let skipped = 0;
  for (const lane of removed.lanes) {
    if (data.lanes[lane.index] !== WESTERN_EMPTY_LANE || data.laneSampleIds[lane.index] !== null || !laneUnchanged(lane.index)) {
      skipped++;
      continue;
    }
    data.lanes[lane.index] = lane.label;
    data.laneSampleIds[lane.index] = removed.row.id;
  }
  return skipped;
}

export function westernLocalCalendarDate(now: Date): string {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

export function renameWesternSample(data: WesternData, index: number, name: string) {
  const sample = data.samples[index];
  sample.name = name;
  data.laneSampleIds.forEach((sampleId, i) => {
    if (sampleId === sample.id) data.lanes[i] = name;
  });
}

function readLaneSampleIds(raw: unknown, lanes: string[], samples: WesternData['samples']): WesternData['laneSampleIds'] {
  if (raw !== undefined) {
    if (!Array.isArray(raw) || raw.length !== lanes.length) throw new Error('레인 연결 정보가 올바르지 않습니다');
    const ids = new Set(samples.map((sample) => sample.id));
    return raw.map((id) => id === null || !ids.has(text(id, 120)) ? null : id);
  }
  const unique = new Map<string, string | null>();
  for (const sample of samples) {
    if (sample.name.trim() && !['(빈 칸)', 'Ladder'].includes(sample.name.trim()))
      unique.set(sample.name, unique.has(sample.name) ? null : sample.id);
  }
  return lanes.map((label) => unique.get(label) ?? null);
}
export function createWesternData(): WesternData {
  return {
    gel: { separatingPct: 10, separatingScale: 10, stackingScale: 5, batches: 1, temedMultiplier: DEFAULT_TEMED_MULTIPLIER },
    loading: { ...DEFAULT_LOADING },
    samples: [],
    wells: WESTERN_DEFAULT_WELLS,
    lanes: defaultLanes([]),
    laneSampleIds: Array(WESTERN_DEFAULT_WELLS).fill(null),
    lanesEdited: false,
    membranes: 1,
    antibodies: [],
    steps: Object.fromEntries(WESTERN_STEPS.map((s) => [s.id, { done: false, doneAt: null, note: '' }])),
    record: {},
    notes: '',
  };
}
function object(v: unknown): Record<string, unknown> {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('실험 데이터 형식이 올바르지 않습니다');
  return v as Record<string, unknown>;
}
function text(v: unknown, max = 5000): string {
  if (typeof v !== 'string' || v.length > max) throw new Error('문자열 입력이 올바르지 않습니다');
  return v;
}
function num(v: unknown, min: number, max: number, integer = false): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v)))
    throw new Error('수치 입력 범위를 확인하세요');
  return v;
}
function date(v: unknown): string | null {
  if (v === null) return null;
  const s = text(v, 80);
  if (!Number.isFinite(Date.parse(s))) throw new Error('시각 입력이 올바르지 않습니다');
  return s;
}

export const WESTERN_UNKNOWN_BRADFORD_CONCENTRATION = 'Western에서 기록할 수 없는 원액 농도입니다. 농도 미정으로 가져옵니다.';
export function westernImportedConcentration(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 1e9 ? value : null;
}

const bradfordFlags: Record<SampleFlag, true> = { above_range: true, below_range: true, high_cv: true, no_root: true, no_data: true };
function readBradfordSource(raw: unknown): WesternBradfordSource | null {
  if (raw === null) return null;
  const source = object(raw);
  return {
    bradfordId: text(source.bradfordId, 120),
    sampleIndex: num(source.sampleIndex, 0, 95, true),
    ...(source.assayTitle !== undefined && { assayTitle: text(source.assayTitle, 200) }),
    ...(source.sampleName !== undefined && { sampleName: text(source.sampleName, 200) }),
    ...(source.importedConcUgPerUl !== undefined && {
      importedConcUgPerUl: source.importedConcUgPerUl === null ? null : num(source.importedConcUgPerUl, 0, 1e9),
    }),
    ...(Array.isArray(source.flags) && {
      flags: source.flags.filter((flag): flag is SampleFlag => typeof flag === 'string' && Object.hasOwn(bradfordFlags, flag)),
    }),
    ...(Array.isArray(source.warnings) && { warnings: source.warnings.map((warning) => text(warning)) }),
  };
}
export function validateWesternData(raw: unknown): WesternData {
  const r = object(raw),
    g = object(r.gel);
  if (
    ![5, 8, 10, 12, 15].includes(Number(g.separatingPct)) ||
    ![5, 10].includes(Number(g.separatingScale)) ||
    ![5, 7.5, 10].includes(Number(g.stackingScale))
  )
    throw new Error('겔 조건이 올바르지 않습니다');
  if (
    !Array.isArray(r.samples) ||
    r.samples.length > WESTERN_MAX_SAMPLES ||
    !Array.isArray(r.antibodies) ||
    r.antibodies.length > WESTERN_MAX_ANTIBODIES ||
    !WESTERN_WELLS.some((wells) => r.wells === wells)
  )
    throw new Error('시료·항체·웰 개수를 확인하세요');
  if (!Array.isArray(r.lanes) || r.lanes.length > 34) throw new Error('레인 정보가 올바르지 않습니다');
  const steps = object(r.steps),
    record = object(r.record);
  const result: WesternData = {
    gel: {
      separatingPct: num(g.separatingPct, 5, 15) as WesternData['gel']['separatingPct'],
      separatingScale: num(g.separatingScale, 5, 10) as 5 | 10,
      stackingScale: num(g.stackingScale, 5, 10) as 5 | 7.5 | 10,
      batches: num(g.batches, 1, 10, true),
      temedMultiplier: num(g.temedMultiplier, 0.01, 100),
    },
    loading: validateWesternLoading(r.loading),
    samples: r.samples.map((v) => {
      const s = object(v);
      return {
        id: text(s.id, 120),
        name: text(s.name, 200),
        concUgPerUl: s.concUgPerUl === null ? null : num(s.concUgPerUl, 0, 1e9),
        source: readBradfordSource(s.source),
      };
    }),
    wells: num(r.wells, 10, 15, true),
    lanes: r.lanes.map((v) => text(v, 200)),
    laneSampleIds: [],
    lanesEdited: r.lanesEdited === true,
    membranes: num(r.membranes, 1, 100, true),
    antibodies: r.antibodies.map((v) => {
      const a = object(v);
      if (a.kind !== 'primary' && a.kind !== 'secondary') throw new Error('항체 종류가 올바르지 않습니다');
      return {
        id: text(a.id, 120),
        kind: a.kind,
        target: text(a.target, 200),
        product: text(a.product, 200),
        dilutionN: num(a.dilutionN, 1, 100000),
        diluent: text(a.diluent, 200),
        totalUl: num(a.totalUl, 1, 50000),
        start: date(a.start),
        end: date(a.end),
      };
    }),
    steps: Object.fromEntries(
      WESTERN_STEPS.map((s) => {
        const v = steps[s.id] === undefined ? { done: false, doneAt: null, note: '' } : object(steps[s.id]);
        if (typeof v.done !== 'boolean') throw new Error('단계 완료 값이 올바르지 않습니다');
        return [s.id, { done: v.done, doneAt: date(v.doneAt), note: text(v.note) }];
      }),
    ),
    record: Object.fromEntries(WESTERN_RECORD_FIELDS.filter((f) => record[f.key] !== undefined).map((f) => [
      f.key, text(record[f.key], f.key === 'r07' || f.key === 'r08' ? 50_000 : 5000),
    ])),
    notes: text(r.notes, 50000),
  };
  result.laneSampleIds = readLaneSampleIds(r.laneSampleIds, result.lanes, result.samples);
  return result;
}
export function westernAutoRecord(d: WesternData, { visible, overflow, unassigned } = westernLaneMap(d)): Record<string, string> {
  const antibody = (kind: 'primary' | 'secondary') =>
    d.antibodies
      .filter((a) => a.kind === kind)
      .map((a) => `${a.target} / ${a.product} / 1:${a.dilutionN} / ${a.totalUl} µL / ${a.start ?? '미정'}–${a.end ?? '미정'}`)
      .join('\n');
  const e = eclMix(d.membranes);
  return {
    r03: `separating gel ${d.gel.separatingPct}%`,
    r07: d.samples.map((s) => `${s.name}: ${s.concUgPerUl ?? '미정'} µg/µL`).join('\n'),
    r08: d.samples
      .map((s) => {
        const p = loadingPlan(s.concUgPerUl, d.loading);
        return `${s.name}: ${p ? (p.ok ? `${p.sampleUl.toFixed(1)} / ${p.diluentUl.toFixed(1)} / ${p.bufferUl.toFixed(1)} µL` : '농축 또는 로딩 조건 조정 필요') : '농도 미정'}`;
      })
      .join('\n'),
    r09: `${d.loading.proteinUg} µg / ${d.loading.finalUl} µL / ${d.loading.sampleBufferX}X sample buffer ${(d.loading.finalUl / d.loading.sampleBufferX).toFixed(1)} µL → 최종 1X`,
    r12: [
      visible.map((s, i) => `${i + 1}: ${s}`).join(', '),
      overflow.length ? `선택한 ${d.wells}웰 밖에 보존된 기존 기록: ${overflow.map((s, i) => `${d.wells + i + 1}: ${s}`).join(', ')}` : '',
      unassigned.length ? `미배치 시료: ${unassigned.map((s) => s.name || '(이름 없음)').join(', ')}` : '',
    ].filter(Boolean).join('\n'),
    r17: antibody('primary'),
    r19: antibody('secondary'),
    r20: `용액 1 ${e.ecl1} µL + 용액 2 ${e.ecl2} µL + TBST ${e.tbst} µL / 총 ${e.total} µL`,
  };
}
export function westernMarkdown({ run, data: d }: WesternRunView): string {
  const cell = (v: unknown) =>
    String(v ?? '미정')
      .replace(/\|/g, '\\|')
      .replace(/\n/g, '<br>');
  const table = (headers: string[], rows: unknown[][]) =>
    `| ${headers.join(' | ')} |\n| ${headers.map(() => '---').join(' | ')} |\n${rows.map((r) => `| ${r.map(cell).join(' | ')} |`).join('\n')}`;
  const sep = gelRecipe({
    kind: 'separating',
    pct: d.gel.separatingPct,
    scaleMl: d.gel.separatingScale,
    batches: d.gel.batches,
    temedMultiplier: d.gel.temedMultiplier,
  });
  const stack = gelRecipe({
    kind: 'stacking',
    scaleMl: d.gel.stackingScale,
    batches: d.gel.batches,
    temedMultiplier: d.gel.temedMultiplier,
  });
  const layout = westernLaneMap(d);
  const auto = westernAutoRecord(d, layout);
  const { visible, overflow, unassigned } = layout;
  return [
    `# ${run.title}`,
    `실험일: ${run.performed_at.slice(0, 10)}\n상태: ${{ planned: '계획', in_progress: '진행 중', done: '완료' }[run.status]}`,
    ...[sep, stack].map(
      (g, i) =>
        `## ${i ? 'Stacking' : 'Separating'} gel\n${table(
          ['시약', '원문 µL', '현장 µL'],
          g.rows.map((r) => [r.reagent, r.originalUl, r.fieldUl]),
        )}`,
    ),
    `## 로딩표\n${table(
      ['시료', '원액 µg/µL', '단백질 µL', 'PRO-PREP µL', 'Buffer µL', '합계 µL'],
      d.samples.map((s) => {
        const p = loadingPlan(s.concUgPerUl, d.loading);
        return [
          s.name,
          s.concUgPerUl,
          p?.ok ? p.sampleUl.toFixed(1) : '조정 필요',
          p?.ok ? p.diluentUl.toFixed(1) : '—',
          p?.ok ? p.bufferUl.toFixed(1) : '—',
          p?.ok ? p.finalUl : '—',
        ];
      }),
    )}`,
    `## 레인 배치 (${d.wells}웰)\n${visible.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
    ...(d.lanes.length < d.wells ? [`기존 기록에는 ${d.lanes.length}개 레인만 저장되어 있습니다. 나머지는 빈 칸으로 표시합니다.`] : []),
    ...(overflow.length ? [
      `### 웰 수를 초과한 기존 기록\n저장된 ${d.lanes.length}개 레인 중 선택한 ${d.wells}웰 밖의 기록입니다.\n${overflow.map((s, i) => `${d.wells + i + 1}. ${s}`).join('\n')}`,
    ] : []),
    ...(unassigned.length ? [`### 미배치 시료 (${unassigned.length}개)\n${unassigned.map((s) => `- ${s.name || '(이름 없음)'}`).join('\n')}`] : []),
    `## 항체\n${table(
      ['종류', '표적', '제품', '희석비', '희석액', '총 µL', '시작', '종료'],
      d.antibodies.map((a) => [
        a.kind === 'primary' ? '1차' : '2차',
        a.target,
        a.product,
        `1:${a.dilutionN}`,
        a.diluent,
        a.totalUl,
        a.start,
        a.end,
      ]),
    )}`,
    `## ECL\n${auto.r20}`,
    `## 체크리스트\n${WESTERN_STEPS.map((s) => {
      const v = d.steps[s.id];
      return `- [${v?.done ? 'x' : ' '}] ${s.id} ${s.title} (${v?.doneAt ?? '미완료'}) ${v?.note ?? ''}`;
    }).join('\n')}`,
    `## 실험 기록란\n${WESTERN_RECORD_FIELDS.map((f) => `### ${f.key} ${f.label}\n${d.record[f.key] || auto[f.key] || ''}`).join('\n\n')}`,
    `## 메모\n${d.notes}`,
  ].join('\n\n');
}
