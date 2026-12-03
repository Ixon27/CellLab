import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { api } from '../api';
import type { Settings } from '../types';
import type { EngineId } from '../../shared/models';
import { refreshCatalogAfterProviderChange } from '../state/models';
import { smallBtnCls } from './Dialog';
import { ModelChooser, type ModelPatch } from './ModelChooser';
import { useToast } from './Toast';

function applyPatch(s: Settings, p: ModelPatch): Settings {
  return { ...s, ...p, claude: p.claude ? { ...s.claude, ...p.claude } : s.claude, codex: p.codex ? { ...s.codex, ...p.codex } : s.codex };
}

/** Keep writes alive when the popover closes; only the open panel needs model metadata. */
export function AiPicker({ onOpenSettings }: { onOpenSettings(): void }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const readRevision = useRef(0);
  const savedRef = useRef<Settings | null>(null);
  const pendingRef = useRef<ModelPatch[]>([]);
  const toast = useToast();

  const loadSettings = useCallback(async () => {
    if (pendingRef.current.length) return;
    const read = ++readRevision.current;
    setLoadError('');
    try {
      const s = await api<Settings>('/api/settings');
      if (read !== readRevision.current) return;
      savedRef.current = s;
      setSettings(s);
      window.dispatchEvent(new CustomEvent('celllab-model-settings', { detail: s }));
    } catch (e) {
      if (read === readRevision.current) setLoadError(e instanceof Error ? e.message : '모델 설정을 읽지 못했습니다.');
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    const watchers = new Map<EngineId, number>();
    const onProviderChanged = () => {
      void loadSettings();
      void refreshCatalogAfterProviderChange();
    };
    const watchProvider = async (engine: EngineId) => {
      try {
        const status = await api<{ operation: { state: string } | null }>(`/api/providers/${engine}`);
        if (disposed) return;
        if (status.operation?.state === 'running') {
          watchers.set(engine, window.setTimeout(() => void watchProvider(engine), 2000));
          return;
        }
      } catch { /* Reopening AI 연결 can refresh a failed status check. */ }
      watchers.delete(engine);
      if (!disposed) onProviderChanged();
    };
    const onProviderStarted = (event: Event) => {
      const engine = (event as CustomEvent<EngineId>).detail;
      if ((engine !== 'claude' && engine !== 'codex') || watchers.has(engine)) return;
      watchers.set(engine, 0);
      void watchProvider(engine);
    };
    window.addEventListener('celllab-provider-changed', onProviderChanged);
    window.addEventListener('celllab-provider-started', onProviderStarted);
    return () => {
      disposed = true;
      readRevision.current++;
      for (const timer of watchers.values()) clearTimeout(timer);
      window.removeEventListener('celllab-provider-changed', onProviderChanged);
      window.removeEventListener('celllab-provider-started', onProviderStarted);
    };
  }, [loadSettings]);

  useEffect(() => {
    if (!open) return;
    void loadSettings();
    const dismissOutside = (e: Event) => {
      if (e.target instanceof Node && !wrapRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismissOutside);
    document.addEventListener('focusin', dismissOutside);
    return () => {
      document.removeEventListener('pointerdown', dismissOutside);
      document.removeEventListener('focusin', dismissOutside);
    };
  }, [open, loadSettings]);

  const patch = (p: ModelPatch) => {
    readRevision.current++;
    pendingRef.current.push(p);
    const update = () => {
      if (savedRef.current) {
        const current = pendingRef.current.reduce(applyPatch, savedRef.current);
        setSettings(current);
        window.dispatchEvent(new CustomEvent('celllab-model-settings', { detail: current }));
      }
    };
    update();
    if (pendingRef.current.length > 1) return;
    setSaving(true);
    void (async () => {
      while (pendingRef.current.length) {
        const next = pendingRef.current[0];
        try {
          savedRef.current = await api<Settings>('/api/settings', { method: 'PUT', json: next });
        } catch (e) {
          toast(`모델 설정을 저장하지 못했습니다. ${e instanceof Error ? e.message : '다시 선택해 주세요.'}`, { tone: 'error' });
        }
        pendingRef.current.shift();
        update();
      }
      setSaving(false);
    })();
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
        className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 text-[13px] font-medium text-fg-muted hover:bg-hover hover:text-fg aria-expanded:bg-sunken aria-expanded:text-fg"
        aria-expanded={open} aria-controls={open ? panelId : undefined}
        onClick={() => setOpen(v => !v)}
      >
        <SlidersHorizontal size={16} aria-hidden /> AI 모델
      </button>
      {open && (
        <section id={panelId} aria-label="AI 모델 설정"
          className="cell-model-menu absolute top-[calc(100%+8px)] right-0 z-[70] max-h-[calc(100dvh-60px)] w-[min(340px,calc(100vw-24px))] overflow-y-auto overscroll-contain rounded-xl border border-line p-3 shadow-pop">
          {loadError ? (
            <div role="alert" className="space-y-2 p-1 text-xs text-danger">
              <p>{loadError}</p><button type="button" className={smallBtnCls} onClick={() => void loadSettings()}>다시 시도</button>
            </div>
          ) : settings ? (
            <ModelChooser settings={settings} saving={saving} onChange={patch} onConnect={() => {
              triggerRef.current?.focus();
              setOpen(false);
              onOpenSettings();
            }} />
          ) : <p role="status" className="p-2 text-xs text-fg-muted">모델 설정을 읽는 중…</p>}
        </section>
      )}
    </div>
  );
}
