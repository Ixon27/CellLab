import { Eye, EyeOff, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'wouter';
import { CATALOG_CATEGORIES, CATALOG_LABELS, VESSEL_AREA_CM2, type CatalogCategory, type CatalogOption } from '../../shared/catalog';
import { api } from '../api';
import { btnCls, chipCls, Dialog, inputCls, primaryBtnCls, smallIconBtnCls, solidDangerBtnCls } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { invalidateCatalog } from '../state/catalog';
import { LoadError, PageHeader } from '../components/Workbench';

export function Catalog() {
  const [category, setCategory] = useState<CatalogCategory>('base_medium');
  const [read, setRead] = useState<{ category: CatalogCategory; revision: number; items: CatalogOption[] | null; error: boolean } | null>(null);
  const [revisions, setRevisions] = useState<Partial<Record<CatalogCategory, number>>>({});
  const [drafts, setDrafts] = useState<Partial<Record<CatalogCategory, string>>>({});
  const [pending, setPending] = useState<Partial<Record<CatalogCategory, boolean>>>({});
  const [deleting, setDeleting] = useState<CatalogOption | null>(null);
  const [deleteError, setDeleteError] = useState(false);
  const toast = useToast();

  const revision = revisions[category] ?? 0;
  const result = read?.category === category && read.revision === revision ? read : null;
  const items = result?.items ?? null;
  const busy = pending[category] ?? false;
  const draft = drafts[category] ?? '';
  const setDraft = (value: string) => setDrafts((values) => ({ ...values, [category]: value }));
  const reload = () => setRevisions((values) => ({ ...values, [category]: (values[category] ?? 0) + 1 }));

  useEffect(() => {
    const request = new AbortController();
    void api<CatalogOption[]>(`/api/catalog?category=${category}&all=1`, { signal: request.signal }).then(
      (items) => {
        if (!request.signal.aborted) setRead({ category, revision, items, error: false });
      },
      () => {
        if (!request.signal.aborted) setRead({ category, revision, items: null, error: true });
      },
    );
    return () => request.abort();
  }, [category, revision]);

  const run = async (action: () => Promise<unknown>, reportError = true) => {
    if (busy) return false;
    setPending((values) => ({ ...values, [category]: true }));
    try {
      await action();
      invalidateCatalog(category);
      reload();
      return true;
    } catch (e) {
      if (reportError) toast(`${CATALOG_LABELS[category]}: ${(e as Error).message}`, { tone: 'error' });
      return false;
    } finally {
      setPending((values) => ({ ...values, [category]: false }));
    }
  };

  const add = async () => {
    if (await run(() => api('/api/catalog', { method: 'POST', json: { category, label: draft } }))) setDraft('');
  };

  const remove = async (item: CatalogOption) => {
    setDeleteError(false);
    if (await run(() => api(`/api/catalog/${item.id}`, { method: 'DELETE' }), false)) setDeleting(null);
    else setDeleteError(true);
  };

  return (
    <div className="workbench-page">
      <PageHeader
        title="입력 선택지"
        note={<>기록 입력창의 드롭다운에 표시되는 이름입니다. 제조사나 카탈로그 번호 등 실제 사양은 <Link href="/lab-products" className="text-accent hover:underline">제품·용품</Link>에서 관리하세요.</>}
      />
      <div className="max-w-3xl">
        <div role="tablist" aria-label="분류" className="flex flex-wrap gap-1.5">
          {CATALOG_CATEGORIES.map((c) => (
            <button key={c} role="tab" aria-selected={c === category} className={chipCls(c === category)} onClick={() => {
              if (c !== category) {
                setRead(null);
                setCategory(c);
              }
            }}>
              {CATALOG_LABELS[c]}
            </button>
          ))}
        </div>
        <p className="mt-3 text-[12px] text-fg-muted">숨긴 항목은 드롭다운에서만 빠지며 다시 표시할 수 있습니다. 기본 항목은 삭제할 수 없습니다.</p>
        <form
          className="mt-4 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (draft.trim()) void add();
          }}
        >
          <input
            className={inputCls}
            aria-label="새 항목"
            placeholder={`${CATALOG_LABELS[category]} 항목 추가`}
            value={draft}
            maxLength={120}
            disabled={busy}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className={`${primaryBtnCls} shrink-0`} disabled={busy || !draft.trim()}>
            항목 추가
          </button>
        </form>
        {category === 'vessel' && (
          <p className="mt-2 text-[12px] text-fg-dim">세포 수 계산의 배양 면적은 Corning 기준값이며 제조사별로 다릅니다.</p>
        )}
        <ul className="workbench-panel mt-4 divide-y divide-line" aria-label={`${CATALOG_LABELS[category]} 입력 선택지`}>
          {result?.error ? (
            <li className="px-4"><LoadError message="입력 선택지를 불러오지 못했습니다." onRetry={reload} /></li>
          ) : items === null ? (
            <li className="px-4 py-3 text-[13px] text-fg-muted" role="status">불러오는 중…</li>
          ) : items.length === 0 ? (
            <li className="px-4 py-3 text-[13px] text-fg-muted">이 분류에 등록된 항목이 없습니다.</li>
          ) : null}
          {items?.map((item) => (
            <li key={item.id} className={`flex items-center gap-3 px-4 py-2 ${item.hidden ? 'opacity-55' : ''}`}>
              <span className="min-w-0 flex-1 truncate text-[13.5px] text-fg">
                {item.label}
                {category === 'vessel' && VESSEL_AREA_CM2[item.label] !== undefined && (
                  <span className="ml-2 text-[12px] text-fg-dim">{VESSEL_AREA_CM2[item.label]} cm²</span>
                )}
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] ${item.builtin ? 'bg-sunken text-fg-muted' : 'bg-accent-soft text-accent'}`}
              >
                {item.builtin ? '기본' : '사용자'}
              </span>
              {item.hidden && <span className="text-[11px] text-fg-muted">숨김</span>}
              <button
                className={smallIconBtnCls}
                disabled={busy}
                aria-label={item.hidden ? `${item.label} 다시 보이기` : `${item.label} 숨기기`}
                title={item.hidden ? '다시 보이기' : '숨기기'}
                onClick={() => void run(() => api(`/api/catalog/${item.id}`, { method: 'PUT', json: { hidden: !item.hidden } }))}
              >
                {item.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
              {!item.builtin && (
                <button
                  className={smallIconBtnCls}
                  disabled={busy}
                  aria-label={`${item.label} 삭제`}
                  title="영구 삭제"
                  onClick={() => {
                    setDeleteError(false);
                    setDeleting(item);
                  }}
                >
                  <Trash2 size={14} className="text-danger" />
                </button>
              )}
            </li>
          ))}
        </ul>
      </div>
      {deleting && (
        <Dialog
          title="입력 선택지 삭제"
          onClose={() => setDeleting(null)}
          dismissible={!busy}
          footer={(close) => (
            <>
              <button className={btnCls} onClick={close} disabled={busy}>취소</button>
              <button className={solidDangerBtnCls} onClick={() => void remove(deleting)} disabled={busy}>
                {busy ? '삭제 중…' : deleteError ? '다시 삭제' : '영구 삭제'}
              </button>
            </>
          )}
        >
          <p className="text-[13px] text-fg">‘{deleting.label}’ 선택지를 삭제할까요? 삭제는 되돌릴 수 없고 이미 저장된 기록은 바뀌지 않습니다.</p>
          {deleteError && <p role="alert" className="mt-2 text-[13px] text-danger">선택지를 삭제하지 못했습니다.</p>}
        </Dialog>
      )}
    </div>
  );
}
