import { useEffect, useState } from 'react';
import { catalogModel, preferredEffort, resolveEffort } from '../../shared/models';
import { api } from '../api';
import { effortLabel, engineLabel } from '../labels';
import { useModelCatalog } from '../state/models';
import type { Settings } from '../types';

/** Planned requests, not a token/cost estimate or a claim about hidden reasoning. */
export function AiUsageNotice({ requests, detail }: { requests?: number; detail?: string }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const { catalog } = useModelCatalog();
  useEffect(() => {
    const read = new AbortController();
    void api<Settings>('/api/settings', { signal: read.signal }).then(s => { if (!read.signal.aborted) setSettings(s); }).catch(() => {});
    const changed = (event: Event) => { read.abort(); setSettings((event as CustomEvent<Settings>).detail); };
    window.addEventListener('celllab-model-settings', changed);
    return () => { read.abort(); window.removeEventListener('celllab-model-settings', changed); };
  }, []);
  const engine = settings?.engine;
  const selected = engine && settings ? settings[engine] : null;
  const value = selected?.quickModel ?? '';
  const choice = engine ? catalogModel(engine, catalog?.[engine].models ?? [], value) : undefined;
  const requested = selected ? preferredEffort(selected.quickEffort, 'quick') : '';
  const effort = resolveEffort(requested, choice);
  return <aside aria-label="AI 실행 안내" className="rounded-lg border border-line bg-sunken/50 px-3 py-2 text-[12px] leading-relaxed text-fg-muted">
    <p className="font-medium text-fg">사용할 모델 · {engine ? `${engineLabel(engine)} · ${choice?.label ?? (value || 'CLI 기본 모델')}${effort ? ` · 작업 강도 ${effortLabel(effort)}` : ''}` : '모델 설정 확인 중'}</p>
    <p>{requests !== undefined ? `새 생성 기본 ${requests}회 요청. ` : ''}{detail} 응답 형식 보정 등으로 추가 요청이 발생할 수 있습니다. 실제 사용량은 자료 길이·모델에 따라 달라지며, 잔여 한도·비용 예측이 아닙니다.</p>
  </aside>;
}
