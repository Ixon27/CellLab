import { useId } from 'react';
import { Check, ChevronDown, RefreshCw } from 'lucide-react';
import type { EngineId, ModelChoice } from '../../shared/models';
import { catalogModel, cliUpdateAvailable, resolveEffort } from '../../shared/models';
import { effortLabel, engineLabel } from '../labels';
import { useModelCatalog } from '../state/models';
import type { Settings } from '../types';
import { iconBtnCls, inputCls, smallBtnCls } from './Dialog';

export type ModelPatch = { engine?: EngineId } & Partial<Record<EngineId, Partial<Pick<Settings['claude'], 'quickModel' | 'quickEffort'>>>>;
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

export function ModelChooser({ settings, saving, onChange, onConnect }: {
  settings: Settings; saving: boolean; onChange(patch: ModelPatch): void; onConnect(): void;
}) {
  const { catalog, loading, error, refresh } = useModelCatalog(true);
  const group = useId();
  const engine = settings.engine;
  const { quickModel, quickEffort } = settings[engine];
  const info = catalog?.[engine];
  const models = info?.models ?? emptyModels;
  const current = catalogModel(engine, models, quickModel);
  const effective = resolveEffort(quickEffort, current);
  const levels = current?.efforts;
  const cli = info?.cli;
  const updateAvailable = cliUpdateAvailable(cli?.version, cli?.latest);
  const problem = error || info?.error;
  const pick = (value: string) => onChange({
    [engine]: { quickModel: value, quickEffort: resolveEffort(quickEffort, catalogModel(engine, models, value)) },
  });

  return (
    <>
      <div role="radiogroup" aria-label="AI 제공자" className="grid grid-cols-2 gap-1 rounded-lg bg-sunken p-1">
        {providers.map(id => {
          const available = !!(catalog?.[id].cli?.path || catalog?.[id].models.length);
          return (
            <label key={id} title={catalog && !available ? '설치되어 있지 않습니다' : undefined}>
              <input className="peer sr-only" type="radio" name={`${group}-provider`} value={id} checked={engine === id}
                disabled={!available} onChange={() => onChange({ engine: id })} />
              <span className="grid h-8 cursor-pointer place-items-center rounded-md text-[13px] font-medium text-fg-muted peer-checked:bg-raised peer-checked:text-fg peer-checked:shadow-sm peer-focus-visible:outline-2 peer-focus-visible:outline-accent peer-disabled:cursor-default peer-disabled:opacity-50">
                {engineLabel(id)}
              </span>
            </label>
          );
        })}
      </div>

      <div className="mt-2 flex items-center justify-between gap-2 px-1">
        <h2 className="text-xs font-medium text-fg-muted">사용할 모델</h2>
        <span role="status" className="ml-auto text-[11px] text-fg-muted">{saving ? '저장 중…' : ''}</span>
        <button type="button" className={iconBtnCls} title="모델 목록 새로고침" aria-label="모델 목록 새로고침"
          disabled={loading} onClick={() => void refresh()}>
          <RefreshCw size={13} aria-hidden className={loading ? 'animate-spin' : undefined} />
        </button>
      </div>
      {loading && !catalog ? <p role="status" className="px-2 py-3 text-xs text-fg-muted">모델 목록을 읽는 중…</p> : (
        <>
          {problem && <div role="alert" className="space-y-1.5 px-1 py-2 text-xs text-warning">
            <p>{problem}</p><button type="button" className={smallBtnCls} onClick={onConnect}>AI 연결 설정</button>
          </div>}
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
      <details key={engine} className="group mt-2 border-t border-line pt-1.5">
        <summary className="flex min-h-8 cursor-pointer list-none items-center gap-1.5 rounded-md px-1.5 text-xs text-fg-muted hover:bg-hover [&::-webkit-details-marker]:hidden">
          <ChevronDown size={13} aria-hidden className="-rotate-90 group-open:rotate-0" />고급 설정
        </summary>
        <div className="space-y-2 px-1.5 pt-2 pb-1 text-xs text-fg-muted">
          {levels?.length ? (
            <label className="flex items-center justify-between gap-3">작업 강도
              <select className={`${inputCls} w-auto`} value={effective}
                onChange={e => onChange({ [engine]: { quickEffort: e.target.value } })}>
                {!effective && <option value="" disabled>CLI 기본값</option>}
                {levels.map(v => <option key={v} value={v}>{effortLabel(v)}</option>)}
              </select>
            </label>
          ) : <p>{!current ? '모델 정보를 확인하면 작업 강도를 표시합니다.' : '이 모델은 작업 강도를 따로 지정하지 않습니다.'}</p>}
          {cli?.version && <p className="text-[11px]">{engineLabel(engine)} CLI {cli.version}</p>}
          {cli?.path && <p className="break-all select-text text-[11px] text-fg-dim">{cli.path}</p>}
          {updateAvailable && <p className="text-warning">새 CLI 버전 {cli?.latest}이 있습니다. 업데이트 후 모델 목록을 새로고침하세요.</p>}
          {!problem && catalog && providers.some(id => !catalog[id].cli?.path && !catalog[id].models.length) &&
            <button type="button" className={smallBtnCls} onClick={onConnect}>AI 연결 설정</button>}
        </div>
      </details>
    </>
  );
}
