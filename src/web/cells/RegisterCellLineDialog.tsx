import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CellLineDto, CellosaurusHit, CellosaurusInfo } from '../../shared/cell-line';
import { api } from '../api';
import { Dialog, inputCls, btnCls, primaryBtnCls } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { requestEditTransition, usePendingEdit } from '../state/edit-transition';
import { CellLineInfoForm } from './CellLineInfoForm';
import { cellLinePayload, createCellLineDraft, hasCellLineChanges, type CellLineDraft } from './cell-line-draft';

export function RegisterCellLineDialog({ onClose, onCreated, onSaved }: {
  onClose(): void;
  onCreated(line: CellLineDto): void;
  onSaved?(): void;
}) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<CellosaurusHit[]>([]);
  const [form, setForm] = useState<CellLineDraft | null>(null);
  const [nameError, setNameError] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const saving = useRef<Promise<CellLineDto | null> | null>(null);
  const active = useRef(false);
  const toast = useToast();
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    let alive = true;
    const timer = setTimeout(() => {
      if (q.trim().length < 2) {
        setHits([]);
        return;
      }
      api<CellosaurusHit[]>(`/api/cellosaurus/search?q=${encodeURIComponent(q)}`)
        .then((v) => {
          if (alive) setHits(v);
        })
        .catch((e) => {
          if (alive) toast(String(e), { tone: 'error' });
        });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [q, toast]);
  async function select(ac: string) {
    setBusy(true);
    try {
      const { ac: cellosaurusAc, ...info } = await api<CellosaurusInfo>(`/api/cellosaurus/${ac}`);
      if (active.current) setForm(createCellLineDraft({ ...info, cellosaurusAc }));
    } catch (e) {
      if (active.current) toast(String(e), { tone: 'error' });
    } finally {
      if (active.current) setBusy(false);
    }
  }
  async function persist(): Promise<CellLineDto | null> {
    if (saving.current) return saving.current;
    if (!form) return null;
    const payload = cellLinePayload(form);
    if (!payload) {
      setNameError(true);
      return null;
    }
    setBusy(true);
    setSaveError(null);
    const operation = api<CellLineDto>('/api/cell-lines', { method: 'POST', json: payload })
      .catch((error: unknown) => {
        if (active.current) setSaveError(error instanceof Error ? error.message : String(error));
        return null;
      })
      .then(line => {
        saving.current = null;
        if (!active.current) return line;
        if (line) {
          // Both the draft and dismissal lock must be settled before a guarded close resumes.
          flushSync(() => {
            setForm(null);
            setBusy(false);
          });
          onSaved?.();
          toast('세포주를 등록했습니다');
        } else {
          setBusy(false);
        }
        return line;
      });
    saving.current = operation;
    return operation;
  }
  const guard = usePendingEdit({
    dirty: form !== null && hasCellLineChanges(form),
    save: async () => (await persist()) !== null,
    discard: () => {
      setForm(current => current && { ...current, value: current.baseline });
      setNameError(false);
      setSaveError(null);
    },
    label: '세포주 등록',
  });
  return (
    <Dialog
      title="세포주 등록"
      width={780}
      onClose={onClose}
      onRequestClose={guard}
      dismissible={!saving.current}
      footer={close => (
        <>
          <button type="button" className={btnCls} disabled={!!saving.current} onClick={close}>
            취소
          </button>
          <button type="button" className={primaryBtnCls} disabled={!form || busy} onClick={async () => {
            const line = await persist();
            if (line && active.current) requestEditTransition(() => onCreated(line));
          }}>
            {saving.current ? '저장 중…' : '저장'}
          </button>
        </>
      )}
    >
      {!form ? (
        <div className="grid gap-3">
          <input
            aria-label="Cellosaurus 검색"
            placeholder="Cellosaurus에서 세포주 검색"
            className={inputCls}
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {hits.map((h) => (
            <button disabled={busy} className="rounded-lg border border-line p-3 text-left" key={h.ac} onClick={() => select(h.ac)}>
              <strong>{h.name}</strong> · {h.ac}
              <div className="text-sm text-fg-muted">
                {h.species} · {h.category}
              </div>
            </button>
          ))}
          <button type="button" className={btnCls} disabled={busy} onClick={() => setForm(createCellLineDraft())}>
            Cellosaurus 없이 직접 입력
          </button>
        </div>
      ) : (
        <fieldset disabled={busy} className="min-w-0">
          <CellLineInfoForm value={form.value} nameError={nameError} onChange={value => {
            if (value.name !== form.value.name) setNameError(false);
            setSaveError(null);
            setForm({ ...form, value });
          }} />
          {saveError && <p role="alert" className="mt-3 text-sm text-danger">{saveError}</p>}
        </fieldset>
      )}
    </Dialog>
  );
}
