import { useCallback, useEffect, useId, useMemo, useRef, useState, type CSSProperties } from 'react';
import { Link, useLocation } from 'wouter';
import * as Plot from '@observablehq/plot';
import { ArrowLeft, Ban, ChevronRight, Ellipsis, Plus, RotateCcw, Trash2, TriangleAlert } from 'lucide-react';
import {
  computeBradford,
  applyPlate,
  removePlateRow,
  parseReplicateRows,
  type BradfordData,
  type BradfordResult,
  type Rep,
} from '../../shared/bradford';
import type { CellLineDetailDto, CellLineListItem } from '../../shared/cell-line';
import { westernLocalCalendarDate } from '../../shared/western';
import { DEFAULT_LOADING } from '../../shared/western-defaults';
import { api } from '../api';
import { Dialog, btnCls, iconBtnCls, inputCls, primaryBtnCls, smallIconBtnCls, solidDangerBtnCls } from '../components/Dialog';
import { DraftNumber } from '../components/DraftNumber';
import { bradfordHandoff, flagLabels } from '../components/bradford-workspace';
import { bradfordFieldErrors, bradfordSaveFields } from '../components/bradford-save';
import { concentrationText } from '../components/concentration-text';
import { PlotFrame } from '../components/PlotFrame';
import { useToast } from '../components/Toast';
import { BradfordMeasure, BradfordPlateMap, plateWells, sampleHue } from '../components/BradfordPlate';
import { BradfordLoading } from '../components/BradfordLoading';
import { LoadError, SaveStatus, StepRail, StepSection, WorkflowProtocol, type SaveState, type WorkflowStep } from '../components/Workbench';
import { useApiResource } from '../state/useApiResource';
import { usePendingEdit } from '../state/edit-transition';
import { useResolvedTheme } from '../state/theme';
import './bradford.css';

interface Detail {
  assay: { id: string; title: string; performed_at: string; protocol_id: string | null };
  data: BradfordData;
  result: BradfordResult;
}
interface Protocol {
  id: string;
  title: string;
}
type Removal = { name: string; description: string; apply(): void | Promise<void> };
const numberText = (value: number | null | undefined, digits = 4) =>
  value == null ? '—' : value.toLocaleString('ko-KR', { maximumFractionDigits: digits });

/** Replicate absorbances typed by hand (no plate). */
function RepInputs({ reps, onChange, onRemove }: { reps: Rep[]; onChange(reps: Rep[]): void; onRemove(): void }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {reps.map((rep, i) => (
        <span key={i} className="inline-flex items-center">
          <DraftNumber
            aria-label={`반복 ${i + 1} 흡광도`}
            nullable
            step="any"
            className={`${inputCls} w-[76px] ${rep.excluded ? 'line-through opacity-45' : ''}`}
            value={rep.abs}
            onCommit={(abs) => onChange(reps.map((r, j) => j === i ? { ...r, abs } : r))}
          />
          <button
            title={rep.excluded ? '계산에 다시 포함' : '계산에서 제외'}
            aria-label={`반복 ${i + 1} ${rep.excluded ? '포함' : '제외'}`}
            aria-pressed={rep.excluded}
            className={`${smallIconBtnCls} ${rep.excluded ? 'text-warning' : ''}`}
            onClick={() => onChange(reps.map((r, j) => (j === i ? { ...r, excluded: !r.excluded } : r)))}
          >
            {rep.excluded ? <RotateCcw size={12} aria-hidden /> : <Ban size={12} aria-hidden />}
          </button>
        </span>
      ))}
      <button
        className={smallIconBtnCls}
        aria-label="반복 추가"
        title="반복 추가"
        disabled={reps.length >= 6}
        onClick={() => onChange([...reps, { abs: null, excluded: false }])}
      >
        <Plus size={13} />
      </button>
      <button
        className={smallIconBtnCls}
        aria-label="마지막 반복 삭제"
        title="마지막 반복 삭제"
        disabled={reps.length <= 1}
        onClick={onRemove}
      >
        <Trash2 size={13} aria-hidden />
      </button>
    </div>
  );
}

/** Plate replicates of one row: position and reading side by side. */
function PlateReps({ data, kind, index }: { data: BradfordData; kind: 'standard' | 'sample'; index: number }) {
  const wells = plateWells(data, kind, index);
  if (!wells.length) return <span className="text-fg-dim">well 배정 없음</span>;
  return (
    <>
      {wells.map((w) => (
        <span key={w.position} className="bf-rep" data-excluded={w.excluded || undefined}>
          <small>{w.position}</small>
          {w.value ?? '—'}
        </span>
      ))}
    </>
  );
}

export function BradfordEditor({ id }: { id: string }) {
  const [concentrationUnit, setConcentrationUnit] = useState<'ug' | 'mg'>('ug');
  const [detail, setDetail] = useState<Detail | null>(null),
    [saveState, setSaveState] = useState<SaveState>('saved'),
    [saveError, setSaveError] = useState('');
  const [selected, setSelected] = useState<number[]>([]),
    [paste, setPaste] = useState<'standards' | 'samples' | null>(null),
    [pasteText, setPasteText] = useState('');
  const [lines, setLines] = useState<CellLineListItem[]>([]),
    [lineId, setLineId] = useState(''),
    [cultures, setCultures] = useState<CellLineDetailDto['cultures']>([]);
  const [protocols, setProtocols] = useState<Protocol[]>([]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removedRows, setRemovedRows] = useState(0);
  const editor = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const dateInput = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const fieldErrors = detail ? bradfordFieldErrors(detail.assay) : null;
  const needsCorrection = !!(fieldErrors?.title || fieldErrors?.date);
  const revision = useRef(0),
    savedRevision = useRef(0),
    queue = useRef(Promise.resolve()),
    deleted = useRef(false),
    latest = useRef<Detail | null>(null),
    persisted = useRef<Detail | null>(null),
    savedData = useRef<BradfordData | null>(null);
  const toast = useToast(),
    [, navigate] = useLocation();
  const theme = useResolvedTheme();
  const { data: initial, error, reload } = useApiResource<Detail>(`/api/bradford/${id}`);
  useEffect(() => {
    if (!initial) return;
    latest.current = initial;
    persisted.current = initial;
    savedData.current = initial.data;
    setDetail(initial);
  }, [initial]);
  useEffect(() => {
    api<CellLineListItem[]>('/api/cell-lines')
      .then(setLines)
      .catch(() => setLines([]));
    Promise.all([api<Protocol[]>('/api/protocols?category=bradford'), api<Protocol[]>('/api/protocols?category=protein')])
      .then((p) => setProtocols(p.flat()))
      .catch((e) => toast(e.message, { tone: 'error' }));
  }, [toast]);
  useEffect(() => {
    setCultures([]);
    if (lineId)
      api<CellLineDetailDto>(`/api/cell-lines/${lineId}`)
        .then((d) => setCultures(d.cultures))
        .catch(() => setCultures([]));
  }, [lineId]);
  useEffect(() => {
    if (!menuOpen) return;
    const onPress = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('pointerdown', onPress);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onPress);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);
  // Debounce while editing; navigation and explicit actions share the same ordered writes.
  const flush = useCallback(() => {
    if (!latest.current || revision.current === savedRevision.current || deleted.current) return Promise.resolve();
    async function write() {
      const current = latest.current;
      const version = revision.current;
      if (!current || version === savedRevision.current || deleted.current) return;
      const previous = persisted.current!;
      const json = bradfordSaveFields(current, { assay: previous.assay, data: savedData.current! });
      if (json) setSaveState('saving');
      let response: Detail;
      try {
        response = json ? await api<Detail>(`/api/bradford/${id}`, { method: 'PUT', json }) : previous;
      } catch (cause) {
        if (!deleted.current && version === revision.current) {
          setSaveError(cause instanceof Error && cause.message ? cause.message : '변경 사항을 저장하지 못했습니다.');
          setSaveState('failed');
        }
        throw cause;
      }
      persisted.current = response;
      if (json?.data) savedData.current = json.data;
      savedRevision.current = Math.max(savedRevision.current, version);
      if (version !== revision.current || deleted.current) return;
      const errors = bradfordFieldErrors(current.assay);
      const next = errors.title || errors.date ? {
        ...response,
        assay: {
          ...response.assay,
          title: errors.title ? current.assay.title : response.assay.title,
          performed_at: errors.date ? current.assay.performed_at : response.assay.performed_at,
        },
      } : response;
      savedData.current = next.data;
      latest.current = next;
      setDetail(next);
      setSaveError('');
      setSaveState('saved');
    }
    queue.current = queue.current.then(write, write);
    return queue.current;
  }, [id]);
  useEffect(() => {
    if (revision.current === savedRevision.current) return;
    const timer = setTimeout(() => void flush().catch(() => { /* The rail reports the error. */ }), 800);
    return () => clearTimeout(timer);
  }, [detail, flush]);
  async function saveEdits() {
    try {
      while (!deleted.current && revision.current !== savedRevision.current) await flush();
      if (deleted.current || !latest.current) return false;
      const errors = bradfordFieldErrors(latest.current.assay);
      return !errors.title && !errors.date;
    } catch {
      return false;
    }
  }
  usePendingEdit({
    dirty: saveState !== 'saved' || needsCorrection,
    save: saveEdits,
    discard: () => {
      savedRevision.current = ++revision.current;
      latest.current = persisted.current;
      savedData.current = persisted.current?.data ?? null;
      setDetail(persisted.current);
      setSaveError('');
      setSaveState('saved');
    },
    label: '단백질 정량',
  });
  function change(next: Detail) {
    revision.current++;
    latest.current = next;
    setDetail(next);
    setSaveState((state) => state === 'failed' ? state : 'pending');
  }
  function updateAssay(patch: Partial<Detail['assay']>) {
    const current = latest.current;
    if (current) change({ ...current, assay: { ...current.assay, ...patch } });
  }
  function focusMetadataError() {
    const field = fieldErrors?.title ? titleInput.current : dateInput.current;
    field?.focus({ preventScroll: true });
    field?.scrollIntoView({ block: 'center' });
  }
  function update(data: BradfordData) {
    const current = latest.current;
    if (current) change({ ...current, data: applyPlate(data) });
  }
  const result = useMemo(() => (detail ? computeBradford(detail.data) : null), [detail?.data]);
  const chart = useMemo<Plot.PlotOptions | null>(() => {
    if (!detail || !result) return null;
    const points = result.standards.filter((s) => s.corrected !== null).map((s) => ({ x: s.conc, y: s.corrected! }));
    if (!points.length) return null;
    const tokens = getComputedStyle(document.documentElement);
    const accent = tokens.getPropertyValue('--pr-accent').trim();
    const max = Math.max(...detail.data.standards.map((s) => s.conc), 1);
    const curve = result.fit
      ? Array.from({ length: 100 }, (_, i) => {
          const x = (max * i) / 99;
          return { x, y: result.fit!.coef.reduce((v, c, j) => v + c * x ** j, 0) };
        })
      : [];
    const samples = result.samples.flatMap((s, i) =>
      s.wellUgPerMl !== null && s.corrected !== null ? [{ x: s.wellUgPerMl, y: s.corrected, name: s.name, hue: sampleHue(i) }] : [],
    );
    const floor = Math.min(0, ...points.map((p) => p.y), ...samples.map((s) => s.y));
    return {
      height: 300,
      marginTop: 28,
      marginRight: 18,
      x: { label: '농도 (µg/mL)', grid: true, nice: true },
      y: { label: `${detail.data.subtractBlank ? 'Blank 보정 ' : ''}흡광도 (${detail.data.wavelengthNm} nm)`, grid: true, nice: true },
      marks: [
        Plot.line(curve, { x: 'x', y: 'y', stroke: accent, strokeWidth: 2 }),
        // Drop lines read each sample's concentration off the x axis.
        Plot.ruleX(samples, { x: 'x', y1: floor, y2: 'y', stroke: 'hue', strokeOpacity: 0.6, strokeDasharray: '3,3' }),
        Plot.dot(points, { x: 'x', y: 'y', r: 4, fill: 'currentColor', title: (p) => `표준 ${concentrationText(p.x)} µg/mL\n흡광도 ${p.y.toFixed(4)}` }),
        Plot.dot(samples, {
          x: 'x',
          y: 'y',
          r: 5,
          symbol: 'diamond',
          fill: 'hue',
          stroke: theme === 'dark' ? '#16171d' : '#fff',
          title: (s) => `${s.name}\n${concentrationText(s.x)} µg/mL`,
        }),
      ],
    };
  }, [detail?.data, result, theme]);
  function applyPaste() {
    if (!detail || !paste) return;
    try {
      const rows = parseReplicateRows(pasteText);
      const data = structuredClone(detail.data);
      rows.forEach((row, i) => {
        const reps = row.values.map((abs) => ({ abs, excluded: false }));
        if (paste === 'standards') {
          // A numeric first column is a concentration when it matches an existing row
          // and leaves at least one absorbance column; otherwise rows map by order.
          const matched = !row.label && row.values.length > 1 ? data.standards.find((s) => s.conc === row.values[0]) : undefined;
          const target = matched ?? data.standards[i];
          if (!target) throw new Error('붙여넣은 표준 행이 너무 많습니다');
          target.reps = matched ? reps.slice(1) : reps;
          if (target.reps.length < 1 || target.reps.length > 6) throw new Error('각 행에는 반복 측정값 1–6개를 입력하세요');
        } else if (data.samples[i]) data.samples[i] = { ...data.samples[i], name: row.label || data.samples[i].name, reps };
        else data.samples.push({ name: row.label || `시료 ${i + 1}`, dilution: 1, cultureId: null, reps });
      });
      if (data.samples.some((s) => s.reps.length < 1 || s.reps.length > 6)) throw new Error('각 행에는 반복 측정값 1–6개를 입력하세요');
      if (data.samples.length > 96) throw new Error('시료는 최대 96개입니다');
      update(data);
      setPaste(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : '붙여넣기에 실패했습니다', { tone: 'error' });
    }
  }
  async function makeWestern(loading: NonNullable<BradfordData['loading']>, sampleIndexes: number[]) {
    if (needsCorrection) {
      focusMetadataError();
      throw new Error('실험 제목과 실험일을 확인한 후 다시 시도하세요.');
    }
    const invalid = editor.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
    if (invalid) {
      invalid.focus();
      throw new Error('표시된 수치 입력을 확인한 후 다시 시도하세요');
    }
    const version = revision.current;
    const performedAt = westernLocalCalendarDate(new Date());
    if (!(await saveEdits())) throw new Error('정량 실험이 저장되지 않아 보내지 못했습니다');
    if (version !== revision.current) throw new Error('정량 데이터가 변경되었습니다. 시료를 확인한 후 다시 시도하세요');
    const res = await api<{ run: { id: string } }>('/api/western', {
      method: 'POST',
      json: { fromBradford: { id, sampleIndexes }, loading, performedAt },
    });
    navigate(`/western/${res.run.id}`);
  }

  async function removeAssay() {
    try {
      deleted.current = true;
      await queue.current.catch(() => {});
      await api(`/api/bradford/${id}`, { method: 'DELETE' });
      savedRevision.current = revision.current;
      setSaveState('saved');
      navigate('/bradford');
    } catch (cause) {
      deleted.current = false;
      void flush().catch(() => { /* The rail reports the error. */ });
      throw cause;
    }
  }
  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!detail || !result) return <p className="p-6 text-fg-muted">정량 데이터를 불러오는 중…</p>;
  const d = detail.data;
  const plate = d.plate;
  const unitFactor = concentrationUnit === 'mg' ? 1000 : 1;
  const showCulture = !!lineId || d.samples.some((s) => s.cultureId);

  const measured = plate
    ? plate.values.filter((v) => v !== null).length
    : [...d.standards, ...d.samples].reduce((n, row) => n + row.reps.filter((r) => r.abs !== null).length, 0);
  const mapped = (kind: 'standard' | 'sample', count: number) =>
    Array.from({ length: count }, (_, i) => i).filter((i) => plate?.mappings.some((m) => m?.kind === kind && m.index === i)).length;
  const standardsMapped = mapped('standard', d.standards.length),
    samplesMapped = mapped('sample', d.samples.length);
  const pointsNeeded = d.fit === 'linear' ? 3 : 4;
  const pointsReady = result.standards.filter((s) => s.corrected !== null).length;
  const quantified = result.samples.filter((s) => s.stockUgPerUl !== null).length;
  const handoff = bradfordHandoff(d.samples, result, d.loading ?? DEFAULT_LOADING, selected);
  function askRemoveRow(kind: 'standard' | 'sample', index: number) {
    const name = kind === 'standard' ? `표준 ${concentrationText(d.standards[index].conc)} µg/mL` : d.samples[index].name || `시료 ${index + 1}`;
    setRemoval({
      name,
      description: plate
        ? '이 행과 well 배정을 삭제합니다. 플레이트 측정값은 유지됩니다.'
        : '이 행과 입력한 반복 측정값을 삭제합니다. 삭제 후에는 되돌릴 수 없습니다.',
      apply: () => {
        if (kind === 'sample') setSelected((old) => old.flatMap((i) => i === index ? [] : [i > index ? i - 1 : i]));
        setRemovedRows((n) => n + 1);
        update(removePlateRow(d, kind, index));
      },
    });
  }
  function askRemoveRep(kind: 'standard' | 'sample', index: number) {
    const row = kind === 'standard' ? d.standards[index] : d.samples[index];
    const name = 'conc' in row ? `표준 ${concentrationText(row.conc)} µg/mL` : row.name || `시료 ${index + 1}`;
    const reps = row.reps.slice(0, -1);
    const apply = () => {
      if (kind === 'standard') update({ ...d, standards: d.standards.map((v, i) => i === index ? { ...v, reps } : v) });
      else update({ ...d, samples: d.samples.map((v, i) => i === index ? { ...v, reps } : v) });
    };
    if (row.reps.at(-1)?.abs === null) apply();
    else setRemoval({ name: `${name} · 마지막 반복값`, description: '입력한 측정값이 없어지며 되돌릴 수 없습니다.', apply });
  }
  const steps: WorkflowStep[] = [
    {
      id: 'bf-measure',
      title: '측정값',
      done: measured > 0,
      summary: plate ? `${measured}/96칸` : measured ? `반복값 ${measured}개` : '직접 입력',
    },
    ...(plate
      ? [
          {
            id: 'bf-map',
            title: 'well 배정',
            done: standardsMapped >= pointsNeeded && samplesMapped > 0,
            summary: `표준 ${standardsMapped}/${d.standards.length} · 시료 ${samplesMapped}/${d.samples.length}`,
          },
        ]
      : []),
    {
      id: 'bf-curve',
      title: '표준곡선',
      done: !!result.fit,
      summary: result.fit ? `R² ${result.fit.r2.toFixed(4)}` : `표준 ${pointsReady}/${pointsNeeded}점`,
    },
    {
      id: 'bf-samples',
      title: '시료 농도',
      done: quantified > 0,
      summary: d.samples.length ? `${quantified}/${d.samples.length}개 계산` : '시료 없음',
    },
    {
      id: 'bf-western',
      title: 'Western 로딩',
      done: handoff.chosen.length > 0,
      summary: handoff.chosen.length ? `${handoff.chosen.length}개 선택` : '보낼 시료 선택',
    },
  ];
  const stepNumber = (stepId: string) => steps.findIndex((s) => s.id === stepId) + 1;

  return (
    <div className="workbench-page" ref={editor}>
      <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <Link href="/bradford" className={iconBtnCls} aria-label="단백질 정량 목록" title="단백질 정량 목록">
          <ArrowLeft size={16} />
        </Link>
        <div className="bf-title-field">
          <input
            ref={titleInput}
            aria-label="실험 제목"
            aria-invalid={!!fieldErrors?.title}
            aria-describedby={fieldErrors?.title ? `${fieldId}-title` : undefined}
            className="workbench-title"
            value={detail.assay.title}
            onChange={(e) => updateAssay({ title: e.target.value })}
          />
          {fieldErrors?.title && <p id={`${fieldId}-title`} className="text-xs text-danger">{fieldErrors.title}</p>}
        </div>
        {!saveError && (!needsCorrection || saveState !== 'saved') && <SaveStatus state={saveState} />}
        <WorkflowProtocol choices={protocols} value={detail.assay.protocol_id}
          onChange={protocol_id => updateAssay({ protocol_id })} />
        <div>
          <input
            ref={dateInput}
            aria-label="실험일"
            aria-invalid={!!fieldErrors?.date}
            aria-describedby={fieldErrors?.date ? `${fieldId}-date` : undefined}
            type="date"
            className={`${inputCls} w-[140px] ${fieldErrors?.date ? 'border-danger' : ''}`}
            value={detail.assay.performed_at.includes('T') || detail.assay.performed_at.includes(' ') ? detail.assay.performed_at.slice(0, 10) : detail.assay.performed_at}
            onChange={(e) => updateAssay({ performed_at: e.target.value })}
          />
          {fieldErrors?.date && <p id={`${fieldId}-date`} className="text-xs text-danger">{fieldErrors.date}</p>}
        </div>
        <div className="relative" ref={menuRef}>
          <button className={iconBtnCls} aria-label="더 보기" aria-haspopup="menu" aria-expanded={menuOpen} onClick={() => setMenuOpen((open) => !open)}>
            <Ellipsis size={16} />
          </button>
          {menuOpen && (
            <div role="menu" className="pr-pop absolute right-0 top-[calc(100%+6px)] z-50 min-w-44 rounded-xl border border-line bg-raised p-1 shadow-pop">
              <button
                role="menuitem"
                className="flex h-8 w-full items-center gap-2 rounded-lg px-2.5 text-[13px] text-danger hover:bg-danger-soft"
                onClick={() => {
                  setMenuOpen(false);
                  setRemoval({
                    name: detail.assay.title,
                    description: '이 정량 실험과 측정값을 삭제합니다. 삭제 후에는 되돌릴 수 없습니다.',
                    apply: removeAssay,
                  });
                }}
              >
                <Trash2 size={14} aria-hidden /> 정량 실험 삭제
              </button>
            </div>
          )}
        </div>
      </header>

      <StepRail steps={steps} label="정량 단계" notice={saveError ? {
        message: `저장 실패 · ${saveError}`,
        actionLabel: '저장 다시 시도',
        onAction: () => void saveEdits(),
        busy: saveState === 'saving',
      } : needsCorrection ? {
        message: '저장하려면 표시된 실험 정보를 수정하세요.',
        actionLabel: '입력 확인',
        onAction: focusMetadataError,
      } : undefined} />

      <StepSection id="bf-measure" n={stepNumber('bf-measure')} title="측정값">
        <BradfordMeasure data={d} onChange={update} />
      </StepSection>

      {plate && (
        <StepSection id="bf-map" n={stepNumber('bf-map')} title="well 배정" hint="어느 칸이 어떤 표준·시료인지 칠해 주세요">
          <BradfordPlateMap key={removedRows} data={d} onChange={update} />
        </StepSection>
      )}

      <StepSection
        id="bf-curve"
        n={stepNumber('bf-curve')}
        title="표준곡선"
        actions={
          <>
            <label className="flex items-center gap-1.5 text-[12.5px] text-fg-muted">
              <input type="checkbox" checked={d.subtractBlank} onChange={(e) => update({ ...d, subtractBlank: e.target.checked })} />
              Blank 보정
            </label>
            <div className="pr-seg" role="group" aria-label="적합 방식">
              <button aria-pressed={d.fit === 'linear'} onClick={() => update({ ...d, fit: 'linear' })}>
                선형
              </button>
              <button aria-pressed={d.fit === 'quadratic'} onClick={() => update({ ...d, fit: 'quadratic' })}>
                2차
              </button>
            </div>
          </>
        }
      >
        <div className="bf-curve">
          <div className="min-w-0">
            {chart ? (
              <PlotFrame options={chart} />
            ) : (
              <p className="workbench-empty" style={{ minHeight: 300 }}>
                표준 {pointsNeeded}점 이상에 측정값이 들어오면
                <br />
                여기에 곡선이 그려집니다.
              </p>
            )}
            {result.fit && (
              <dl className="bf-stat">
                <div>
                  <dt>R²</dt>
                  <dd className={result.fit.r2 >= 0.98 ? 'text-success' : 'text-warning'}>{result.fit.r2.toFixed(4)}</dd>
                </div>
                <div>
                  <dt>식</dt>
                  <dd className="font-mono text-[12px] font-medium">
                    y = {result.fit.coef.map((c, i) => `${i ? ' + ' : ''}${c.toPrecision(5)}${i === 1 ? 'x' : i === 2 ? 'x²' : ''}`).join('')}
                  </dd>
                </div>
                <div>
                  <dt>표준점</dt>
                  <dd>{result.fit.n}</dd>
                </div>
              </dl>
            )}
            {result.warnings.map((w) => (
              <p key={w} className="mt-2 flex items-start gap-1.5 text-[12.5px] text-warning">
                <TriangleAlert size={14} className="mt-px shrink-0" aria-hidden />
                {w}
              </p>
            ))}
          </div>
          <div className="min-w-0">
            <div className="mb-1 flex flex-wrap items-center gap-2">
              <h3 className="flex-1 text-[12.5px] font-semibold">표준</h3>
              <select
                aria-label="농도 단위"
                className={`${inputCls} w-[104px]`}
                value={concentrationUnit}
                onChange={(e) => {
                  const invalid = editor.current?.querySelector<HTMLInputElement>('input[data-bf-concentration][aria-invalid="true"]');
                  if (invalid) {
                    invalid.focus();
                    invalid.reportValidity();
                    return;
                  }
                  setConcentrationUnit(e.target.value === 'mg' ? 'mg' : 'ug');
                }}
              >
                <option value="ug">µg/mL</option>
                <option value="mg">mg/mL</option>
              </select>
              {!plate && (
                <button
                  className={btnCls}
                  onClick={() => {
                    setPaste('standards');
                    setPasteText('');
                  }}
                >
                  엑셀에서 붙여넣기
                </button>
              )}
              <button
                className={btnCls}
                disabled={d.standards.length >= 24}
                onClick={() =>
                  update({
                    ...d,
                    standards: [
                      ...d.standards,
                      {
                        conc: Math.max(...d.standards.map((s) => s.conc)) + 1,
                        reps: [
                          { abs: null, excluded: false },
                          { abs: null, excluded: false },
                        ],
                      },
                    ],
                  })
                }
              >
                <Plus size={13} aria-hidden /> 표준
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="pr-table">
                <thead>
                  <tr>
                    <th>농도 ({concentrationUnit === 'mg' ? 'mg/mL' : 'µg/mL'})</th>
                    <th>{plate ? 'well · 흡광도' : '반복 흡광도'}</th>
                    <th className="num">평균</th>
                    <th className="num">CV %</th>
                    <th className="num">보정값</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {d.standards.map((s, i) => (
                    <tr key={i}>
                      <td>
                        <DraftNumber
                          aria-label={`표준 ${i + 1} 농도`}
                          data-bf-concentration
                          min={0}
                          step="any"
                          className={`${inputCls} w-[84px]`}
                          value={s.conc / unitFactor}
                          formatDisplay={concentrationText}
                          validate={(value) => {
                            if (value === null) return undefined;
                            const conc = value * unitFactor;
                            if (!Number.isFinite(conc)) return '농도가 너무 큽니다';
                            if (d.standards.some((v, j) => j !== i && v.conc === conc)) return '이미 입력한 표준 농도입니다';
                          }}
                          onCommit={(value) => {
                            if (value !== null) update({ ...d, standards: d.standards.map((v, j) => i === j ? { ...v, conc: value * unitFactor } : v) });
                          }}
                        />
                      </td>
                      <td>
                        {plate ? (
                          <PlateReps data={d} kind="standard" index={i} />
                        ) : (
                          <RepInputs
                            reps={s.reps}
                            onRemove={() => askRemoveRep('standard', i)}
                            onChange={(reps) => update({ ...d, standards: d.standards.map((v, j) => (i === j ? { ...v, reps } : v)) })}
                          />
                        )}
                      </td>
                      <td className="num">{numberText(result.standards[i].mean)}</td>
                      <td className="num">{numberText(result.standards[i].cv, 1)}</td>
                      <td className="num">{numberText(result.standards[i].corrected)}</td>
                      <td>
                        <button
                          className={smallIconBtnCls}
                          aria-label={`표준 ${concentrationText(s.conc)} µg/mL 삭제`}
                          title="표준 삭제"
                          disabled={d.standards.length <= 1}
                          onClick={() => askRemoveRow('standard', i)}
                        >
                          <Trash2 size={13} aria-hidden />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </StepSection>

      <StepSection
        id="bf-samples"
        n={stepNumber('bf-samples')}
        title="시료 농도"
        actions={
          <>
            <select aria-label="연결할 배양의 세포주" className={`${inputCls} w-44`} value={lineId} onChange={(e) => setLineId(e.target.value)}>
              <option value="">배양 연결 안 함</option>
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} 배양에 연결
                </option>
              ))}
            </select>
            {!plate && (
              <button
                className={btnCls}
                onClick={() => {
                  setPaste('samples');
                  setPasteText('');
                }}
              >
                엑셀에서 붙여넣기
              </button>
            )}
            <button
              className={btnCls}
              disabled={d.samples.length >= 96}
              onClick={() =>
                update({
                  ...d,
                  samples: [
                    ...d.samples,
                    {
                      name: `시료 ${d.samples.length + 1}`,
                      dilution: 1,
                      cultureId: null,
                      reps: [
                        { abs: null, excluded: false },
                        { abs: null, excluded: false },
                      ],
                    },
                  ],
                })
              }
            >
              <Plus size={13} aria-hidden /> 시료
            </button>
          </>
        }
      >
        {d.samples.length ? (
          <div className="overflow-x-auto">
            <table className="pr-table bf-identity-table" aria-label="시료 농도 결과">
              <thead>
                <tr>
                  <th scope="col">시료</th>
                  <th>희석배수</th>
                  {showCulture && <th>연결 배양</th>}
                  <th>{plate ? 'well · 흡광도' : '반복 흡광도'}</th>
                  <th className="num">평균</th>
                  <th className="num">CV %</th>
                  <th className="num">Well µg/mL</th>
                  <th className="num">원액 µg/µL</th>
                  <th>확인</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {d.samples.map((s, i) => {
                  const r = result.samples[i];
                  return (
                    <tr key={i}>
                      <th scope="row">
                        <span className="flex items-center gap-2">
                          <i className="bf-dot" style={{ '--sample-hue': sampleHue(i) } as CSSProperties} aria-hidden />
                          <input
                            aria-label={`시료 ${i + 1} 이름`}
                            className={`${inputCls} w-36`}
                            value={s.name}
                            onChange={(e) => update({ ...d, samples: d.samples.map((v, j) => (i === j ? { ...v, name: e.target.value } : v)) })}
                          />
                        </span>
                      </th>
                      <td>
                        <DraftNumber
                          aria-label={`${s.name || `시료 ${i + 1}`} 희석배수`}
                          step="any"
                          className={`${inputCls} w-[68px]`}
                          value={s.dilution}
                          validate={(value) => value !== null && value > 0 ? undefined : '0보다 큰 값을 입력하세요'}
                          onCommit={(value) => {
                            if (value !== null) update({ ...d, samples: d.samples.map((v, j) => i === j ? { ...v, dilution: value } : v) });
                          }}
                        />
                      </td>
                      {showCulture && (
                        <td>
                          <select
                            aria-label={`${s.name} 연결 배양`}
                            className={`${inputCls} w-36`}
                            value={s.cultureId ?? ''}
                            onChange={(e) =>
                              update({ ...d, samples: d.samples.map((v, j) => (i === j ? { ...v, cultureId: e.target.value || null } : v)) })
                            }
                          >
                            <option value="">연결 없음</option>
                            {s.cultureId && !cultures.some((c) => c.id === s.cultureId) && <option value={s.cultureId}>연결된 배양</option>}
                            {cultures.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.label}
                              </option>
                            ))}
                          </select>
                        </td>
                      )}
                      <td>
                        {plate ? (
                          <PlateReps data={d} kind="sample" index={i} />
                        ) : (
                          <RepInputs
                            reps={s.reps}
                            onRemove={() => askRemoveRep('sample', i)}
                            onChange={(reps) => update({ ...d, samples: d.samples.map((v, j) => (i === j ? { ...v, reps } : v)) })}
                          />
                        )}
                      </td>
                      <td className="num">{numberText(r.mean)}</td>
                      <td className="num">{numberText(r.cv, 1)}</td>
                      <td className="num">{r.wellUgPerMl === null ? '—' : concentrationText(r.wellUgPerMl)}</td>
                      <td className="num">
                        <span className="bf-result">{r.stockUgPerUl === null ? '—' : concentrationText(r.stockUgPerUl)}</span>
                      </td>
                      <td>
                        {r.stockUgPerUl === null && <p className="text-[11px] text-danger">농도 계산 불가</p>}
                        {r.flags.map((f) => (
                          <span key={f} className="mr-1 inline-block whitespace-nowrap rounded-md bg-warning-soft px-1.5 py-0.5 text-[11px] text-warning">
                            {flagLabels[f]}
                          </span>
                        ))}
                      </td>
                      <td>
                        <button
                          className={smallIconBtnCls}
                          aria-label={`${s.name || `시료 ${i + 1}`} 삭제`}
                          title="시료 삭제"
                          onClick={() => askRemoveRow('sample', i)}
                        >
                          <Trash2 size={13} aria-hidden />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="workbench-empty">
            아직 시료가 없습니다.
            <br />
            {plate ? '2단계 왼쪽 목록의 + 로 시료를 만들고 well을 칠하세요.' : '오른쪽 위 ‘시료’ 버튼으로 추가하고 반복 흡광도를 입력하세요.'}
          </p>
        )}
      </StepSection>

      <StepSection id="bf-western" n={stepNumber('bf-western')} title="Western 로딩" hint="고른 시료의 조제량을 계산해 Western 실험으로 넘깁니다">
        <BradfordLoading data={d} handoff={handoff} onChange={update} onCreateWestern={makeWestern} onSelectedChange={setSelected} />
      </StepSection>

      <details className="workbench-section workbench-panel" open={!!d.notes || undefined}>
        <summary>
          <ChevronRight size={14} aria-hidden /> 메모
        </summary>
        <div className="workbench-section-body">
          <textarea
            aria-label="메모"
            placeholder="메모"
            className={`${inputCls} min-h-24`}
            value={d.notes}
            onChange={(e) => update({ ...d, notes: e.target.value })}
          />
        </div>
      </details>

      {removal && (
        <Dialog
          title="삭제 확인"
          onClose={() => setRemoval(null)}
          dismissible={!removing}
          footer={(close) => (
            <>
              <button className={btnCls} disabled={removing} onClick={close}>취소</button>
              <button className={solidDangerBtnCls} disabled={removing} onClick={async () => {
                setRemoving(true);
                try {
                  await removal.apply();
                  close();
                } catch (cause) {
                  toast(cause instanceof Error ? cause.message : '삭제에 실패했습니다', { tone: 'error' });
                } finally {
                  setRemoving(false);
                }
              }}>
                <Trash2 size={14} aria-hidden />{removing ? '삭제 중…' : '삭제'}
              </button>
            </>
          )}
        >
          <p className="text-sm font-medium">{removal.name}</p>
          <p className="mt-1 text-sm text-fg-muted">{removal.description}</p>
        </Dialog>
      )}

      {paste && (
        <Dialog
          title="엑셀에서 붙여넣기"
          onClose={() => setPaste(null)}
          width={650}
          footer={
            <button className={primaryBtnCls} onClick={applyPaste}>
              적용
            </button>
          }
        >
          <p className="mb-2 text-sm text-fg-muted">
            탭·쉼표·공백으로 구분한 반복값을 붙여넣으세요. 표준은 농도 열을 앞에 넣거나 행 순서대로 입력합니다. 시료는 이름을 앞에 넣을 수
            있습니다. 붙여넣기 농도 열은 항상 µg/mL 기준입니다 (mg/mL × 1000).
          </p>
          <textarea autoFocus className={`${inputCls} min-h-60 font-mono`} value={pasteText} onChange={(e) => setPasteText(e.target.value)} />
        </Dialog>
      )}
    </div>
  );
}
