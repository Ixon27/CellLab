import { ChevronDown, ChevronLeft } from 'lucide-react';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { useSearch } from 'wouter/use-browser-location';
import type { CellLineDetailDto, CellLineDto } from '../../shared/cell-line';
import { api } from '../api';
import { Dialog, btnCls, dangerBtnCls, primaryBtnCls, solidDangerBtnCls, inputCls } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { LoadError } from '../components/Workbench';
import { useApiResource } from '../state/useApiResource';
import { CellLineInfoForm } from '../cells/CellLineInfoForm';
import type { LineForm } from '../cells/CellLineInfoForm';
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

function selectedTab(params: URLSearchParams): Tab {
  const tab = params.get('tab');
  return tabs.find(([key]) => key === tab)?.[0] ?? 'lineage';
}

function infoValues({
  name, species, tissue, disease, category, sex, growthMode, sourceBank, catalogNo, providerUrl, providers,
  doublingTime, caution, biosafety, maxPassage, stockCellsPerMl, passageCellsPerCm2, tags, notes, synonyms, cellosaurusAc,
}: LineForm): LineForm {
  return {
    name, species, tissue, disease, category, sex, growthMode, sourceBank, catalogNo, providerUrl, providers,
    doublingTime, caution, biosafety, maxPassage, stockCellsPerMl, passageCellsPerCm2, tags, notes, synonyms, cellosaurusAc,
  };
}

export function CellLineDetail({ id }: { id: string }) {
  const routeId = encodeURIComponent(id);
  const detailPath = `/cells/${routeId}`;
  const path = `/api/cell-lines/${routeId}`;
  const { data, error, loading, reload } = useApiResource<CellLineDetailDto>(path);
  const [draft, setDraft] = useState<LineForm | null>(null);
  const [savedLine, setSavedLine] = useState<CellLineDto | null>(null);
  // Keep the saved values visible until the refresh catches up, without touching a newer draft.
  const detail = useMemo(
    () => data && savedLine && savedLine.updatedAt > data.line.updatedAt ? { ...data, line: savedLine } : data,
    [data, savedLine],
  );
  const [deleting, setDeleting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState<Mutation | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const pending = useRef<Mutation | null>(null);
  const active = useRef(false);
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
  async function save(form: LineForm) {
    if (pending.current || !isCurrent()) return;
    pending.current = 'save';
    setBusy('save');
    try {
      const saved = await api<CellLineDto>(path, { method: 'PUT', json: infoValues(form) });
      if (!isCurrent()) return;
      setSavedLine(saved);
      setDraft((current) => current === draft ? null : current);
      reload();
      toast('세포주 정보를 저장했습니다');
    } catch (e) {
      if (isCurrent()) toast(String(e), { tone: 'error' });
    } finally {
      pending.current = null;
      if (active.current) setBusy(null);
    }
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
  const form = draft ?? detail.line;
  const plate = params.get('plate');
  return (
    <div className="cell-detail-page">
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
          <div className={detail.lots.some((l) => l.vialsRemaining > 0) ? undefined : 'is-warning'}>
            <strong>{detail.lots.reduce((sum, l) => sum + l.vialsRemaining, 0)}</strong>
            <span>보관 바이알{detail.lots.some((l) => l.vialsRemaining > 0) ? '' : ' · 없음'}</span>
          </div>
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
      {detail.line.caution && <div className="rounded-lg bg-danger-soft p-3 text-danger">{detail.line.caution}</div>}
      <div id="cell-culture-summary" hidden={!summaryOpen}>
        {summaryOpen && <CurrentCultureSummary detail={detail} />}
      </div>
      <nav className="cell-detail-tabs" aria-label="세포주 보기">
        {tabs.map(([key, label]) => (
          <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => { if (tab !== key) selectTab(key); }}>
            {label}
          </button>
        ))}
      </nav>
      {tab === 'info' && (
        <>
          <CellLineInfoForm value={form} onChange={setDraft} />
          <div className="flex flex-wrap gap-2">
            <button className={primaryBtnCls} disabled={busy !== null} onClick={() => void save(form)}>
              {busy === 'save' ? '저장 중…' : '저장'}
            </button>
            {form.providerUrl && (
              <button className={btnCls} onClick={() => window.open(form.providerUrl!, '_blank')}>
                분양처 페이지 열기
              </button>
            )}
            <button
              className={`${dangerBtnCls} ml-auto`}
              disabled={busy !== null}
              onClick={() => {
                setConfirm('');
                setDeleteError(null);
                setDeleting(true);
              }}
            >
              세포주 삭제
            </button>
          </div>
        </>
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
      {deleting && (
        <Dialog
          title="세포주 삭제"
          dismissible={busy !== 'delete'}
          onClose={() => { if (pending.current !== 'delete') setDeleting(false); }}
          footer={
            <button className={solidDangerBtnCls} disabled={confirm !== detail.line.name || busy !== null} onClick={remove}>
              {busy === 'delete' ? '삭제 중…' : '영구 삭제'}
            </button>
          }
        >
          <p className="mb-3 text-sm">
            이 세포주의 배양 조건·바이알 재고·배양 계보·관찰 기록·문헌 비교 보고서가 영구 삭제됩니다. 별도 저장된 Bradford 정량, Western 실험과 프로토콜은 삭제되지 않습니다. 정량 데이터에 남은 배양 연결은 더 이상 열 수 없습니다. 확인하려면 세포주 이름을 입력하세요: {detail.line.name}
          </p>
          <input className={inputCls} value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={busy === 'delete'} aria-label="삭제할 세포주 이름" />
          {deleteError && <p role="alert" className="mt-2 text-sm text-danger">{deleteError}</p>}
        </Dialog>
      )}
    </div>
  );
}
