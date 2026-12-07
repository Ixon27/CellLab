import { useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { CellLineDto, CellosaurusHit, CellosaurusInfo } from '../../shared/cell-line';
import { api } from '../api';
import { Dialog, inputCls, btnCls, primaryBtnCls, solidDangerBtnCls } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { requestEditTransition, usePendingEdit } from '../state/edit-transition';
import { CellLineInfoForm } from './CellLineInfoForm';
import { cellLinePayload, hasCellLineChanges } from './cell-line-draft';
import { initialRegistrationLookup, registrationLookup } from './registration-lookup';

export function RegisterCellLineDialog({ onClose, onCreated, onSaved }: {
  onClose(): void;
  onCreated(line: CellLineDto): void;
  onSaved?(): void;
}) {
  const [{ query, request, results, lookup, form, confirmBack }, dispatch] = useReducer(registrationLookup, initialRegistrationLookup);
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
  const searchKey = query.trim();
  useEffect(() => {
    if (searchKey.length < 2) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      void api<CellosaurusHit[]>(`/api/cellosaurus/search?q=${encodeURIComponent(searchKey)}`, { signal })
        .then(hits => {
          if (!signal.aborted) dispatch({ type: 'results', request, hits });
        })
        .catch(error => {
          if (!signal.aborted) dispatch({ type: 'searchError', request, message: error instanceof Error ? error.message : String(error) });
        });
    }, 300);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [request, searchKey]);
  useEffect(() => {
    if (lookup?.status !== 'loading') return;
    const { ac } = lookup;
    const controller = new AbortController();
    const { signal } = controller;
    void api<CellosaurusInfo>(`/api/cellosaurus/${encodeURIComponent(ac)}`, { signal })
      .then(info => {
        if (!signal.aborted) dispatch({ type: 'loaded', request, ac, info });
      })
      .catch(error => {
        if (!signal.aborted) dispatch({ type: 'lookupError', request, ac, message: error instanceof Error ? error.message : String(error) });
      });
    return () => controller.abort();
  }, [lookup, request]);
  function clearFormErrors() {
    setNameError(false);
    setSaveError(null);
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
            dispatch({ type: 'form', form: null });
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
  const dirty = form !== null && hasCellLineChanges(form);
  const guard = usePendingEdit({
    dirty,
    save: async () => (await persist()) !== null,
    discard: () => {
      if (form) dispatch({ type: 'form', form: { ...form, value: form.baseline } });
      clearFormErrors();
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
          <div>
            <input
              aria-label="Cellosaurus 검색"
              placeholder="Cellosaurus에서 세포주 검색"
              className={inputCls}
              value={query}
              autoFocus
              onChange={(e) => dispatch({ type: 'query', query: e.target.value })}
            />
            <div role="status" className="text-sm text-fg-muted not-empty:mt-2">
              {results.status === 'loading' ? 'Cellosaurus 검색 중…'
                : lookup?.status === 'loading' ? '선택한 세포주 정보를 불러오는 중…'
                : results.status === 'ready' && !results.hits.length ? '검색 결과가 없습니다.'
                : null}
            </div>
          </div>
          {results.status === 'error' && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-danger">검색하지 못했습니다. {results.message}</p>
              <button type="button" className={btnCls} onClick={() => dispatch({ type: 'retry' })}>검색 다시 시도</button>
            </div>
          )}
          {lookup?.status === 'error' && (
            <div className="space-y-2">
              <p role="alert" className="text-sm text-danger">선택한 세포주 정보를 불러오지 못했습니다. {lookup.message}</p>
              <button type="button" className={btnCls}
                onClick={() => dispatch({ type: 'pick', request, ac: lookup.ac })}>세포주 정보 다시 불러오기</button>
            </div>
          )}
          {results.status === 'ready' && results.hits.map((h) => (
            <button type="button" disabled={lookup?.status === 'loading'} className="rounded-lg border border-line p-3 text-left"
              key={h.ac} onClick={() => dispatch({ type: 'pick', request, ac: h.ac })}>
              <strong>{h.name}</strong> · {h.ac}
              <div className="text-sm text-fg-muted">
                {h.species} · {h.category}
              </div>
            </button>
          ))}
          <button type="button" className={btnCls} onClick={() => dispatch({ type: 'manual' })}>
            Cellosaurus 없이 직접 입력
          </button>
        </div>
      ) : (
        <fieldset disabled={busy} className="min-w-0">
          <button type="button" className={`${btnCls} mb-4`} autoFocus onClick={() => {
            if (!dirty) clearFormErrors();
            dispatch({ type: 'back' });
          }}>
            검색 결과로 돌아가기
          </button>
          <CellLineInfoForm value={form.value} nameError={nameError} onChange={value => {
            if (value.name !== form.value.name) setNameError(false);
            setSaveError(null);
            dispatch({ type: 'form', form: { ...form, value } });
          }} />
          {saveError && <p role="alert" className="mt-3 text-sm text-danger">{saveError}</p>}
        </fieldset>
      )}
      {confirmBack && (
        <Dialog title="등록 양식의 변경을 버릴까요?" onClose={() => dispatch({ type: 'keepEditing' })} footer={close => (
          <>
            <button type="button" className={btnCls} onClick={close}>계속 편집</button>
            <button type="button" className={solidDangerBtnCls} onClick={() => {
              clearFormErrors();
              dispatch({ type: 'form', form: null });
            }}>변경 버리고 돌아가기</button>
          </>
        )}>
          <p className="text-sm text-fg-muted">검색 결과로 돌아가면 이 양식에서 입력한 내용이 저장되지 않습니다.</p>
        </Dialog>
      )}
    </Dialog>
  );
}
