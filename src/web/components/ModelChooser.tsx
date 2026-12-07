import { useId } from 'react';
import { Check, ChevronDown, RefreshCw } from 'lucide-react';
import type { EngineId, ModelChoice } from '../../shared/models';
import { catalogModel, cliUpdateAvailable, resolveEffort } from '../../shared/models';
import { effortLabel, engineLabel } from '../labels';
import { providerConnectionLabel, refreshProvider, useModelCatalog, useModelPreferences, useProviderStatuses, type ModelFailure } from '../state/models';
import type { Settings } from '../types';
import { iconBtnCls, inputCls, smallBtnCls } from './Dialog';

const providers: EngineId[] = ['claude', 'codex'];
const emptyModels: ModelChoice[] = [];

function ModelRow({ group, value, label, description, note, selected, disabled, onChange }: {
  group: string; value: string; label: string; description?: string; note?: string;
  selected: boolean; disabled?: boolean; onChange(value: string): void;
}) {
  return (
    <label className="relative block" title={description}>
      <input type="radio" name={group} value={value} aria-label={label} checked={selected} disabled={disabled}
        onChange={() => onChange(value)} className="peer sr-only" />
      <span className="flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2.5 py-1.5 text-[13px] hover:bg-hover peer-checked:bg-accent-soft peer-focus-visible:outline-2 peer-focus-visible:outline-accent peer-disabled:cursor-default peer-disabled:opacity-60">
        <span className="min-w-0 flex-1"><span className="block break-words">{label}</span>
          {note && <span className="block text-[11px] text-fg-muted">{note}</span>}
        </span>
        {selected && <Check size={15} aria-hidden className="shrink-0 text-accent" />}
      </span>
    </label>
  );
}

function SaveFailure({ failure, label, onRetry }: { failure?: ModelFailure; label: string; onRetry(): void }) {
  if (!failure) return null;
  return <div className="space-y-1.5 px-1 py-1.5 text-xs text-danger">
    <p role="alert" className="break-words">{label}: 저장하지 못했습니다. {failure.message}</p>
    <button type="button" className={smallBtnCls} aria-label={`${label} 저장 다시 시도`} onClick={onRetry}>저장 다시 시도</button>
  </div>;
}

export function ModelChooser({ settings, onConnect }: {
  settings: Settings; onConnect(engine: EngineId): void;
}) {
  const { catalog, loading, error, refresh } = useModelCatalog(true);
  const group = useId();
  const engine = settings.engine;
  const slot = `${engine}:quick` as const;
  const { change, retry, failures, pending } = useModelPreferences();
  const failure = failures.get(slot);
  const failedModel = failure?.patch[engine]?.quickModel;
  const desktop = !!window.cellLabDesktop;
  const statuses = useProviderStatuses(desktop);
  const provider = statuses[engine];
  const { quickModel, quickEffort } = settings[engine];
  const info = catalog?.[engine];
  const models = info?.models ?? emptyModels;
  const current = catalogModel(engine, models, quickModel);
  const effective = resolveEffort(quickEffort, current);
  const levels = current?.efforts;
  const cli = info?.cli;
  const updateAvailable = cliUpdateAvailable(cli?.version, cli?.latest);
  const problem = error || info?.error;
  const modelLabel = quickModel === '' ? 'CLI 기본 모델' : current?.label ?? quickModel;
  const browserStatus = cli?.path ? 'CLI 설치됨 · 로그인 확인 불가'
    : cli ? 'CLI 설치 필요' : '이 화면에서 로그인 확인 불가';
  const pick = (value: string) => void change(slot, {
    [engine]: { quickModel: value, quickEffort: resolveEffort(quickEffort, catalogModel(engine, models, value)) },
  });

  return (
    <>
      <div role="radiogroup" aria-label="AI 제공자" className="grid grid-cols-2 gap-1 rounded-lg bg-sunken p-1">
        {providers.map(id => {
          const available = statuses[id].status?.installed ?? !!(catalog?.[id].cli?.path || catalog?.[id].models.length);
          return (
            <label key={id}>
              <input className="peer sr-only" type="radio" name={`${group}-provider`} value={id} checked={engine === id}
                disabled={!available && engine !== id} onChange={() => void change('engine', { engine: id })} />
              <span className="grid h-8 cursor-pointer place-items-center rounded-md text-[13px] font-medium text-fg-muted peer-checked:bg-raised peer-checked:text-fg peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-accent peer-disabled:cursor-default peer-disabled:opacity-50">
                {engineLabel(id)}
              </span>
            </label>
          );
        })}
      </div>
      <SaveFailure failure={failures.get('engine')} label="AI 제공자" onRetry={() => void retry('engine')} />
      <div className="mt-2 rounded-md bg-surface px-2 py-2">
        <p className="break-words text-[13px] font-medium text-fg">{engineLabel(engine)} · {modelLabel}</p>
        {quickModel === '' && current && <p className="break-words text-xs text-fg-muted">CLI 목록의 기본값: {current.label}</p>}
        {current?.resolvedModel && current.resolvedModel !== current.label &&
          <p className="break-words text-xs text-fg-muted">CLI가 보고한 버전: {current.resolvedModel}</p>}
        <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <p role="status" className="text-xs text-fg-muted">{desktop ? providerConnectionLabel(provider) : browserStatus}</p>
          <button type="button" className={smallBtnCls} onClick={() => onConnect(engine)}>AI 연결 설정</button>
        </div>
        {desktop && provider.error && <div className="mt-1 space-y-1 text-xs text-danger">
          <p role="alert">{provider.error}</p>
          <button type="button" className={smallBtnCls} disabled={provider.loading} onClick={() => void refreshProvider(engine)}>연결 상태 다시 확인</button>
        </div>}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 px-1">
        <h2 className="text-xs font-medium text-fg-muted">사용할 모델</h2>
        <span role="status" className="ml-auto text-xs text-fg-muted">{pending.size ? '저장 중…' : ''}</span>
        <button type="button" className={iconBtnCls} title="모델 목록 새로고침" aria-label="모델 목록 새로고침"
          disabled={loading} onClick={() => void refresh()}>
          <RefreshCw size={13} aria-hidden className={loading ? 'animate-spin' : undefined} />
        </button>
      </div>
      {failedModel !== undefined && <SaveFailure failure={failure} label={failedModel === '' ? 'CLI 기본 모델' : catalogModel(engine, models, failedModel)?.label ?? failedModel} onRetry={() => void retry(slot)} />}
      {loading && !catalog ? <p role="status" className="px-2 py-3 text-xs text-fg-muted">모델 목록을 읽는 중…</p> : (
        <>
          {problem && <p role="alert" className="break-words px-1 py-2 text-xs text-danger">모델 목록을 확인하지 못했습니다. {problem}</p>}
          <div role="radiogroup" aria-label="사용할 모델" className="max-h-64 space-y-0.5 overflow-y-auto p-0.5">
            {engine === 'codex' && <ModelRow group={group} value="" label="CLI 기본 모델" description="Codex가 정한 모델"
              selected={quickModel === ''} disabled={!models.length} onChange={pick} />}
            {models.map(m => <ModelRow key={m.value} group={group} value={m.value} label={m.label} description={m.description}
              selected={m.value === quickModel} onChange={pick} />)}
            {quickModel && !current && <ModelRow group={group} value={quickModel} label={quickModel} selected disabled onChange={pick}
              note={problem ? '저장된 모델 · 목록 확인 불가' : '저장된 모델 · 현재 목록에 없음'} />}
          </div>
        </>
      )}
      {failure && failedModel === undefined && <SaveFailure failure={failure} label="작업 강도" onRetry={() => void retry(slot)} />}
      <details key={engine} className="group mt-2 border-t border-line pt-1.5">
        <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-md px-1.5 text-xs text-fg-muted hover:bg-hover [&::-webkit-details-marker]:hidden">
          <ChevronDown size={13} aria-hidden className="-rotate-90 group-open:rotate-0" />상세/고급
        </summary>
        <div className="space-y-2 px-1.5 pt-2 pb-1 text-xs text-fg-muted">
          {levels?.length ? (
            <label className="flex items-center justify-between gap-3">작업 강도
              <select className={`${inputCls} w-auto`} value={effective} disabled={pending.has(slot)}
                onChange={e => void change(slot, { [engine]: { quickEffort: e.target.value } })}>
                {!effective && <option value="" disabled>CLI 기본값</option>}
                {levels.map(v => <option key={v} value={v}>{effortLabel(v)}</option>)}
              </select>
            </label>
          ) : <p>{!current ? '모델 정보를 확인하면 작업 강도를 표시합니다.' : '이 모델은 작업 강도를 따로 지정하지 않습니다.'}</p>}
          {cli?.version && <p>{engineLabel(engine)} CLI {cli.version}</p>}
          {cli?.path && <p className="break-all select-text">{cli.path}</p>}
          {updateAvailable && <p className="text-warning">새 CLI 버전 {cli?.latest}이 있습니다. 업데이트 후 모델 목록을 새로고침하세요.</p>}
        </div>
      </details>
    </>
  );
}
