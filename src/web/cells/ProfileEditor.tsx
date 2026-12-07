import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ProfileDto, SourceRef } from '../../shared/cell-line';
import type { CultureExecutionPlan } from '../../shared/culture-plan';
import { validateExecutionPlan } from '../../shared/culture-plan';
import { ExecutionPlanEditor } from './ExecutionPlanEditor';
import { CULTURE_FIELDS, completeMediumText, normalizeFieldValue } from '../../shared/culture';
import { isAdoptedRef } from '../../shared/literature-adoption';
import { SourceRefDetails } from './SourceRefDetails';
import type { CultureProfileFields } from '../../shared/culture';
import { api } from '../api';
import { OptionCombobox, OptionMultiSelect } from '../components/OptionCombobox';
import { DraftNumber } from '../components/DraftNumber';
import { Dialog, btnCls, primaryBtnCls, dangerBtnCls, solidDangerBtnCls, inputCls } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { invalidateCatalog } from '../state/catalog';
import { usePendingEdit } from '../state/edit-transition';
import './profile-workspace.css';

type ProfileValues = Pick<ProfileDto, 'name' | 'fields' | 'sourceRefs'> & { executionPlan: CultureExecutionPlan | null };

function profileValues(profile?: ProfileDto): ProfileValues {
  return {
    name: profile?.name ?? '새 배양 조건',
    fields: profile?.fields ?? {},
    executionPlan: profile?.executionPlan ?? null,
    sourceRefs: profile?.sourceRefs ?? [],
  };
}

function sameValues(a: ProfileValues, b: ProfileValues) {
  return a.name === b.name &&
    (a.fields === b.fields || JSON.stringify(a.fields) === JSON.stringify(b.fields)) &&
    (a.executionPlan === b.executionPlan || JSON.stringify(a.executionPlan) === JSON.stringify(b.executionPlan)) &&
    (a.sourceRefs === b.sourceRefs || JSON.stringify(a.sourceRefs) === JSON.stringify(b.sourceRefs));
}
const EMPTY_CHIPS: string[] = [];

export function ProfileEditor({
  lineId,
  profiles,
  selectedId,
  onSelect,
  onChanged,
}: {
  lineId: string;
  profiles: ProfileDto[];
  selectedId: string | null;
  onSelect(id: string): void;
  onChanged(): void;
}) {
  const [savedList, setSavedList] = useState<{ previous: ProfileDto[]; next: ProfileDto[] }>();
  const list = savedList?.previous === profiles ? savedList.next : profiles;
  const selected = list.find((p) => p.id === selectedId) ?? list[0];
  const [baseline, setBaseline] = useState<ProfileDto | undefined>(selected);
  const [draft, setDraft] = useState(() => profileValues(selected));
  const { name, fields, executionPlan, sourceRefs } = draft;
  const setName = (value: string) => setDraft((old) => ({ ...old, name: value }));
  const setFields = (value: CultureProfileFields) => setDraft((old) => ({ ...old, fields: value }));
  const setExecutionPlan = (value: CultureExecutionPlan | null) => setDraft((old) => ({ ...old, executionPlan: value }));
  const setSourceRefs = (value: SourceRef[]) => setDraft((old) => ({ ...old, sourceRefs: value }));
  const editing = useRef<HTMLFieldSetElement>(null);
  const [numberPending, setNumberPending] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const mutation = useRef(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'delete' | 'restore' | null>(null);
  const [evidence, setEvidence] = useState<{ title: string; field: SourceRef['field'] }>();
  const baselineValues = useMemo(() => profileValues(baseline), [baseline]);
  const dirty = numberPending || !sameValues(draft, baselineValues);
  const stored = list.find((p) => p.id === baseline?.id);
  const refreshed = !!stored && dirty && !sameValues(profileValues(stored), baselineValues);

  useEffect(() => {
    if (dirty || busy || baseline === selected) return;
    setBaseline(selected);
    setDraft(profileValues(selected));
    setError('');
  }, [baseline, busy, dirty, selected]);

  function load(profile: ProfileDto | undefined, resetInputs = true) {
    setBaseline(profile);
    setDraft(profileValues(profile));
    setNumberPending(false);
    setError('');
    if (resetInputs) setResetKey((key) => key + 1);
  }

  useLayoutEffect(() => {
    const form = editing.current;
    if (!form) return;
    const update = () => setNumberPending(!!form.querySelector('input[data-number-pending]'));
    const observer = new MutationObserver(update);
    observer.observe(form, { subtree: true, childList: true, attributes: true, attributeFilter: ['data-number-pending'] });
    update();
    return () => observer.disconnect();
  }, [baseline?.id, resetKey]);
  // 저장된 값에서 바뀐 항목에 붙은 문헌 근거는 더 이상 그 값의 근거가 아니므로 저장할 때 제거한다.
  const isStale = (ref: SourceRef) =>
    isAdoptedRef(ref) && normalizeFieldValue(fields[ref.field] ?? null) !== normalizeFieldValue(baseline?.fields[ref.field] ?? null);
  async function save(copy = false) {
    if (mutation.current) return false;
    const badInput = editing.current?.querySelector<HTMLInputElement>('input[aria-invalid="true"]');
    if (badInput) {
      for (let node = badInput.parentElement; node && node !== editing.current; node = node.parentElement) {
        if (node instanceof HTMLDetailsElement) node.open = true;
      }
      badInput.focus();
      badInput.reportValidity();
      setError('입력값을 확인한 후 저장하세요.');
      return false;
    }
    mutation.current = true;
    setBusy(true);
    setError('');
    try {
      const plan = executionPlan ? validateExecutionPlan({
        ...executionPlan,
        steps: Object.fromEntries(Object.entries(executionPlan.steps).map(([stage, step]) => [stage, {
          ...step, recordLabels: step.recordLabels.map((label) => label.trim()).filter(Boolean),
        }])),
      }) : null;
      const updating = copy ? undefined : baseline?.id;
      const p = await api<ProfileDto>(updating ? `/api/profiles/${updating}` : `/api/cell-lines/${lineId}/profiles`, {
        method: updating ? 'PUT' : 'POST',
        json: { name: copy ? `${name} 복제` : name, fields, sourceRefs: sourceRefs.filter((r) => !isStale(r)), executionPlan: plan, ...(updating ? {} : { origin: baseline?.origin ?? 'manual' }) },
      });
      const next = list.some((row) => row.id === p.id) ? list.map((row) => row.id === p.id ? p : row) : [p, ...list];
      setSavedList({ previous: profiles, next });
      load(p, !updating);
      for (const f of CULTURE_FIELDS) if (f.catalog) invalidateCatalog(f.catalog);
      onChanged();
      if (!updating) onSelect(p.id);
      toast('배양 조건을 저장했습니다');
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }
  const guard = usePendingEdit({ dirty, save, discard: () => load(stored ?? selected), label: '배양 조건' });

  async function action(kind: 'activate' | 'delete') {
    if (!baseline || mutation.current) return;
    mutation.current = true;
    setBusy(true);
    setError('');
    try {
      if (kind === 'activate') {
        const active = await api<ProfileDto>(`/api/profiles/${baseline.id}/activate`, { method: 'POST' });
        const next = list.map((row) => row.id === active.id ? active : row.isActive ? { ...row, isActive: false } : row);
        setSavedList({ previous: profiles, next });
        load(active, false);
      } else {
        await api(`/api/profiles/${baseline.id}`, { method: 'DELETE' });
        const next = list.filter((row) => row.id !== baseline.id);
        const fallback = next.find((row) => row.isActive) ?? next[0];
        setSavedList({ previous: profiles, next });
        load(fallback);
        if (fallback) onSelect(fallback.id);
        setConfirm(null);
      }
      onChanged();
      toast(kind === 'activate' ? '배양 조건을 활성화했습니다' : '배양 조건을 삭제했습니다');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      mutation.current = false;
      setBusy(false);
    }
  }
  return (
    <div className="grid min-w-0 gap-5 md:grid-cols-[220px_minmax(0,1fr)]">
      <aside aria-label="배양 조건 세트" className="grid min-w-0 content-start gap-2">
        {list.map((p) => (
          <button
            key={p.id}
            data-profile-id={p.id}
            className={`min-w-0 rounded-lg border p-3 text-left ${baseline?.id === p.id ? 'border-accent bg-accent-soft' : 'border-line bg-surface hover:bg-hover'}`}
            aria-current={baseline?.id === p.id ? 'true' : undefined}
            disabled={busy}
            onClick={() => {
              if (baseline?.id !== p.id) guard(() => { load(p); onSelect(p.id); });
            }}
          >
            <span className="block text-sm font-semibold text-fg wrap-anywhere">{p.name}</span>
            <span className="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-fg-muted">
              {p.isActive && <span className="font-medium text-accent">활성</span>}
              <span>{{ manual: '수동', literature: '문헌', provider: '분양처' }[p.origin]}</span>
            </span>
          </button>
        ))}
      </aside>
      <div className="grid min-w-0 gap-4">
        <div className="profile-workspace-bar space-y-1.5 rounded-lg border border-line bg-surface p-2.5 shadow-sm">
          <div className="flex flex-wrap items-center gap-2">
            <p className={`mr-auto text-xs ${dirty ? 'text-warning' : 'text-fg-muted'}`} role="status">
              {busy ? '처리 중…' : dirty ? '저장하지 않은 변경사항' : baseline ? '저장됨' : '아직 저장되지 않은 조건 세트'}
            </p>
            <button className={primaryBtnCls} disabled={busy || (!!baseline && !dirty)} onClick={() => void save()}>저장</button>
            {dirty && <button className={btnCls} disabled={busy} onClick={() => setConfirm('restore')}>저장된 내용 복원</button>}
            <button className={btnCls} disabled={busy} onClick={() => guard(onChanged)}>다시 불러오기</button>
          </div>
          {refreshed && <p className="text-xs text-warning">저장된 내용이 다른 곳에서 바뀌었습니다. 현재 편집은 유지됩니다.</p>}
          {error && confirm !== 'delete' && <p role="alert" className="text-xs text-danger">{error}</p>}
        </div>
        <fieldset key={`${baseline?.id ?? ''}-${resetKey}`} ref={editing} disabled={busy} aria-label="배양 조건 편집" className="grid min-w-0 gap-4">
        <label className="grid gap-1 text-sm">
          조건 세트 이름
          <input className={inputCls} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          {CULTURE_FIELDS.filter((f) => f.inProfile).map((def) => {
            const v = fields[def.key];
            const refs = sourceRefs.filter((r) => r.field === def.key);
            return (
              <div className="grid content-start gap-1 text-sm" key={def.key}>
                <label className="grid gap-1">
                  <span>{def.label} {def.unit && `(${def.unit})`}</span>
                {def.type === 'list' && def.catalog ? (
                  <OptionMultiSelect
                    category={def.catalog}
                    value={Array.isArray(v) ? v : EMPTY_CHIPS}
                    onChange={(value) => setFields({ ...fields, [def.key]: value })}
                  />
                ) : def.catalog ? (
                  <OptionCombobox
                    category={def.catalog}
                    value={typeof v === 'string' ? v : ''}
                    onChange={(value) => setFields({ ...fields, [def.key]: value })}
                  />
                ) : def.type === 'number' ? (
                  <DraftNumber managed className={inputCls} nullable value={typeof v === 'number' ? v : null}
                    onCommit={(value) => setFields({ ...fields, [def.key]: value })} />
                ) : (
                  <input className={inputCls} value={typeof v === 'string' ? v : ''}
                    onChange={(e) => setFields({ ...fields, [def.key]: e.target.value })} />
                )}
                </label>
                {!!refs.length && (
                  <button type="button" className="justify-self-start text-xs text-accent underline"
                    aria-label={`${def.label} 출처 근거 보기`} onClick={() => setEvidence({ title: def.label, field: def.key })}>
                    출처 근거 {refs.length}개
                  </button>
                )}
                {refs.some(isStale) && <p className="text-xs text-warning">값을 바꾸면 기존 문헌 근거가 저장할 때 제거됩니다.</p>}
              </div>
            );
          })}
          <label className="grid gap-1 text-sm">
            배지 교체 경고 주기 (일)
            <DraftNumber managed className={inputCls} min={1} max={30} integer nullable value={fields.medium_change_days ?? null}
              onCommit={(value) => setFields({ ...fields, medium_change_days: value })} />
          </label>
        </div>
        <div className="rounded-lg bg-sunken p-3 text-sm">완전 배지: {completeMediumText(fields) || '미정'}</div>
        <details className="rounded-lg border border-line p-3">
          <summary className="cursor-pointer text-sm font-medium">기본 비교 항목의 출처 편집 ({sourceRefs.length})</summary>
          <div className="mt-3 grid gap-3">
            {sourceRefs.map((ref, index) => isAdoptedRef(ref) ? <fieldset key={index} className="grid gap-2 rounded-lg bg-sunken p-3">
              <legend className="text-xs">문헌에서 채택한 근거 · {CULTURE_FIELDS.find((f) => f.key === ref.field)?.label}</legend>
              <SourceRefDetails sourceRef={ref} />
              {isStale(ref) && <p role="alert" className="text-xs text-warning">값을 바꿨으므로 이 문헌 근거는 저장할 때 제거됩니다.</p>}
              <label className="grid gap-1 text-sm">채택 사유 (필수)<textarea className={inputCls} rows={2} maxLength={2000} value={ref.reason ?? ''} onChange={(e) => setSourceRefs(sourceRefs.map((r, i) => i === index ? { ...r, reason: e.target.value } : r))} /></label>
              <button className={dangerBtnCls} onClick={() => setSourceRefs(sourceRefs.filter((_, i) => i !== index))}>근거 제거</button>
            </fieldset> : <fieldset key={index} className="grid gap-2 rounded-lg bg-sunken p-3">
              <legend className="text-xs">항목 근거 {index + 1}</legend>
              <label className="grid gap-1 text-sm">비교 항목<select className={inputCls} value={ref.field} onChange={(e) => setSourceRefs(sourceRefs.map((r, i) => i === index ? { ...r, field: e.target.value as SourceRef['field'] } : r))}>{CULTURE_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}</option>)}</select></label>
              {(['sourceLabel', 'url', 'quote'] as const).map((key) => <label key={key} className="grid gap-1 text-sm">{{ sourceLabel: '출처 이름', url: '원문 URL (없으면 빈칸)', quote: '근거 문장·사용자 제공 보고' }[key]}<textarea className={inputCls} rows={key === 'quote' ? 3 : 1} value={ref[key]} onChange={(e) => setSourceRefs(sourceRefs.map((r, i) => i === index ? { ...r, [key]: e.target.value } : r))} /></label>)}
              <label className="grid gap-1 text-sm">메모 (선택)<textarea className={inputCls} rows={2} maxLength={2000} value={ref.reason ?? ''} onChange={(e) => setSourceRefs(sourceRefs.map((r, i) => i === index ? { ...r, reason: e.target.value } : r))} /></label>
              <button className={dangerBtnCls} onClick={() => setSourceRefs(sourceRefs.filter((_, i) => i !== index))}>근거 제거</button>
            </fieldset>)}
            <button className={btnCls} disabled={sourceRefs.length >= 500} onClick={() => setSourceRefs([...sourceRefs, { field: 'base_medium', sourceLabel: '', url: '', quote: '' }])}>항목 근거 추가</button>
          </div>
        </details>
        <ExecutionPlanEditor value={executionPlan} onChange={setExecutionPlan} />
        </fieldset>
        <div role="group" aria-label="조건 세트 작업" className="flex flex-wrap gap-2">
          <button className={btnCls} disabled={busy || !stored || stored.isActive} onClick={() => guard(() => void action('activate'))}>
            활성화
          </button>
          <button className={btnCls} disabled={busy || !baseline} onClick={() => void save(true)}>
            복제해서 새 세트
          </button>
          <button className={dangerBtnCls} disabled={busy || !stored || stored.isActive}
            onClick={() => { setError(''); setConfirm('delete'); }}>
            삭제
          </button>
        </div>
        {confirm === 'restore' && (
          <Dialog title="저장된 내용 복원" onClose={() => setConfirm(null)} footer={(close) => <>
            <button className={btnCls} onClick={close}>취소</button>
            <button className={primaryBtnCls} onClick={() => { load(stored ?? selected); setConfirm(null); }}>복원</button>
          </>}>
            <p className="text-sm">저장하지 않은 변경사항을 버리고 마지막으로 저장된 내용을 불러옵니다.</p>
          </Dialog>
        )}
        {confirm === 'delete' && (
          <Dialog title="배양 조건 삭제" onClose={() => setConfirm(null)} dismissible={!busy} footer={(close) => <>
            <button className={btnCls} disabled={busy} onClick={close}>취소</button>
            <button className={solidDangerBtnCls} disabled={busy} onClick={() => void action('delete')}>{busy ? '삭제 중…' : '조건 세트 삭제'}</button>
          </>}>
            <p className="text-sm">‘{baseline?.name}’ 조건 세트를 삭제합니다. {dirty && '저장하지 않은 변경사항도 사라집니다. '}삭제한 조건은 복원할 수 없습니다.</p>
            {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
          </Dialog>
        )}
        {evidence && (
          <Dialog title={`${evidence.title} · 출처 근거`} onClose={() => setEvidence(undefined)}
            footer={(close) => <button className={btnCls} onClick={close}>닫기</button>}>
            {sourceRefs.filter((ref) => ref.field === evidence.field).map((ref, i) => (
              <SourceRefDetails key={i} sourceRef={ref} expanded={i === 0} />
            ))}
          </Dialog>
        )}
      </div>
    </div>
  );
}
