import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { Ban, Eraser, FileSpreadsheet, PencilLine, Plus, RotateCcw, Upload } from 'lucide-react';
import { applyPlate, emptyPlate, type BradfordData, type BradfordPlate, type PlateMapping } from '../../shared/bradford';
import { api } from '../api';
import { btnCls, inputCls, primaryBtnCls, smallIconBtnCls } from './Dialog';
import { DraftNumber } from './DraftNumber';
import { movePlateFocus, plateColumns, plateRows } from './bradford-workspace';
import { concentrationText } from './concentration-text';

interface Grid {
  id: string;
  sheet: string;
  origin: string;
  values: (number | null)[];
  wavelengthNm: number | null;
  warnings: string[];
}
interface Props {
  data: BradfordData;
  onChange(data: BradfordData): void;
}
type Kind = 'standard' | 'sample';
type Tool = { kind: Kind; index: number } | { kind: 'erase' } | { kind: 'exclude' };

const MAX_FILE_BYTES = 10 * 1024 * 1024;
const SAMPLE_HUES = ['#0f9d8a', '#c77d0a', '#7c5cf0', '#d6457f', '#3f9b3f', '#e0662b', '#2aa4d8', '#8a6d3b'];
/** One hue per sample, shared by its wells, its table row and its marker on the curve. */
export const sampleHue = (index: number) => SAMPLE_HUES[index % SAMPLE_HUES.length];
const position = (i: number) => `${plateRows[Math.floor(i / plateColumns)]}${i % plateColumns + 1}`;
const numericCount = (values: (number | null)[]) => values.filter((v) => v !== null).length;

/** Each well measured for one standard or sample, in plate order. */
export function plateWells(data: BradfordData, kind: Kind, index: number) {
  const plate = data.plate;
  if (!plate) return [];
  return plate.mappings.flatMap((m, i) =>
    m?.kind === kind && m.index === index ? [{ position: position(i), value: plate.values[i], excluded: plate.excluded[i] }] : [],
  );
}

/** Standards deepen with concentration; samples take one hue each. */
function wellColors(data: BradfordData, mapping: NonNullable<PlateMapping>): CSSProperties {
  if (mapping.kind === 'sample') {
    const hue = sampleHue(mapping.index);
    return {
      '--well-fill': `color-mix(in srgb, ${hue} 22%, transparent)`,
      '--well-edge': `color-mix(in srgb, ${hue} 62%, transparent)`,
    } as CSSProperties;
  }
  const conc = data.standards[mapping.index]?.conc ?? 0;
  const rank = data.standards.filter((s) => s.conc < conc).length;
  const strength = 10 + (data.standards.length > 1 ? rank / (data.standards.length - 1) : 1) * 42;
  return {
    '--well-fill': `color-mix(in srgb, var(--pr-accent) ${strength.toFixed(0)}%, transparent)`,
    '--well-edge': `color-mix(in srgb, var(--pr-accent) ${Math.min(strength + 34, 92).toFixed(0)}%, transparent)`,
  } as CSSProperties;
}

/** Step 1: where the absorbances come from. A workbook upload fills the plate at once. */
export function BradfordMeasure({ data, onChange }: Props) {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [imported, setImported] = useState<{ filename: string; grids: Grid[]; gridId: string } | null>(null);
  const currentData = useRef(data);
  useLayoutEffect(() => { currentData.current = data; }, [data]);
  const plate = data.plate;
  const filled = plate ? numericCount(plate.values) : 0;
  const grid = imported?.grids.find((g) => g.id === imported.gridId);

  function applyGrid(filename: string, next: Grid) {
    const current = currentData.current;
    onChange({
      ...current,
      wavelengthNm: next.wavelengthNm ?? current.wavelengthNm,
      plate: {
        ...(current.plate ?? emptyPlate()),
        values: next.values,
        filename,
        sheet: `${next.sheet} · ${next.origin}`,
        wavelengthNm: next.wavelengthNm,
      },
    });
  }
  function hasManualReadings(current: BradfordData) {
    if (current.plate) return false;
    const measured = (row: BradfordData['standards'][number] | BradfordData['samples'][number]) => row.reps.some((r) => r.abs !== null);
    return current.standards.some(measured) || current.samples.some(measured);
  }
  async function upload(file: File) {
    setBusy(true);
    setError('');
    try {
      if (file.size > MAX_FILE_BYTES) throw new Error('엑셀 파일은 10 MB 이하여야 합니다');
      const body = new FormData();
      body.append('file', file);
      const response = await api<{ filename: string; grids: Grid[] }>('/api/bradford/import-workbook', { method: 'POST', body });
      if (!response.grids.length) throw new Error('8행 × 12열 측정값 표를 찾지 못했습니다');
      // The fullest table is the reading; the others stay one select away.
      const best = response.grids.reduce((a, b) => (numericCount(b.values) > numericCount(a.values) ? b : a));
      const current = currentData.current;
      if (hasManualReadings(current) && !window.confirm('직접 입력한 반복값 대신 파일의 well 측정값을 사용합니다. 계속할까요?')) return;
      if (current.plate?.values.some((value) => value !== null) && !window.confirm('기존 측정값을 새 파일 값으로 바꿀까요? well 배정은 그대로 둡니다.')) return;
      applyGrid(response.filename, best);
      setImported({ ...response, gridId: best.id });
    } catch (e) {
      setError(e instanceof Error ? e.message : '파일을 읽지 못했습니다');
    } finally {
      setBusy(false);
    }
  }
  function setMode(next: 'plate' | 'manual') {
    if (next === 'plate' && !plate) {
      if (hasManualReadings(data) && !window.confirm('플레이트 모드에서는 직접 입력한 반복값 대신 well 측정값을 사용합니다. 시작할까요?')) return;
      onChange({ ...data, plate: emptyPlate() });
    }
    if (next === 'manual' && plate) {
      if (!window.confirm('플레이트 연결을 해제하고 현재 값을 반복값으로 옮겨 직접 편집할까요?')) return;
      const manual = applyPlate(data);
      delete manual.plate;
      setImported(null);
      onChange(manual);
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="pr-seg" role="group" aria-label="측정값 입력 방식">
          <button aria-pressed={!!plate} onClick={() => setMode('plate')}>
            96-well 플레이트
          </button>
          <button aria-pressed={!plate} onClick={() => setMode('manual')}>
            직접 입력
          </button>
        </div>
        <label className={`${filled ? btnCls : primaryBtnCls} cursor-pointer`}>
          <Upload size={14} aria-hidden />
          {busy ? '파일 읽는 중…' : filled ? '다른 파일로 교체' : '엑셀 파일 올리기'}
          <input
            className="sr-only"
            type="file"
            accept=".xlsx,.xlsm"
            disabled={busy}
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) void upload(file);
            }}
          />
        </label>
        {imported && imported.grids.length > 1 && (
          <label className="flex items-center gap-2 text-[12.5px] text-fg-muted">
            표
            <select
              className={`${inputCls} w-56`}
              value={imported.gridId}
              onChange={(e) => {
                const next = imported.grids.find((g) => g.id === e.target.value);
                if (!next) return;
                applyGrid(imported.filename, next);
                setImported({ ...imported, gridId: next.id });
              }}
            >
              {imported.grids.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.sheet} · {g.origin} ({numericCount(g.values)}칸)
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="ml-auto flex items-center gap-2 text-[12.5px] text-fg-muted">
          파장
          <DraftNumber
            aria-label="파장"
            step="any"
            className={`${inputCls} w-[72px]`}
            value={data.wavelengthNm}
            validate={(value) => value !== null && value > 0 ? undefined : '0보다 큰 값을 입력하세요'}
            onCommit={(value) => {
              if (value !== null) onChange({ ...data, wavelengthNm: value });
            }}
          />
          nm
        </label>
      </div>
      {error && (
        <p role="alert" className="text-[12.5px] text-danger">
          {error}
        </p>
      )}
      {plate?.filename ? (
        <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-fg-muted">
          <FileSpreadsheet size={14} className="shrink-0" aria-hidden />
          <span className="font-medium text-fg">{plate.filename}</span>
          <span>{plate.sheet}</span>
          <span className="tabular-nums">
            {filled}/96칸 · {plate.wavelengthNm ?? '파장 미확인'}
            {plate.wavelengthNm ? ' nm' : ''}
          </span>
        </p>
      ) : (
        <p className="text-[12.5px] leading-relaxed text-fg-muted">
          {plate
            ? '플레이트 리더에서 내보낸 .xlsx · .xlsm 파일을 올리면 96개 값이 바로 들어갑니다. 파일의 매크로는 실행하지 않습니다.'
            : '아래 표준·시료 표에 반복 흡광도를 직접 입력합니다. 엑셀 파일을 올리면 플레이트 방식으로 바뀝니다.'}
        </p>
      )}
      {grid && grid.warnings.length > 0 && (
        <details className="text-[12.5px]">
          <summary className="cursor-pointer text-warning">값이 없거나 숫자가 아닌 칸 {grid.warnings.length}개 (0으로 바꾸지 않음)</summary>
          <ul className="mt-1 space-y-0.5 text-fg-muted">
            {grid.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Step 2: pick a standard or sample, then click or drag across the wells that hold it. */
export function BradfordPlateMap({ data, onChange }: Props) {
  const plate = data.plate ?? emptyPlate();
  const [tool, setTool] = useState<Tool>({ kind: 'standard', index: 0 });
  const [editing, setEditing] = useState(false);
  const [focusIndex, setFocusIndex] = useState(0);
  const [error, setError] = useState('');
  const [undo, setUndo] = useState<Pick<BradfordPlate, 'mappings' | 'excluded'> | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const focusAfterModeChange = useRef(false);
  const stroke = useRef<{ pointerId: number; plate: BradfordPlate; changed: boolean; exclude?: boolean } | null>(null);

  useEffect(() => {
    const end = (event: PointerEvent) => {
      if (stroke.current?.pointerId === event.pointerId) stroke.current = null;
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    return () => {
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
    };
  }, []);

  function focusWell(index: number) {
    grid.current?.querySelector<HTMLElement>(`[data-well-index="${index}"]`)?.focus();
  }
  useLayoutEffect(() => {
    if (!focusAfterModeChange.current) return;
    focusAfterModeChange.current = false;
    focusWell(focusIndex);
  }, [editing, focusIndex]);

  function commit(next: BradfordData) {
    try {
      onChange(next);
      setError('');
      return true;
    } catch (cause) {
      stroke.current = null;
      setError(cause instanceof Error ? cause.message : '배정을 적용하지 못했습니다');
      return false;
    }
  }

  function paint(index: number, brush: Tool, drag = stroke.current) {
    const current = drag?.plate ?? plate;
    let next: BradfordPlate;
    if (brush.kind === 'exclude') {
      const target = drag?.exclude ?? !current.excluded[index];
      if (drag) drag.exclude = target;
      if (current.excluded[index] === target) return;
      const excluded = current.excluded.slice();
      excluded[index] = target;
      next = { ...current, excluded };
    } else {
      const mapping: PlateMapping = brush.kind === 'erase' ? null : { kind: brush.kind, index: brush.index };
      const old = current.mappings[index];
      if (old?.kind === mapping?.kind && old?.index === mapping?.index) return;
      const mappings = current.mappings.slice();
      mappings[index] = mapping;
      next = { ...current, mappings };
    }
    if (!commit({ ...data, plate: next })) return;
    if (!drag?.changed) setUndo({ mappings: current.mappings, excluded: current.excluded });
    if (drag) {
      drag.changed = true;
      drag.plate = next;
    }
  }

  function changeMode(next: boolean) {
    const invalid = !next && grid.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
    if (invalid) {
      setError('표시된 측정값을 고친 후 수정을 끝내세요');
      invalid.focus();
      return;
    }
    setError('');
    focusAfterModeChange.current = true;
    setEditing(next);
  }

  function onGridKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return;
    if (!editing && event.key === 'F2') {
      event.preventDefault();
      changeMode(true);
      return;
    }
    if ((editing && !event.altKey) || event.metaKey || event.ctrlKey || event.shiftKey) return;
    const next = movePlateFocus(focusIndex, event.key);
    if (next === undefined) return;
    event.preventDefault();
    if (next !== focusIndex) focusWell(next);
  }

  const toolKey = 'index' in tool ? `${tool.kind}:${tool.index}` : tool.kind;
  const wellCounts = new Map<string, number>();
  for (const m of plate.mappings) if (m) wellCounts.set(`${m.kind}:${m.index}`, (wellCounts.get(`${m.kind}:${m.index}`) ?? 0) + 1);
  const numbers = plate.values.filter((v): v is number => v !== null);
  const low = Math.min(...numbers);
  const span = Math.max(...numbers) - low;

  return (
    <div className="space-y-3">
      <div className="bf-map">
        <div className="bf-palette" role="group" aria-label="배정할 항목">
          <div className="bf-palette-scroll">
            <p className="bf-palette-label">표준 (µg/mL)</p>
            {data.standards.map((s, i) => (
              <button key={i} className="bf-tool" aria-pressed={toolKey === `standard:${i}`} onClick={() => setTool({ kind: 'standard', index: i })}>
                <span className="bf-swatch" style={wellColors(data, { kind: 'standard', index: i })} />
                <span>{concentrationText(s.conc)}</span>
                <span className="bf-tool-count">{wellCounts.get(`standard:${i}`)}</span>
              </button>
            ))}
            <p className="bf-palette-label">
              시료
              <button
                className={smallIconBtnCls}
                style={{ width: 20, height: 20 }}
                aria-label="시료 추가"
                title="시료 추가"
                disabled={data.samples.length >= 96}
                onClick={() => {
                  if (commit({ ...data, samples: [...data.samples, { name: `시료 ${data.samples.length + 1}`, dilution: 1, cultureId: null, reps: [] }] })) {
                    setTool({ kind: 'sample', index: data.samples.length });
                  }
                }}
              >
                <Plus size={13} aria-hidden />
              </button>
            </p>
            {data.samples.map((s, i) => (
              <button key={i} className="bf-tool" aria-pressed={toolKey === `sample:${i}`} onClick={() => setTool({ kind: 'sample', index: i })}>
                <span className="bf-swatch" style={wellColors(data, { kind: 'sample', index: i })} />
                <span>{s.name || `시료 ${i + 1}`}</span>
                <span className="bf-tool-count">{wellCounts.get(`sample:${i}`)}</span>
              </button>
            ))}
            {!data.samples.length && <p className="px-2 pb-2 text-[12px] leading-relaxed text-fg-dim">+ 를 눌러 시료를 만들고 well을 칠하세요.</p>}
          </div>
          <div className="bf-palette-foot">
            <button className="bf-tool" aria-pressed={tool.kind === 'erase'} title="측정값은 유지하고 배정만 해제" onClick={() => setTool({ kind: 'erase' })}>
              <Eraser size={13} aria-hidden /> 배정 해제
            </button>
            <button className="bf-tool" aria-pressed={tool.kind === 'exclude'} title="계산에서 빼거나 다시 넣기" onClick={() => setTool({ kind: 'exclude' })}>
              <Ban size={13} aria-hidden /> 계산 제외
            </button>
          </div>
        </div>
        <div className="min-w-0">
          {editing && (
            <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-fg-muted" role="group" aria-label="수정할 측정값 위치">
              <label className="flex items-center gap-1">
                행
                <select className={`${inputCls} w-14`} value={Math.floor(focusIndex / plateColumns)} onChange={(e) => {
                  setFocusIndex(Number(e.target.value) * plateColumns + focusIndex % plateColumns);
                }}>
                  {Array.from(plateRows, (row, i) => <option key={row} value={i}>{row}</option>)}
                </select>
              </label>
              <label className="flex items-center gap-1">
                열
                <select className={`${inputCls} w-14`} value={focusIndex % plateColumns} onChange={(e) => {
                  setFocusIndex(Math.floor(focusIndex / plateColumns) * plateColumns + Number(e.target.value));
                }}>
                  {Array.from({ length: plateColumns }, (_, i) => <option key={i} value={i}>{i + 1}</option>)}
                </select>
              </label>
              <button className={btnCls} onClick={() => focusWell(focusIndex)}>{position(focusIndex)} 측정값 선택</button>
            </div>
          )}
          <div className="overflow-x-auto pb-1">
            <div
              ref={grid}
              className="bf-plate"
              role="grid"
              aria-label="96-well 플레이트"
              aria-describedby="bf-plate-keys"
              onKeyDown={onGridKeyDown}
              onPointerMove={(e) => {
                if (e.pointerType === 'mouse' || stroke.current?.pointerId !== e.pointerId) return;
                const well = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-well-index]');
                if (well && grid.current?.contains(well)) paint(Number(well.dataset.wellIndex), tool);
              }}
            >
              <div className="bf-plate-row" role="row">
                <span role="columnheader" aria-label="행" />
                {Array.from({ length: plateColumns }, (_, c) => (
                  <span key={c} role="columnheader" className="bf-plate-axis">{c + 1}</span>
                ))}
              </div>
              {Array.from(plateRows, (row, r) => (
                <div key={row} className="bf-plate-row" role="row">
                  <span role="rowheader" className="bf-plate-axis">{row}</span>
                  {Array.from({ length: plateColumns }, (_, c) => {
                    const i = r * plateColumns + c;
                    const mapping = plate.mappings[i];
                    const value = plate.values[i];
                    const label = !mapping ? '' : mapping.kind === 'standard'
                      ? concentrationText(data.standards[mapping.index].conc)
                      : data.samples[mapping.index].name || `시료 ${mapping.index + 1}`;
                    const heat = value !== null && Number.isFinite(span) && span > 0 ? (value - low) / span : 0;
                    const style = mapping ? wellColors(data, mapping) : { '--well-fill': `color-mix(in srgb, var(--pr-fg) ${(2 + heat * 10).toFixed(1)}%, transparent)` } as CSSProperties;
                    const tabIndex = i === focusIndex ? 0 : -1;
                    return (
                      <div key={i} className="bf-plate-cell" role="gridcell">
                        {editing ? (
                          <DraftNumber
                            aria-label={`${position(i)} 흡광도`}
                            className="bf-well-input"
                            data-well-index={i}
                            tabIndex={tabIndex}
                            onFocus={() => setFocusIndex(i)}
                            nullable
                            step="any"
                            value={value}
                            onCommit={(reading) => {
                              const values = plate.values.slice();
                              values[i] = reading;
                              commit({ ...data, plate: { ...plate, values } });
                            }}
                          />
                        ) : (
                          <button
                            className="bf-well"
                            style={style}
                            data-well-index={i}
                            data-active={(mapping && toolKey === `${mapping.kind}:${mapping.index}`) || undefined}
                            data-excluded={plate.excluded[i] || undefined}
                            tabIndex={tabIndex}
                            aria-label={`${position(i)} ${mapping ? `${mapping.kind === 'standard' ? '표준' : '시료'} ${label}` : '미배정'}${plate.excluded[i] ? ' 제외됨' : ''}, 흡광도 ${value ?? '없음'}`}
                            onFocus={() => setFocusIndex(i)}
                            onPointerDown={(e) => {
                              if (e.button !== 0 || !e.isPrimary) return;
                              e.currentTarget.focus({ preventScroll: true });
                              stroke.current = { pointerId: e.pointerId, plate, changed: false };
                              paint(i, tool);
                            }}
                            onPointerEnter={(e) => {
                              if (stroke.current?.pointerId === e.pointerId) paint(i, tool);
                            }}
                            onClick={(e) => {
                              if (e.detail === 0) paint(i, tool, null);
                            }}
                            onContextMenu={(e) => {
                              e.preventDefault();
                              paint(i, { kind: 'erase' }, null);
                            }}
                          >
                            {label && <span className="bf-well-tag">{label}</span>}
                            <span className="bf-well-value" data-empty={value === null || undefined}>{value ?? '—'}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p id="bf-plate-keys" className="min-w-0 flex-1 basis-72 text-[12px] leading-relaxed text-fg-muted">
          {editing
            ? '행·열을 고르거나 Option+방향키로 이동합니다. Enter로 값을 적용합니다. 빈칸은 0과 다릅니다.'
            : '클릭·드래그로 배정하고 오른쪽 클릭으로 배정만 해제합니다. 방향키로 이동, Enter·스페이스로 선택한 도구 적용, F2로 측정값 수정.'}
        </p>
        <button className={btnCls} disabled={!undo} onClick={() => {
          if (undo && commit({ ...data, plate: { ...plate, ...undo } })) setUndo(null);
        }}>
          <RotateCcw size={13} aria-hidden /> well 배정 · 제외 되돌리기
        </button>
        <button className={btnCls} aria-pressed={editing} onClick={() => changeMode(!editing)}>
          <PencilLine size={13} aria-hidden />
          {editing ? '값 수정 끝내기' : '측정값 직접 수정'}
        </button>
      </div>
    </div>
  );
}
