import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CellLineDto, CultureDto } from '../../shared/cell-line';
import { Dialog, Field, btnCls, inputCls, primaryBtnCls } from '../components/Dialog';

type Format = 'html' | 'md';
type Action = 'preview' | 'export';
type Selection = { from: string; to: string; cultureId: string; format: Format };
type NotebookFile = { blob: Blob; fileName: string };
type Snapshot =
  | { path: string; status: 'loading'; action: Action; file: NotebookFile | null }
  | { path: string; status: 'ready'; file: NotebookFile; preview: string | null }
  | { path: string; status: 'error'; action: Action; message: string };

const FORMATS: { value: Format; label: string; hint: string }[] = [
  { value: 'html', label: '인쇄용 HTML', hint: '브라우저나 앱에서 PDF로 저장 가능' },
  { value: 'md', label: 'Markdown (.md)', hint: '' },
];

const HTML_PREVIEW_POLICY =
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">`;

function previewHtml(html: string): string {
  // The exporter has a fixed head and escapes raw HTML in notes. Make its generated
  // Markdown links inert even inside the frame, without touching inline photo data.
  const secured = html.replace(/^<!doctype html>\n<html lang="ko">\n<head>/, `$&\n${HTML_PREVIEW_POLICY}`);
  if (secured === html) throw new Error('인쇄용 HTML 미리보기를 표시할 수 없습니다.');
  return secured.replace(/<a href=/g, '<a data-href=');
}

async function fetchNotebook(path: string, signal: AbortSignal, fallbackName: string): Promise<NotebookFile> {
  const res = await fetch(path, { signal });
  if (!res.ok) {
    let message = `요청 실패 (${res.status})`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body.error) message = body.error;
    } catch {
      // keep the status message
    }
    throw new Error(message);
  }
  const blob = await res.blob();
  if (!blob.size) throw new Error('내보낼 파일이 비어 있습니다.');
  const encoded = /filename\*=UTF-8''([^;]+)/i.exec(res.headers.get('Content-Disposition') ?? '')?.[1];
  return { blob, fileName: encoded ? decodeURIComponent(encoded) : fallbackName };
}

function saveNotebook({ blob, fileName }: NotebookFile) {
  const link = document.createElement('a');
  const href = URL.createObjectURL(blob);
  link.href = href;
  link.download = fileName;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

/** Export a cell line's records and preview the selected file before saving it. */
export function NotebookExportDialog({ line, cultures, onClose }: { line: CellLineDto; cultures: CultureDto[]; onClose(): void }) {
  const [selection, setSelection] = useState<Selection>({ from: '', to: '', cultureId: '', format: 'html' });
  const [previewOpen, setPreviewOpen] = useState(false);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const request = useRef<AbortController | null>(null);
  const exportButton = useRef<HTMLButtonElement>(null);

  const { from, to, cultureId, format } = selection;
  const invalidRange = Boolean(from && to && from > to);
  const params = new URLSearchParams({ format });
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (cultureId) params.set('cultureId', cultureId);
  const path = invalidRange ? null : `/api/cell-lines/${encodeURIComponent(line.id)}/notebook?${params}`;
  const current = snapshot?.path === path ? snapshot : null;
  const preview = current?.status === 'ready' ? current.preview : null;
  const error = current?.status === 'error' && current.action === (previewOpen ? 'preview' : 'export') ? current : null;
  const loadingPreview = previewOpen && path !== null && preview === null && !error;
  const loadingExport = current?.status === 'loading' && current.action === 'export';

  const stop = useCallback(() => {
    request.current?.abort();
    request.current = null;
  }, []);
  useLayoutEffect(() => stop, [path, stop]);

  function changeSelection<K extends keyof Selection>(key: K, value: Selection[K]) {
    if (selection[key] === value) return;
    stop();
    setSnapshot(null);
    setSelection((previous) => ({ ...previous, [key]: value }));
  }

  const load = useCallback(async (action: Action, path: string, cached: NotebookFile | null = null) => {
    // Dialog remains mounted during its exit animation, including Escape and backdrop dismissals.
    const dialog = exportButton.current?.closest('[role="dialog"]');
    const isOpen = () => dialog?.isConnected && !dialog.hasAttribute('data-closing');
    if (request.current || !isOpen()) return;
    if (action === 'export' && cached) {
      saveNotebook(cached);
      return;
    }

    const controller = new AbortController();
    request.current = controller;
    setSnapshot({ path, status: 'loading', action, file: cached });
    try {
      const file = cached ?? await fetchNotebook(path, controller.signal, `${line.name}_실험노트.${format}`);
      if (controller.signal.aborted || !isOpen()) return;
      const text = action === 'preview' ? await file.blob.text() : null;
      if (controller.signal.aborted || !isOpen()) return;
      const preview = text !== null && format === 'html' ? previewHtml(text) : text;
      if (action === 'export') saveNotebook(file);
      setSnapshot({ path, status: 'ready', file, preview });
    } catch (reason) {
      if (controller.signal.aborted || !isOpen()) return;
      const message = reason instanceof Error ? reason.message : '파일을 불러오지 못했습니다.';
      setSnapshot({ path, status: 'error', action, message });
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, [format, line.name]);

  useEffect(() => {
    if (path && loadingPreview && current?.status !== 'loading') {
      void load('preview', path, current?.status === 'ready' ? current.file : null);
    }
  }, [current, load, loadingPreview, path]);

  function togglePreview() {
    if (previewOpen && current?.status === 'loading') {
      stop();
      setSnapshot(current.file ? { path: current.path, status: 'ready', file: current.file, preview: null } : null);
    } else if (previewOpen && error) {
      setSnapshot(null);
    }
    setPreviewOpen(!previewOpen);
  }

  return (
    <Dialog
      title={`실험노트 내보내기 — ${line.name}`}
      onClose={onClose}
      width={760}
      footer={(close) => (
        <>
          <button className={btnCls} onClick={() => { stop(); close(); }}>
            닫기
          </button>
          <button
            className={btnCls}
            aria-expanded={previewOpen}
            aria-controls="notebook-preview"
            onClick={togglePreview}
            disabled={!previewOpen && (invalidRange || loadingExport)}
          >
            {previewOpen ? '미리보기 닫기' : '미리보기'}
          </button>
          <button
            ref={exportButton}
            className={primaryBtnCls}
            onClick={() => { if (path) void load('export', path, current?.status === 'ready' ? current.file : null); }}
            disabled={invalidRange || loadingExport || (previewOpen && preview === null)}
          >
            {loadingExport ? '내보내는 중…' : '내보내기'}
          </button>
        </>
      )}
    >
      <p className="mb-3 text-[12.5px] leading-relaxed text-fg-muted">
        날짜별로 정리한 기록을 실험노트 파일로 저장합니다. 프로토콜을 이번에만 바꾼 단계는 원문에 취소선을 긋고 실제로 한 방법을 함께 보여 줍니다.
      </p>
      <div className="grid gap-x-3 sm:grid-cols-3">
        <Field label="기간 시작" hint="비우면 처음부터">
          <input
            className={inputCls}
            type="date"
            name="from"
            value={from}
            max={to || undefined}
            aria-invalid={invalidRange || undefined}
            aria-describedby={invalidRange ? 'notebook-date-range-error' : undefined}
            onChange={(event) => changeSelection('from', event.target.value)}
          />
        </Field>
        <Field label="기간 끝" hint="비우면 현재까지">
          <input
            className={inputCls}
            type="date"
            name="to"
            value={to}
            min={from || undefined}
            aria-invalid={invalidRange || undefined}
            aria-describedby={invalidRange ? 'notebook-date-range-error' : undefined}
            onChange={(event) => changeSelection('to', event.target.value)}
          />
        </Field>
        <Field label="배양">
          <select className={inputCls} name="cultureId" value={cultureId} onChange={(event) => changeSelection('cultureId', event.target.value)}>
            <option value="">전체 배양</option>
            {cultures.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label} · P{c.passage}
              </option>
            ))}
          </select>
        </Field>
      </div>
      {invalidRange && (
        <p id="notebook-date-range-error" role="alert" className="mb-3 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
          기간 시작은 기간 끝보다 늦을 수 없습니다.
        </p>
      )}
      <fieldset className="mb-3">
        <legend className="mb-1 text-[12.5px] font-medium text-fg">형식</legend>
        <div className="flex flex-col gap-1">
          {FORMATS.map((f) => (
            <label key={f.value} className="flex items-center gap-2 text-[12.5px] text-fg">
              <input type="radio" name="notebook-format" value={f.value} checked={format === f.value} onChange={() => changeSelection('format', f.value)} />
              <span>{f.label}</span>
              {f.hint && <span className="text-fg-muted">— {f.hint}</span>}
            </label>
          ))}
        </div>
      </fieldset>
      {error && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
          <p role="alert">{error.message}</p>
          <button className={btnCls} onClick={() => void load(error.action, error.path)}>다시 시도</button>
        </div>
      )}
      {previewOpen && (
        <section id="notebook-preview" aria-label="실험노트 미리보기">
          <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-x-2">
            <h3 className="text-[12.5px] font-medium text-fg">{format === 'html' ? '인쇄용 HTML 미리보기' : 'Markdown 원문 미리보기'}</h3>
            {current?.status === 'ready' && preview !== null && (
              <p className="min-w-0 truncate text-xs text-fg-muted" title={current.file.fileName}>{current.file.fileName}</p>
            )}
          </div>
          {loadingPreview && <p role="status" className="text-[12.5px] text-fg-muted">미리보기를 불러오는 중…</p>}
          {preview !== null && (format === 'html' ? (
            <iframe
              className="block h-[min(42vh,360px)] w-full rounded-lg border border-line bg-white"
              title="인쇄용 HTML 미리보기"
              tabIndex={0}
              sandbox=""
              referrerPolicy="no-referrer"
              srcDoc={preview}
            />
          ) : (
            <div role="region" aria-label="Markdown 원문" tabIndex={0} className="max-h-[min(42vh,360px)] overflow-auto rounded-lg border border-line bg-surface p-3">
              <pre className="font-mono text-[12.5px] leading-relaxed text-fg">{preview}</pre>
            </div>
          ))}
        </section>
      )}
    </Dialog>
  );
}
