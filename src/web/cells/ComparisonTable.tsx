import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CULTURE_FIELDS, validateProfileFields } from '../../shared/culture';
import type { CultureFieldKey, CultureFieldValue, CultureProfileFields } from '../../shared/culture';
import type { ProfileDto } from '../../shared/cell-line';
import { buildAdoption, purposeMismatch } from '../../shared/literature-adoption';
import type { FieldChoice } from '../../shared/literature-adoption';
import {
  FIELD_USAGE_LABELS,
  MEDIUM_PURPOSE_LABELS,
  fieldPurpose,
  fieldUsage,
  reportedValues,
  sourceContextOf,
} from '../../shared/literature';
import type { LiteratureReport, MediumPurpose, ReportSource, SourceStatus } from '../../shared/literature';
import { api } from '../api';
import { Dialog, btnCls, inputCls, primaryBtnCls } from '../components/Dialog';
import { DraftNumber } from '../components/DraftNumber';
import { OptionCombobox, OptionMultiSelect } from '../components/OptionCombobox';
import { useToast } from '../components/Toast';
import { invalidateCatalog } from '../state/catalog';
import { usePendingEdit } from '../state/edit-transition';
import { sourceDisplayName } from './SourceRefDetails';
import './profile-workspace.css';
export const SOURCE_STATUS_LABELS: Record<SourceStatus, string> = {
  ok: '분석 완료',
  no_fulltext: '전문 없음',
  no_evidence: '배양 근거 없음',
  fetch_failed: '페이지 읽기 실패',
  error: '분석 실패',
};
const EMPTY_CHIPS: string[] = [];
const TARGET_CELL_LABELS = { target: '대상 세포 근거 확인', other: '다른 세포 기준', unknown: '대상 세포 미확인' } as const;
const SUPPLY_LABELS = { stated: '공급처 원문 명시', unknown: '공급처 미확인' } as const;
const display = (value: CultureFieldValue | undefined) => (value == null ? '—' : Array.isArray(value) ? value.join(', ') : String(value));
function PurposeBadge({ purpose, expected }: { purpose: MediumPurpose; expected: boolean }) {
  if (purpose !== 'unknown' && expected) return null;
  const tone = purpose === 'unknown' ? 'bg-sunken text-fg-muted' : 'bg-warning-soft text-warning';
  return <span className={`ml-1 rounded px-1 text-xs ${tone}`}>{MEDIUM_PURPOSE_LABELS[purpose]}</span>;
}
export function ComparisonTable({ report, onProfileCreated }: { report: LiteratureReport; onProfileCreated(id: string): void }) {
  const uid = useId();
  const [choices, setChoices] = useState<Partial<Record<CultureFieldKey, FieldChoice>>>({});
  const [manual, setManual] = useState<CultureProfileFields>({});
  const [errors, setErrors] = useState<Partial<Record<CultureFieldKey, string>>>({});
  const [focusInvalid, setFocusInvalid] = useState<{ id: string }>();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const posting = useRef(false);
  const comparison = useRef<HTMLDivElement>(null);
  const comparisonCorner = useRef<HTMLTableCellElement>(null);
  const review = useRef<HTMLFieldSetElement>(null);
  const toast = useToast();
  const [popover, setPopover] = useState<{ title: string; name: string; source: ReportSource; ids: string[] } | null>(null);
  const selectedDefs = CULTURE_FIELDS.filter((def) => choices[def.key]);
  const sourceNames = useMemo(() => new Map(report.sources.map((source, index) =>
    [source.key, sourceDisplayName(source.label, { key: source.key, pmcid: source.pmcid, kind: source.kind, year: source.year, index })])), [report.sources]);

  useLayoutEffect(() => {
    if (focusInvalid) document.getElementById(focusInvalid.id)?.focus();
  }, [focusInvalid]);

  useLayoutEffect(() => {
    const region = comparison.current;
    const corner = comparisonCorner.current;
    if (!region || !corner) return;
    const measure = () => {
      region.style.setProperty('--comparison-header-height', `${corner.offsetHeight}px`);
      region.style.setProperty('--comparison-field-width', `${corner.offsetWidth}px`);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(corner);
    return () => observer.disconnect();
  }, []);
  function choose(key: CultureFieldKey, choice: FieldChoice | null) {
    setChoices((old) => {
      const next = { ...old };
      if (choice) next[key] = choice;
      else delete next[key];
      return next;
    });
    setErrors((old) => ({ ...old, [key]: undefined }));
  }

  function editManual(key: CultureFieldKey, value: CultureFieldValue) {
    setManual((old) => ({ ...old, [key]: value }));
    setErrors((old) => ({ ...old, [key]: undefined }));
  }

  function discard() {
    setChoices({});
    setManual({});
    setErrors({});
    setSaveError(null);
  }

  async function persistAdoption() {
    if (posting.current || !selectedDefs.length) return null;
    const manualValues = { ...manual };
    for (const def of selectedDefs) {
      const value = manualValues[def.key];
      if (typeof value === 'string') Object.assign(manualValues, { [def.key]: value.trim() });
      if (Array.isArray(value)) Object.assign(manualValues, { [def.key]: value.map((v) => v.trim()).filter(Boolean) });
    }
    const adoption = buildAdoption(report, choices, manualValues);
    const invalidNumber = review.current?.querySelector<HTMLInputElement>('input[data-adoption-number][aria-invalid="true"]');
    const failures: Partial<Record<CultureFieldKey, string>> = Object.fromEntries(adoption.errors.map((e) => [e.field, e.message]));
    for (const def of selectedDefs) {
      if (!Object.hasOwn(adoption.fields, def.key)) continue;
      try {
        validateProfileFields({ [def.key]: adoption.fields[def.key] });
      } catch (e) {
        failures[def.key] = e instanceof Error ? e.message : '선택한 값을 저장할 수 없습니다.';
      }
    }
    const first = selectedDefs.find((def) => failures[def.key] || `${uid}-${def.key}-manual` === invalidNumber?.id);
    if (first) {
      setErrors(failures);
      const choice = choices[first.key];
      const field = choice?.kind === 'source' ? report.sources.find((s) => s.key === choice.sourceKey)?.fields?.[first.key] : undefined;
      const suffix = choice?.kind === 'manual' ? 'manual' : choice?.kind === 'source' && !choice.reason.trim() ? 'reason'
        : choice?.kind === 'source' && purposeMismatch(first.key, fieldPurpose(field)) && !choice.purposeConfirmed ? 'purpose' : 'review';
      setFocusInvalid({ id: `${uid}-${first.key}-${suffix}` });
      return null;
    }
    posting.current = true;
    setSaving(true);
    setSaveError(null);
    try {
      const profile = await api<ProfileDto>(`/api/cell-lines/${report.cellLineId}/profiles`, {
        method: 'POST',
        json: {
          name: `${adoption.providerOnly ? '분양처' : '문헌'} 기반 ${new Date().toISOString().slice(0, 10)}`,
          origin: adoption.origin,
          fields: adoption.fields,
          sourceRefs: adoption.sourceRefs,
          activate: false,
        },
      });
      for (const def of CULTURE_FIELDS) if (def.catalog && adoption.fields[def.key] != null) invalidateCatalog(def.catalog);
      discard();
      toast('배양 조건 세트를 만들었습니다');
      return profile.id;
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : '배양 조건 세트를 만들지 못했습니다.');
      return null;
    } finally {
      posting.current = false;
      setSaving(false);
    }
  }
  usePendingEdit({ dirty: selectedDefs.length > 0, save: async () => (await persistAdoption()) !== null, discard, label: '문헌·분양처 채택 항목' });

  const evidenceButton = (title: string, source: ReportSource, ids: string[], caption = '근거') => {
    const linked = [...new Set(ids)].filter((id) => source.evidence[id]?.text);
    if (!linked.length) return null;
    const name = sourceNames.get(source.key) ?? '출처';
    return (
      <button type="button" className="ml-2 rounded bg-accent-soft px-1 text-xs text-accent"
        aria-label={`${name} · ${title} 보기`} onClick={() => setPopover({ title, name, source, ids: linked })}>
        {caption} {linked.length}
      </button>
    );
  };
  return (
    <div className="min-w-0 space-y-4">
      <p className="rounded-lg bg-sunken p-3 text-xs text-fg-muted">
        표의 값은 각 자료가 보고한 내용이며 정답이나 합의가 아닙니다. 단위가 다르면 같은 값으로 합치지 않습니다. 채택할 값은 직접 선택하고 사유를 적어야 하며,
        선택하지 않은 항목은 배양 조건에 들어가지 않습니다.
      </p>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <p id={`${uid}-comparison-scroll-help`} className="text-xs text-fg-muted">
          표를 가로·세로로 이동할 수 있습니다. 표에 초점을 두고 방향키로 이동하거나 Esc로 검토 영역에 건너뛰세요.
        </p>
        <button type="button" className="rounded text-xs font-medium text-accent underline" onClick={() => review.current?.focus()}>
          비교 표 건너뛰고 채택 검토로
        </button>
      </div>
      <div ref={comparison} className="cell-comparison-scroll rounded-xl border border-line" tabIndex={0} role="region"
        aria-label="문헌과 분양처의 보고값 비교 표" aria-describedby={`${uid}-comparison-scroll-help`}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.defaultPrevented) {
            event.preventDefault();
            review.current?.focus();
          }
        }}>
        <table className="w-full text-sm">
          <thead>
            <tr>
              <th ref={comparisonCorner} scope="col" className="cell-comparison-field p-2 sm:p-3">항목</th>
              <th scope="col" className="min-w-44 px-3 py-2">문헌에서 보고된 값</th>
              {report.sources.map((source, index) => (
                <th scope="col" key={source.key} className="min-w-56 max-w-64 px-3 py-2 text-left align-top">
                  <span className="line-clamp-2 wrap-anywhere" title={sourceNames.get(source.key)}>
                    <span className="mr-1.5 text-xs font-medium text-fg-muted tabular-nums">{index + 1}.</span>
                    {sourceNames.get(source.key)}
                  </span>
                  <span className="mt-0.5 block text-xs font-normal text-fg-muted">{SOURCE_STATUS_LABELS[source.status]}</span>
                </th>
              ))}
              <th scope="col" className="min-w-32 px-3 py-2">직접 입력</th>
            </tr>
          </thead>
          <tbody>
            {report.sources.length > 0 && (
              <tr className="bg-sunken align-top">
                <th scope="row" className="cell-comparison-field p-2 sm:p-3">출처 정보</th>
                <td />
                {report.sources.map((s) => {
                  const ctx = sourceContextOf(s);
                  return (
                    <td key={s.key} className="max-w-64 p-3 text-xs wrap-anywhere">
                      <p className="font-medium">{sourceNames.get(s.key)}</p>
                      {s.status !== 'ok' && s.error && s.error !== SOURCE_STATUS_LABELS[s.status] && (
                        <p className="mt-1 text-fg-muted">{s.error}</p>
                      )}
                      {s.status === 'ok' && (
                        <div className="mt-1 space-y-0.5 text-fg-muted">
                          <div>
                            {TARGET_CELL_LABELS[ctx.targetCell.status]}
                            {evidenceButton('대상 세포 근거', s, ctx.targetCell.evidenceIds)}
                          </div>
                          <div>
                            {SUPPLY_LABELS[ctx.supplyOrigin.status]}
                            {evidenceButton('공급처 근거', s, ctx.supplyOrigin.evidenceIds)}
                          </div>
                        </div>
                      )}
                    </td>
                  );
                })}
                <td />
              </tr>
            )}
            {CULTURE_FIELDS.map((def) => {
              const summary = reportedValues(report.sources, def.key);
              const choice = choices[def.key];
              const radio = (value: string | null, disabled = false) =>
                def.inProfile && (
                  <input
                    aria-label={`${def.label}: ${value === null ? '직접 입력' : sourceNames.get(value)}`}
                    type="radio"
                    name={`${uid}-${def.key}`}
                    checked={value === null ? choice?.kind === 'manual' : choice?.kind === 'source' && choice.sourceKey === value}
                    disabled={disabled || saving}
                    onChange={() => choose(def.key, value === null
                      ? { kind: 'manual' }
                      : { kind: 'source', sourceKey: value, reason: '', purposeConfirmed: false })}
                    className="mr-2"
                  />
                );
              return (
                <tr key={def.key} className="align-top">
                  <th scope="row" className="cell-comparison-field p-2 sm:p-3">
                    {def.label}
                    {def.unit && <span className="text-fg-muted"> ({def.unit})</span>}
                    {choice && <button type="button" className="mt-1 block text-left text-xs text-accent underline"
                      onClick={() => document.getElementById(`${uid}-${def.key}-review`)?.focus()}>
                      선택 검토
                    </button>}
                  </th>
                  <td className="p-3" data-testid={`reported-${def.key}`}>
                    {summary.groups.length === 0 ? (
                      <span className="text-fg-dim">보고된 값 없음</span>
                    ) : (
                      <ul className="space-y-1">
                        {summary.groups.map((g, i) => (
                          <li key={i}>
                            {display(g.value)}
                            <span className="ml-2 text-xs text-fg-muted">{g.count}편 보고</span>
                          </li>
                        ))}
                      </ul>
                    )}
                    {summary.explicitNotUsed.length > 0 && (
                      <div className="text-xs text-fg-muted">사용 안 함(원문 명시) {summary.explicitNotUsed.length}편</div>
                    )}
                    <div className="mt-1 text-xs text-fg-muted">
                      분석된 {summary.analyzed}편 중 {summary.reported}편 보고
                      {summary.reported === 1 && ' (단일 보고, 일치 여부 아님)'}
                      {summary.groups.length > 1 && ` · 서로 다른 값 ${summary.groups.length}가지`}
                    </div>
                  </td>
                  {report.sources.map((source) => {
                    const field = source.fields?.[def.key];
                    const usage = fieldUsage(field);
                    const purpose = fieldPurpose(field);
                    const selectable = source.status === 'ok' && !!field && !field.rejected && usage !== 'not_reported';
                    return (
                      <td key={source.key} className={`p-3 ${source.status !== 'ok' || field?.rejected ? 'bg-sunken text-fg-dim' : ''}`}>
                        {radio(source.key, !selectable)}
                        {field?.rejected ? (
                          '근거 불충분으로 제외'
                        ) : usage === 'explicit_not_used' ? (
                          <span>{FIELD_USAGE_LABELS.explicit_not_used}</span>
                        ) : usage === 'used' ? (
                          display(field?.value)
                        ) : source.status === 'ok' ? (
                          <span className="text-fg-dim">{FIELD_USAGE_LABELS.not_reported}</span>
                        ) : (
                          '—'
                        )}
                        {usage !== 'not_reported' && <PurposeBadge purpose={purpose} expected={!purposeMismatch(def.key, purpose)} />}
                        {!!field?.evidenceIds.length && evidenceButton(`${def.label} 근거`, source, field.evidenceIds)}
                      </td>
                    );
                  })}
                  <td className="p-3">{def.inProfile ? <label>{radio(null)}직접 입력</label> : '표시 전용'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <fieldset ref={review} tabIndex={-1} disabled={saving} className="cell-adoption-card grid min-w-0 gap-3" aria-label="채택 항목 검토">
        <legend className="mb-2 text-sm font-semibold">채택 항목 검토 · {selectedDefs.length}개</legend>
        {!selectedDefs.length && <p className="text-xs text-fg-muted">자동으로 선택된 항목은 없습니다. 비교 표에서 채택할 값 또는 직접 입력을 선택하세요.</p>}
        {selectedDefs.map((def) => {
          const choice = choices[def.key]!;
          const prefix = `${uid}-${def.key}`;
          const error = errors[def.key];
          const description = error ? `${prefix}-error` : undefined;
          const source = choice.kind === 'source' ? report.sources.find((s) => s.key === choice.sourceKey) : undefined;
          const field = source?.fields?.[def.key];
          const purpose = fieldPurpose(field);
          const context = source && sourceContextOf(source);
          const value = manual[def.key];
          const mismatch = purposeMismatch(def.key, purpose);
          return (
            <article className="cell-adoption-card space-y-2 rounded-lg border border-line bg-surface p-3"
              key={def.key} id={`${prefix}-review`} tabIndex={-1} aria-labelledby={`${prefix}-title`}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <h3 id={`${prefix}-title`} className="text-sm font-semibold">{def.label}{def.unit && ` (${def.unit})`}</h3>
                <button type="button" className="text-xs text-fg-muted underline"
                  aria-label={`${def.label} 선택 해제`} onClick={() => {
                    choose(def.key, null);
                    document.querySelector<HTMLInputElement>(`input[name="${prefix}"]:checked`)?.focus();
                  }}>선택 해제</button>
              </div>
              {choice.kind === 'source' ? <>
                <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
                  <dt className="text-fg-muted">선택값</dt>
                  <dd className="font-medium">
                    {fieldUsage(field) === 'explicit_not_used' ? FIELD_USAGE_LABELS.explicit_not_used : display(field?.value)}
                    <PurposeBadge purpose={purpose} expected={!mismatch} />
                  </dd>
                  <dt className="text-fg-muted">출처</dt>
                  <dd>{source ? sourceNames.get(source.key) : '선택한 출처를 찾을 수 없습니다'}</dd>
                  {source && context && <>
                    <dt className="text-fg-muted">자료 범위</dt>
                    <dd className={context.targetCell.status === 'other' ? 'text-warning' : 'text-fg-muted'}>
                      {TARGET_CELL_LABELS[context.targetCell.status]} · {SUPPLY_LABELS[context.supplyOrigin.status]}
                    </dd>
                    <dt className="text-fg-muted">원문 근거</dt>
                    <dd className="flex flex-wrap items-center gap-y-1">
                      {evidenceButton(`${def.label} 근거`, source, field?.evidenceIds ?? [], '선택값') ?? '등록된 근거 문장 없음'}
                      {!!field?.purposeEvidenceIds?.length && evidenceButton('원문 용도 근거', source, field.purposeEvidenceIds, '용도')}
                      {evidenceButton('대상 세포 근거', source, context.targetCell.evidenceIds, '대상')}
                      {evidenceButton('공급처 근거', source, context.supplyOrigin.evidenceIds, '공급처')}
                    </dd>
                  </>}
                </dl>
                <label className="grid gap-1 text-sm" htmlFor={`${prefix}-reason`}>채택 사유 (필수)
                  <textarea id={`${prefix}-reason`} className={inputCls} rows={2} maxLength={2000}
                    aria-invalid={error && !choice.reason.trim() ? true : undefined} aria-describedby={description}
                    value={choice.reason} onChange={(e) => choose(def.key, { ...choice, reason: e.target.value })} />
                </label>
                {purpose === 'unknown' && <p className="text-xs text-fg-muted">원문에서 쓰인 용도를 확인하지 못했습니다.</p>}
                {mismatch && <label className="flex items-start gap-2 text-xs text-warning">
                  <input id={`${prefix}-purpose`} type="checkbox" checked={choice.purposeConfirmed}
                    aria-invalid={error && !!choice.reason.trim() && !choice.purposeConfirmed ? true : undefined} aria-describedby={description}
                    onChange={(e) => choose(def.key, { ...choice, purposeConfirmed: e.target.checked })} />
                  원문에 보고된 용도는 “{MEDIUM_PURPOSE_LABELS[purpose]}”입니다. 비교 항목과 용도가 다름을 확인했습니다.
                </label>}
              </> : <>
                <p className="text-xs text-fg-muted">출처: 직접 입력</p>
                <label className="block text-sm" htmlFor={`${prefix}-manual`}>{def.label} 직접 입력</label>
                {def.type === 'list' && def.catalog ? (
                  <OptionMultiSelect id={`${prefix}-manual`} category={def.catalog} value={Array.isArray(value) ? value : EMPTY_CHIPS}
                    aria-invalid={!!error} aria-describedby={description} onChange={(next) => editManual(def.key, next)} />
                ) : def.catalog ? (
                  <OptionCombobox id={`${prefix}-manual`} category={def.catalog} value={typeof value === 'string' ? value : ''}
                    aria-invalid={!!error} aria-describedby={description} onChange={(next) => editManual(def.key, next)} />
                ) : def.type === 'number' ? (
                  <DraftNumber managed id={`${prefix}-manual`} data-adoption-number className={inputCls} value={typeof value === 'number' ? value : null}
                    aria-describedby={description} onCommit={(next) => editManual(def.key, next)} />
                ) : (
                  <input id={`${prefix}-manual`} className={inputCls} value={typeof value === 'string' ? value : ''}
                    aria-invalid={error ? true : undefined} aria-describedby={description} onChange={(e) => editManual(def.key, e.target.value)} />
                )}
              </>}
              {error && <p id={`${prefix}-error`} role="alert" className="text-xs text-danger">{error}</p>}
            </article>
          );
        })}
        {saveError && <p role="alert" className="text-sm text-danger">{saveError} 입력은 유지됩니다. 다시 시도하세요.</p>}
        <button className={`${primaryBtnCls} justify-self-start`} disabled={!selectedDefs.length || saving}
          onClick={async () => { const id = await persistAdoption(); if (id) onProfileCreated(id); }}>
          {saving ? '생성 중…' : `선택한 ${selectedDefs.length}개 항목으로 배양 조건 세트 만들기`}
        </button>
      </fieldset>
      {popover && (
        <Dialog title="원문 근거" onClose={() => setPopover(null)} width={640}
          footer={(close) => <button className={btnCls} onClick={close}>닫기</button>}>
          <h3 className="break-words text-sm font-semibold">{popover.name} · {popover.title}</h3>
          {popover.ids.map((id) => (
            <blockquote key={id} className="my-4 border-l-2 border-accent pl-3">
              <p className="mb-1 text-xs text-fg-muted">{popover.source.evidence[id].heading}</p>
              <p className="whitespace-pre-wrap break-words">{popover.source.evidence[id].text}</p>
            </blockquote>
          ))}
          {/^https?:\/\//i.test(popover.source.url) && (
            <a className="text-accent" href={popover.source.url} target="_blank" rel="noreferrer">원문 열기</a>
          )}
        </Dialog>
      )}
    </div>
  );
}
