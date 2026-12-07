import { ChevronDown, ChevronLeft } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'wouter';
import { useSearch } from 'wouter/use-browser-location';
import type { CellLineDetailDto, CellLineDto } from '../../shared/cell-line';
import { api } from '../api';
import { Dialog, btnCls, dangerBtnCls, primaryBtnCls, solidDangerBtnCls, inputCls } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { LoadError } from '../components/Workbench';
import { useApiResource } from '../state/useApiResource';
import { useGlassRegion } from '../state/glass';
import { requestEditTransition, usePendingEdit } from '../state/edit-transition';
import { CellLineInfoForm } from '../cells/CellLineInfoForm';
import { cellLinePayload, createCellLineDraft, hasCellLineChanges, type CellLineDraft } from '../cells/cell-line-draft';
import { CellLineInfoSummary, CellLineSourceLink } from '../cells/CellLineInfoSummary';
import { ProfileEditor } from '../cells/ProfileEditor';
import { LineageView } from '../cells/LineageView';
import { LiteraturePanel } from '../cells/LiteraturePanel';
import { CellProtocolsPanel } from '../cells/CellProtocolsPanel';
import { CurrentCultureSummary } from '../cells/CurrentCultureSummary';
import { NotebookExportDialog } from '../cells/NotebookExportDialog';
import { cellDetailHref } from '../cells/detail-location';

const tabs = [
  ['lineage', '계보·기록'],
  ['protocols', '프로토콜'],
  ['profiles', '배양 조건'],
  ['literature', '문헌·분양처 비교'],
  ['info', '정보'],
] as const;

type Tab = (typeof tabs)[number][0];
type Mutation = 'save' | 'delete';
const stockHeadingId = 'cell-stock-inventory';

function focusStock() {
  const heading = document.getElementById(stockHeadingId);
  heading?.focus({ preventScroll: true });
  heading?.scrollIntoView({ block: 'start', inline: 'nearest' });
}

function selectedTab(params: URLSearchParams): Tab {
  const tab = params.get('tab');
  return tabs.find(([key]) => key === tab)?.[0] ?? 'lineage';
}

export function CellLineDetail({ id, sectionDock }: { id: string; sectionDock: HTMLElement | null }) {
  const sections = useGlassRegion('sections');
  const page = useRef<HTMLDivElement>(null);
  const routeId = encodeURIComponent(id);
  const detailPath = `/cells/${routeId}`;
  const path = `/api/cell-lines/${routeId}`;
  const { data, error, loading, reload } = useApiResource<CellLineDetailDto>(path);
  const [draft, setDraft] = useState<CellLineDraft | null>(null);
  const [nameError, setNameError] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [savedLine, setSavedLine] = useState<{ line: CellLineDto; previous: CellLineDto | undefined } | null>(null);
  // Show the mutation response immediately, even if it shares a timestamp with the old snapshot.
  const detail = useMemo(() => {
    if (!data || !savedLine) return data;
    return savedLine.previous === data.line || savedLine.line.updatedAt > data.line.updatedAt
      ? { ...data, line: savedLine.line }
      : data;
  }, [data, savedLine]);
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState<Mutation | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const pending = useRef<Mutation | null>(null);
  const active = useRef(false);
  const infoHeading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const isCurrent = useCallback(() => {
    const { pathname } = window.location;
    return active.current && (pathname === detailPath || pathname === `${detailPath}/`);
  }, [detailPath]);
  const [, navigate] = useLocation();
  const search = useSearch();
  const params = new URLSearchParams(search);
  const tab = selectedTab(params);
  const lastTab = useRef(tab);
  const stockOnTabChange = useRef(false);
  const hasDetail = !!detail;
  useLayoutEffect(() => {
    if (lastTab.current !== tab) page.current?.closest('main')?.scrollTo({ top: 0, behavior: 'instant' });
    lastTab.current = tab;
    if (hasDetail && tab === 'lineage' && (stockOnTabChange.current || window.location.hash === `#${stockHeadingId}`)) {
      stockOnTabChange.current = false;
      focusStock();
    }
  }, [hasDetail, tab]);
  useLayoutEffect(() => {
    if (tab === 'info') return;
    setDraft(null);
    setNameError(false);
    setSaveError(null);
    setDeleting(false);
  }, [tab]);
  const q = params.get('q');
  const libraryHref = q === null ? '/cells' : `/cells?${new URLSearchParams({ q })}`;
  const toast = useToast();
  const selectTab = useCallback(
    (
      next: Tab,
      selection?: Parameters<typeof cellDetailHref>[3],
      { replace = false, from }: { replace?: boolean; from?: Tab } = {},
    ) => {
      if (!isCurrent()) return;
      const search = window.location.search;
      if (from && selectedTab(new URLSearchParams(search)) !== from) return;
      navigate(cellDetailHref(id, search, next, selection), { replace });
    },
    [id, isCurrent, navigate],
  );
  const selectNode = useCallback(
    (node: string | null, plate?: number) => selectTab(
      'lineage', { node, plate: plate === undefined ? null : String(plate) }, { replace: true, from: 'lineage' },
    ),
    [selectTab],
  );
  function discard() {
    setDraft(null);
    setNameError(false);
    setSaveError(null);
  }
  async function save(): Promise<boolean> {
    if (!draft || pending.current || !isCurrent()) return false;
    const form = cellLinePayload(draft);
    if (!form) {
      setNameError(true);
      return false;
    }
    pending.current = 'save';
    setBusy('save');
    setSaveError(null);
    try {
      const saved = await api<CellLineDto>(path, { method: 'PUT', json: form });
      if (isCurrent()) {
        setSavedLine({ line: saved, previous: data?.line });
        setDraft(current => current === draft ? null : current);
        reload();
        toast('세포주 정보를 저장했습니다');
      }
      return true;
    } catch (e) {
      if (isCurrent()) setSaveError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      pending.current = null;
      if (active.current) setBusy(null);
    }
  }
  const guard = usePendingEdit({
    dirty: draft !== null && hasCellLineChanges(draft),
    label: '세포주 정보',
    save,
    discard,
  });
  function cancelEdit() {
    guard(() => {
      discard();
      infoHeading.current?.focus({ preventScroll: true });
    });
  }
  async function remove() {
    if (pending.current || !isCurrent() || !detail || confirm !== detail.line.name) return;
    pending.current = 'delete';
    setBusy('delete');
    setDeleteError(null);
    try {
      await api(path, { method: 'DELETE' });
      if (isCurrent()) navigate(libraryHref, { replace: true });
    } catch (e) {
      pending.current = null;
      if (active.current) {
        setDeleteError(e instanceof Error ? e.message : String(e));
        setBusy(null);
      }
    }
  }
  const backLink = (
    <Link href={libraryHref} className="-mb-2 inline-flex items-center gap-1 justify-self-start text-xs text-fg-muted hover:text-fg">
      <ChevronLeft size={14} aria-hidden /> 세포주 목록
    </Link>
  );
  if (!detail) {
    return (
      <div className="cell-detail-page">
        {backLink}
        {error ? (
          <LoadError message={error} onRetry={reload} />
        ) : (
          loading && <p role="status" className="text-fg-muted">세포주 정보를 불러오는 중입니다.</p>
        )}
      </div>
    );
  }
  const plate = params.get('plate');
  const storedVials = detail.lots.reduce((sum, lot) => sum + lot.vialsRemaining, 0);
  const stockHref = `#${stockHeadingId}`;
  return (
    <div ref={page} className="cell-detail-page">
      {backLink}
      <header className="cell-detail-header">
        <div>
          <h1>{detail.line.name}</h1>
          <p className="cell-detail-subtitle">
            {[detail.line.species, detail.line.sourceBank, detail.line.catalogNo].filter(Boolean).join(' · ') ||
              '계보와 배양 기록을 한곳에서 관리하세요.'}
          </p>
        </div>
        <div className="cell-overview-stats">
          <div>
            <strong>{detail.cultures.filter((c) => c.status === 'active').length}</strong>
            <span>활성 배양</span>
          </div>
          <div>
            <strong>{detail.cultures.length}</strong>
            <span>전체 배양</span>
          </div>
          <a
            className={`cell-stock-jump${storedVials ? '' : ' is-warning'}`}
            href={tab === 'lineage' ? stockHref : `${cellDetailHref(id, search, 'lineage')}${stockHref}`}
            aria-label={`보관 바이알 ${storedVials.toLocaleString('ko-KR')}개 · 재고로 이동`}
            onClick={(event) => {
              if (event.button !== 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
              event.preventDefault();
              if (tab === 'lineage') focusStock();
              else requestEditTransition(() => {
                stockOnTabChange.current = true;
                selectTab('lineage');
              });
            }}
          >
            <strong>{storedVials}</strong>
            <span>보관 바이알{storedVials ? '' : ' · 없음'}</span>
          </a>
          <div className="cell-detail-actions">
            <button type="button" className={btnCls} aria-expanded={summaryOpen} aria-controls="cell-culture-summary" onClick={() => setSummaryOpen(open => !open)}>
              조건 요약 <ChevronDown size={14} aria-hidden className={summaryOpen ? 'rotate-180' : undefined} />
            </button>
            <button className={btnCls} onClick={() => setExporting(true)}>
              실험노트 내보내기
            </button>
          </div>
        </div>
      </header>
      {error && <LoadError message={error} onRetry={reload} />}
      {detail.line.caution && (
        <div role="note" aria-label="주의 사항" className="rounded-lg bg-danger-soft p-3 whitespace-pre-wrap wrap-anywhere text-danger">
          {detail.line.caution}
        </div>
      )}
      <div id="cell-culture-summary" hidden={!summaryOpen}>
        {summaryOpen && <CurrentCultureSummary detail={detail} />}
      </div>
      {sectionDock && createPortal(
        <nav ref={sections} className="cell-detail-tabs" aria-label="세포주 보기">
          <span className="cell-section-name" title={detail.line.name}>{detail.line.name}</span>
          <div className="cell-section-links">
            {tabs.map(([key, label]) => (
              <button key={key} type="button" aria-current={tab === key ? 'page' : undefined} aria-controls="cell-workspace"
                onClick={() => { if (tab !== key) requestEditTransition(() => selectTab(key)); }}>
                {label}
              </button>
            ))}
          </div>
        </nav>, sectionDock,
      )}
      {tab === 'info' && (
        <section
          aria-labelledby="cell-line-info-title"
          className="grid gap-4"
          onKeyDown={event => {
            if (!draft || busy || event.key !== 'Escape' || event.defaultPrevented || event.repeat) return;
            event.preventDefault();
            cancelEdit();
          }}
        >
          <header className="flex items-center justify-between gap-2">
            <h2 id="cell-line-info-title" ref={infoHeading} tabIndex={-1} className="text-base font-semibold">
              {draft ? '세포주 정보 편집' : '세포주 정보'}
            </h2>
            {!draft && (
              <button
                type="button"
                className={primaryBtnCls}
                disabled={busy !== null}
                onClick={() => {
                  infoHeading.current?.focus();
                  setDraft(createCellLineDraft(detail.line));
                }}
              >
                편집
              </button>
            )}
          </header>
          {draft ? (
            <>
              <fieldset disabled={busy !== null} className="min-w-0">
                <CellLineInfoForm value={draft.value} nameError={nameError} onChange={value => {
                  if (value.name !== draft.value.name) setNameError(false);
                  setSaveError(null);
                  setDraft({ ...draft, value });
                }} />
              </fieldset>
              {saveError && <p role="alert" className="text-sm text-danger">{saveError}</p>}
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={primaryBtnCls}
                  disabled={busy !== null}
                  onClick={async () => {
                    if (await save()) infoHeading.current?.focus({ preventScroll: true });
                  }}
                >
                  {busy === 'save' ? '저장 중…' : '저장'}
                </button>
                <button
                  type="button"
                  className={btnCls}
                  disabled={busy !== null}
                  onClick={cancelEdit}
                >
                  취소
                </button>
                <CellLineSourceLink url={draft.value.providerUrl} action />
              </div>
              <details className="rounded-xl border border-line p-4">
                <summary className="cursor-pointer text-sm font-medium">세포주 관리</summary>
                <button
                  type="button"
                  className={`${dangerBtnCls} mt-3`}
                  disabled={busy !== null}
                  onClick={() => {
                    setConfirm('');
                    setDeleteError(null);
                    setDeleting(true);
                  }}
                >
                  세포주 삭제
                </button>
              </details>
            </>
          ) : (
            <CellLineInfoSummary line={detail.line} />
          )}
        </section>
      )}
      {tab === 'profiles' && (
        <ProfileEditor
          lineId={id}
          profiles={detail.profiles}
          selectedId={params.get('profile')}
          onSelect={(profile) => selectTab('profiles', { profile }, { from: 'profiles' })}
          onChanged={reload}
        />
      )}
      {tab === 'literature' && (
        <LiteraturePanel
          key={detail.line.id}
          line={detail.line}
          onProfileCreated={(profile: string) => {
            reload();
            selectTab('profiles', { profile }, { from: 'literature' });
          }}
        />
      )}
      {tab === 'lineage' && (
        <LineageView
          detail={detail}
          focusNodeId={params.get('node') || null}
          focusPlateNo={plate === null ? undefined : Number(plate)}
          stockHeadingId={stockHeadingId}
          onSelectNode={selectNode}
          onChanged={reload}
        />
      )}
      {tab === 'protocols' && (
        <CellProtocolsPanel
          line={detail.line}
          profiles={detail.profiles}
          selected={params.get('protocol')}
          onSelect={(protocol) => selectTab('protocols', { protocol }, { replace: true, from: 'protocols' })}
          onChanged={reload}
        />
      )}
      {exporting && <NotebookExportDialog line={detail.line} cultures={detail.cultures} onClose={() => setExporting(false)} />}
      {tab === 'info' && draft && deleting && (
        <Dialog
          title="세포주 삭제"
          dismissible={busy !== 'delete'}
          onClose={() => { if (pending.current !== 'delete') setDeleting(false); }}
          footer={(close) => (
            <>
              <button type="button" className={btnCls} disabled={busy === 'delete'} onClick={close}>취소</button>
              <button type="button" className={solidDangerBtnCls} disabled={confirm !== detail.line.name || busy !== null} onClick={remove}>
                {busy === 'delete' ? '삭제 중…' : '영구 삭제'}
              </button>
            </>
          )}
        >
          <p id="cell-line-delete-warning" className="mb-3 text-sm">
            이 세포주의 배양 조건·바이알 재고·배양 계보·관찰 기록·문헌 비교 보고서가 영구 삭제됩니다. 별도 저장된 Bradford 정량, Western 실험과 프로토콜은 삭제되지 않습니다. 정량 데이터에 남은 배양 연결은 더 이상 열 수 없습니다. 확인하려면 세포주 이름을 입력하세요: {detail.line.name}
          </p>
          <input
            autoFocus
            className={inputCls}
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            disabled={busy === 'delete'}
            aria-label="삭제할 세포주 이름"
            aria-describedby="cell-line-delete-warning"
          />
          {deleteError && <p role="alert" className="mt-2 text-sm text-danger">{deleteError}</p>}
        </Dialog>
      )}
    </div>
  );
}
