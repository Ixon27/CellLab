import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useSearch } from 'wouter/use-browser-location';
import { BookOpen, FileUp, Plus, Search } from 'lucide-react';
import type { ProtocolProvenance } from '../../shared/protocol';
import { api } from '../api';
import { btnCls, Dialog, Field, inputCls, primaryBtnCls } from '../components/Dialog';
import { ProtocolDocumentEditor } from '../components/ProtocolDocumentEditor';
import { PageHeader } from '../components/Workbench';
import { useApiResource } from '../state/useApiResource';
import { requestEditTransition, usePendingEdit } from '../state/edit-transition';
import { protocolLibraryFilters, protocolLibraryHref } from '../state/protocolLibraryNavigation';

export const PROTOCOL_CATEGORIES = [
  { value: 'culture_sop', label: '배양 SOP' },
  { value: 'western', label: 'Western blot' },
  { value: 'bradford', label: 'Bradford' },
  { value: 'protein', label: '단백질' },
  { value: 'other', label: '기타' },
] as const;
export interface ProtocolSummary {
  id: string;
  title: string;
  category: string;
  version: string;
  status: 'draft' | 'confirmed';
  builtin: number;
  updated_at: string;
  provenance: ProtocolProvenance;
}
export interface ProtocolDocument extends ProtocolSummary {
  body_md: string;
  source_file: string | null;
  created_at: string;
}

export function Protocols() {
  const { query, category } = protocolLibraryFilters(new URLSearchParams(useSearch()));
  const filter = PROTOCOL_CATEGORIES.some((item) => item.value === category) ? category : '';
  const { data: library, error, loading, reload } = useApiResource<ProtocolSummary[]>('/api/protocols');
  const [creating, setCreating] = useState(false);
  const [initialKind, setInitialKind] = useState('other');
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('other');
  const [body, setBody] = useState('');
  const [pendingImport, setPendingImport] = useState<{ file: File; category: string } | null>(null);
  const [createError, setCreateError] = useState('');
  const [importError, setImportError] = useState('');
  const sendingFile = useRef(false);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [, navigate] = useLocation();

  const detailHref = (id: string) => protocolLibraryHref(`/protocols/${encodeURIComponent(id)}`, { query, category: filter });
  const updateFilters = (nextQuery: string, nextCategory: string) =>
    navigate(protocolLibraryHref('/protocols', { query: nextQuery, category: nextCategory }), { replace: true });

  async function create(open: boolean) {
    if (busy) return false;
    if (!title.trim()) {
      setCreateError('제목을 입력하세요.');
      return false;
    }
    setBusy(true);
    setCreateError('');
    try {
      const doc = await api<ProtocolDocument>('/api/protocols', { method: 'POST', json: { title, category: kind, bodyMd: body } });
      setCreating(false);
      reload();
      if (open) navigate(detailHref(doc.id));
      return true;
    } catch (e) {
      setCreateError(e instanceof Error ? e.message : '프로토콜을 만들지 못했습니다.');
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function importFile(open: boolean) {
    if (!pendingImport || sendingFile.current) return false;
    sendingFile.current = true;
    setImportError('');
    setBusy(true);
    const form = new FormData();
    form.set('file', pendingImport.file);
    form.set('category', pendingImport.category);
    try {
      const doc = await api<ProtocolDocument>('/api/protocols/import', { method: 'POST', body: form });
      setPendingImport(null);
      reload();
      if (open) navigate(detailHref(doc.id));
      return true;
    } catch (e) {
      setImportError(e instanceof Error ? e.message : '파일을 가져오지 못했습니다');
      return false;
    } finally {
      setBusy(false);
      sendingFile.current = false;
    }
  }

  const guardCreate = usePendingEdit({
    dirty: creating && (title !== '' || body !== '' || kind !== initialKind),
    save: () => create(false),
    discard: () => setCreating(false),
    label: '새 프로토콜',
  });
  const guardImport = usePendingEdit({
    dirty: pendingImport !== null,
    save: () => importFile(false),
    discard: () => setPendingImport(null),
    label: pendingImport?.file.name,
  });
  const search = query.trim();
  const filtered = filter !== '' || query !== '';

  return (
    <div className="workbench-page">
      <PageHeader
        eyebrow="공유 문서"
        title="프로토콜 라이브러리"
        note="공유 원본과 수정 이력을 관리합니다. 세포주 전용 문서는 해당 세포주의 프로토콜 탭에서 확인하세요."
        actions={
          <button
            className={primaryBtnCls}
            disabled={busy}
            onClick={() => requestEditTransition(() => {
              setCreateError('');
              setTitle('');
              setKind(filter || 'other');
              setInitialKind(filter || 'other');
              setBody('');
              setCreating(true);
            })}
          >
            <Plus size={14} />새 프로토콜
          </button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="pr-input flex min-w-0 flex-[1_1_15rem] items-center gap-2 px-2.5 text-fg-muted">
          <Search size={15} className="shrink-0" aria-hidden />
          <input type="search" aria-label="프로토콜 제목과 본문 검색" placeholder="제목 또는 본문 검색"
            className="h-8 min-w-0 flex-1 bg-transparent text-sm text-fg outline-none"
            value={query} onChange={e => updateFilters(e.target.value, filter)} />
        </label>
        <label className="flex items-center gap-2 text-[12.5px] text-fg-muted">
          분류
          <select aria-label="프로토콜 분류 필터" className={`${inputCls} w-36`} value={filter} onChange={(e) => updateFilters(query, e.target.value)}>
            <option value="">전체</option>
            {PROTOCOL_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {filtered && <button className={btnCls} onClick={() => updateFilters('', '')}>필터 지우기</button>}
        <button className={`${btnCls} ml-auto`} disabled={busy} onClick={() => requestEditTransition(() => fileInput.current?.click())}>
          <FileUp size={14} />
          파일 가져오기
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".docx,.md,.txt"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setImportError('');
            setPendingImport({ file, category: filter || 'other' });
          }}
        />
      </div>
      {error ? (
        <div role="alert" className="text-danger">
          {error}{' '}
          <button className={btnCls} onClick={reload}>
            다시 시도
          </button>
        </div>
      ) : loading && !library ? (
        <p className="text-fg-muted">불러오는 중…</p>
      ) : !library?.length ? (
        <div role="status" className="rounded-xl border border-dashed border-line p-10 text-center text-sm text-fg-muted">
          <p className="font-medium text-fg">공유 라이브러리가 비어 있습니다</p>
          <p className="mt-1">새 프로토콜을 만들거나 문서 파일을 가져오세요.</p>
        </div>
      ) : search ? (
        <ProtocolSearch query={search} category={filter} library={library} detailHref={detailHref} />
      ) : (
        <ProtocolResults items={filter ? library.filter(item => item.category === filter) : library} detailHref={detailHref} />
      )}
      {pendingImport && (
        <Dialog title="프로토콜 파일 가져오기" onClose={() => setPendingImport(null)}
          onRequestClose={guardImport} dismissible={!busy}
          footer={close => <>
            <button type="button" className={btnCls} disabled={busy} onClick={close}>취소</button>
            <button type="button" className={primaryBtnCls} disabled={busy} onClick={() => void importFile(true)}>
              {busy ? '가져오는 중…' : '가져와서 열기'}
            </button>
          </>}>
          <p className="mb-4 break-words text-sm font-medium">{pendingImport.file.name}</p>
          <Field label="가져올 분류">
            <select className={inputCls} value={pendingImport.category} disabled={busy}
              onChange={e => setPendingImport({ ...pendingImport, category: e.target.value })}>
              {PROTOCOL_CATEGORIES.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </Field>
          {importError && <p role="alert" className="mt-3 text-sm text-danger">{importError}</p>}
        </Dialog>
      )}
      {creating && (
        <Dialog
          title="새 프로토콜"
          width={1100}
          onClose={() => setCreating(false)}
          onRequestClose={guardCreate}
          dismissible={!busy}
          footer={close => (
            <>
              <button className={btnCls} disabled={busy} onClick={close}>취소</button>
              <button className={primaryBtnCls} disabled={busy || !title.trim()} onClick={() => void create(true)}>
                {busy ? '만드는 중…' : createError ? '다시 만들기' : '만들기'}
              </button>
            </>
          )}
        >
          <fieldset disabled={busy} ref={node => { if (node) node.inert = busy; }} className="min-w-0">
            <Field label="제목">
              <input autoFocus className={inputCls} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="분류">
              <select className={inputCls} value={kind} onChange={(e) => setKind(e.target.value)}>
                {PROTOCOL_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
            <section aria-label="새 프로토콜 절차 편집" className="mt-4 min-w-0">
              <h2 className="mb-2 text-sm font-medium">실험 절차</h2>
              <p className="mb-3 text-sm leading-relaxed text-fg-muted">
                문서에 바로 입력하고 제목·목록·표로 절차를 정리하세요. 세포주별 배지·온도 등은 배양 조건에서 관리하며, 확인하지 않은 조건 값은 채우지 마세요.
              </p>
              <ProtocolDocumentEditor value={body} onChange={setBody} />
            </section>
          </fieldset>
          {createError && <p role="alert" className="mt-3 text-sm text-danger">{createError}</p>}
        </Dialog>
      )}
    </div>
  );
}

function ProtocolSearch({ query, category, library, detailHref }: { query: string; category: string; library: ProtocolSummary[]; detailHref(id: string): string }) {
  const { data, error, loading, reload } = useApiResource<ProtocolSummary[]>(protocolLibraryHref('/api/protocols', { query, category }));
  const previous = useRef<ProtocolSummary[] | null>(null);
  useLayoutEffect(() => {
    if (data !== null) previous.current = data;
  }, [data]);
  const items = data ?? previous.current ?? (category ? library.filter(item => item.category === category) : library);
  return <>
    {error && <div role="alert" className="mb-2 text-danger">검색 결과를 갱신하지 못했습니다. {error}{' '}
      <button className={btnCls} onClick={reload}>다시 시도</button></div>}
    <ProtocolResults items={items} detailHref={detailHref} pendingLabel={loading ? '검색 중 · 이전 목록' : error ? '이전 목록' : undefined} />
  </>;
}

function ProtocolResults({ items, detailHref, pendingLabel }: { items: ProtocolSummary[]; detailHref(id: string): string; pendingLabel?: string }) {
  if (!items.length && !pendingLabel) return (
    <div role="status" className="rounded-xl border border-dashed border-line p-10 text-center text-sm text-fg-muted">
      <p className="font-medium text-fg">검색 조건에 맞는 프로토콜이 없습니다</p>
      <p className="mt-1">다른 검색어를 입력하거나 필터를 지워 보세요.</p>
    </div>
  );
  return (
    <section aria-label="공유 프로토콜 목록">
      <p role="status" className="mb-2 text-xs text-fg-muted">{pendingLabel ? `${pendingLabel} ${items.length}개` : `프로토콜 ${items.length}개`}</p>
      <ul className="grid gap-3 md:grid-cols-2">
        {items.map(item => (
          <li key={item.id} className="min-w-0">
            <Link href={detailHref(item.id)} className="flex h-full items-start gap-3 rounded-xl border border-line bg-raised p-4 hover:border-accent/50">
              <BookOpen size={18} className="mt-1 shrink-0 text-accent" aria-hidden />
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-fg wrap-anywhere">{item.title}</h2>
                <p className="mt-1 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs text-fg-muted">
                  <span className={item.status === 'confirmed' ? 'font-medium text-fg' : 'font-medium text-warning'}>
                    {item.status === 'confirmed' ? '확정' : '초안'}
                  </span>
                  <span>{PROTOCOL_CATEGORIES.find(c => c.value === item.category)?.label ?? item.category}</span>
                  <time dateTime={item.updated_at}>수정 {new Date(item.updated_at).toLocaleDateString('ko-KR')}</time>
                </p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
