import { useEffect, useId, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { engineLabel } from '../labels';
import type { EngineId } from '../../shared/models';
import { useModelPreferences } from '../state/models';
import { smallBtnCls } from './Dialog';
import { ModelChooser } from './ModelChooser';

export function AiPicker() {
  const { settings, loadError, load } = useModelPreferences();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const engine = settings?.engine;
  const model = settings && (settings[settings.engine].quickModel || 'CLI 기본 모델');

  useEffect(() => {
    if (!open) return;
    void load();
    const dismissOutside = (e: Event) => {
      if (e.target instanceof Node && !wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
    };
  }, [open, load]);

  const openConnections = (provider?: EngineId) => {
    triggerRef.current?.focus();
    setOpen(false);
    window.dispatchEvent(new CustomEvent('celllab-open-provider-settings', { detail: provider }));
  };

  return (
    <div ref={wrapRef} className="no-drag relative inline-flex shrink-0" onKeyDown={e => {
      if (!open || e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      triggerRef.current?.focus();
    }}>
      <button
        type="button" ref={triggerRef}
        className="inline-flex h-8 min-w-0 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium text-fg-muted hover:bg-hover hover:text-fg aria-expanded:bg-sunken aria-expanded:text-fg"
        aria-label="AI 모델" title={engine && model ? `${engineLabel(engine)} · ${model}` : 'AI 모델 설정'}
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(v => !v)}
      >
        <SlidersHorizontal size={16} className="shrink-0" aria-hidden />
        <span>AI 모델</span>
        {model && <span className="hidden max-w-[7rem] truncate border-l border-line pl-1.5 lg:inline">{model}</span>}
      </button>
      {open && (
        <section id={panelId} aria-label="AI 모델 설정"
          className="cell-model-menu absolute top-[calc(100%+8px)] right-0 z-[70] max-h-[calc(100dvh-60px)] w-[min(340px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-xl border border-line p-3 shadow-pop">
          {loadError && (
            <div className="space-y-2 p-1 text-xs text-danger">
              <p role="alert">모델 설정을 불러오지 못했습니다. {loadError}</p>
              <button type="button" className={smallBtnCls} onClick={() => void load()}>설정 다시 불러오기</button>
              {!engine && <button type="button" className={smallBtnCls} onClick={() => openConnections()}>AI 연결 설정</button>}
            </div>
          )}
          {settings ? (
            <ModelChooser settings={settings} onConnect={openConnections} />
          ) : !loadError && <p role="status" className="p-2 text-xs text-fg-muted">모델 설정을 읽는 중…</p>}
        </section>
      )}
    </div>
  );
}
