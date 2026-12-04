import { useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { BookOpen, FileUp, Plus } from 'lucide-react';
import type { ProtocolProvenance } from '../../shared/protocol';
import { api } from '../api';
import { btnCls, Dialog, Field, inputCls, primaryBtnCls } from '../components/Dialog';
import { ProtocolDocumentEditor } from '../components/ProtocolDocumentEditor';
import { useToast } from '../components/Toast';
import { PageHeader } from '../components/Workbench';
import { useApiResource } from '../state/useApiResource';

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
  const [filter, setFilter] = useState('');
  const { data: items, error, loading, reload } = useApiResource<ProtocolSummary[]>(`/api/protocols${filter ? `?category=${filter}` : ''}`);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [kind, setKind] = useState('other');
  const [body, setBody] = useState('');
  const [pendingImport, setPendingImport] = useState<{ file: File; category: string } | null>(null);
  const [importError, setImportError] = useState('');
  const sendingFile = useRef(false);
  const [busy, setBusy] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const [, navigate] = useLocation();
  const toast = useToast();

  async function create() {
    setBusy(true);
    try {
      const doc = await api<ProtocolDocument>('/api/protocols', { method: 'POST', json: { title, category: kind, bodyMd: body } });
      setCreating(false);
      navigate(`/protocols/${doc.id}`);
    } catch (e) {
      toast(e instanceof Error ? e.message : '프로토콜을 만들지 못했습니다', { tone: 'error' });
    } finally {
      setBusy(false);
    }
  }

  async function importFile() {
    if (!pendingImport || sendingFile.current) return;
    sendingFile.current = true;
    setImportError('');
    setBusy(true);
    const form = new FormData();
    form.set('file', pendingImport.file);
    form.set('category', pendingImport.category);
    try {
      const doc = await api<ProtocolDocument>('/api/protocols/import', { method: 'POST', body: form });
      setPendingImport(null);
      navigate(`/protocols/${doc.id}`);
    } catch (e) {
      setImportError(e instanceof Error ? e.message : '파일을 가져오지 못했습니다');
    } finally {
      setBusy(false);
      sendingFile.current = false;
    }
  }

  return (
    <div className="workbench-page">
      <PageHeader
        eyebrow="Protocols"
        title="프로토콜 라이브러리"
        note="배양·정량·웨스턴 실험 절차와 수정 이력을 관리합니다."
        actions={
          <button
            className={primaryBtnCls}
            disabled={busy}
            onClick={() => {
              setTitle('');
              setKind(filter || 'other');
              setBody('');
              setCreating(true);
            }}
          >
            <Plus size={14} />새 프로토콜
          </button>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <label className="flex items-center gap-2 text-[12.5px] text-fg-muted">
          분류
          <select aria-label="프로토콜 분류 필터" className={`${inputCls} w-36`} value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">전체</option>
            {PROTOCOL_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <div className="flex-1" />
        <button className={btnCls} disabled={busy} onClick={() => fileInput.current?.click()}>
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
      ) : loading ? (
        <p className="text-fg-muted">불러오는 중…</p>
      ) : !items?.length ? (
        <p className="rounded-xl border border-dashed border-line p-10 text-center text-fg-muted">
          프로토콜을 만들거나 문서 파일을 가져오세요.
        </p>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {items.map((item) => (
            <Link
              key={item.id}
              href={`/protocols/${item.id}`}
              className="rounded-xl border border-line bg-raised p-4 hover:border-accent/50"
            >
              <div className="flex items-start gap-3">
                <BookOpen size={20} className="mt-1 shrink-0 text-accent" />
                <div className="min-w-0">
                  <h2 className="font-medium text-fg">{item.title}</h2>
                  <p className="mt-1 text-xs text-fg-muted">
                    {PROTOCOL_CATEGORIES.find((c) => c.value === item.category)?.label} · {item.version || '버전 없음'}
                  </p>
                </div>
                <span
                  className={`ml-auto shrink-0 rounded-full px-2 py-1 text-xs ${item.status === 'confirmed' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}
                >
                  {item.status === 'confirmed' ? '확정' : '초안'}
                </span>
              </div>
              <div className="mt-3 flex gap-2 text-xs text-fg-dim">
                {item.builtin ? <span>기본 프로토콜 ·</span> : null}
                <span>수정 {new Date(item.updated_at).toLocaleDateString('ko-KR')}</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-fg-muted">출처 · {item.provenance.label}</p>
              <p className="mt-1 text-xs leading-relaxed text-fg-dim">{item.provenance.detail}</p>
            </Link>
          ))}
        </div>
      )}
      {pendingImport && (
        <Dialog title="프로토콜 파일 가져오기" onClose={() => setPendingImport(null)} dismissible={!busy}
          footer={close => <>
            <button type="button" className={btnCls} disabled={busy} onClick={close}>취소</button>
            <button type="button" className={primaryBtnCls} disabled={busy} onClick={() => void importFile()}>
              {busy ? '가져오는 중…' : '가져오기'}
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
          dismissible={!busy}
          footer={
            <button className={primaryBtnCls} disabled={busy || !title.trim()} onClick={() => void create()}>
              만들기
            </button>
          }
        >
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
        </Dialog>
      )}
    </div>
  );
}
