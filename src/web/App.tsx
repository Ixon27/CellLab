import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Link, Route, Switch, useLocation } from 'wouter';
import {
  BookOpen,
  FlaskConical,
  LayoutDashboard,
  ListChecks,
  Moon,
  Rows3,
  Settings as SettingsIcon,
  Sun,
  TestTube,
  PanelLeft,
  Laptop,
  ChevronRight,
  Plus,
  Search,
  Folder,
  Package,
} from 'lucide-react';
import { api } from './api';
import type { Settings } from './types';
import type { CellLineListItem, CellLineDetailDto } from '../shared/cell-line';
import { AiPicker } from './components/AiPicker';
import { CellSidebarCultures, followSidebarSelection } from './components/CellSidebarCultures';
import { btnCls, iconBtnCls } from './components/Dialog';
import { OnboardingDialog } from './components/OnboardingDialog';
import { SettingsDialog } from './components/SettingsDialog';
import type { ProviderFocus } from './components/ProviderConnections';
import { isMac, SETTINGS_SHORTCUT } from './labels';
import { toggleTheme, useResolvedTheme } from './state/theme';
import { GlassProvider, useGlassRegion } from './state/glass';
import { cellHref, isCellLibrary, useCellSearch } from './state/cellLibraryNavigation';
import { useApiResource } from './state/useApiResource';
import { ToastProvider } from './components/Toast';
import { EditTransitionGate } from './state/edit-transition';
import { WesternTimerHost } from './components/StepTimer';
import { Catalog } from './pages/Catalog';
import { CellLines } from './pages/CellLines';
import { CellLineDetail } from './pages/CellLineDetail';
import { BradfordList } from './pages/BradfordList';
import { BradfordEditor } from './pages/BradfordEditor';
import { Protocols } from './pages/Protocols';
import { ProtocolDetail } from './pages/ProtocolDetail';
import { WesternList } from './pages/WesternList';
import { WesternRun } from './pages/WesternRun';
import { Dashboard } from './pages/Dashboard';
import { LabProducts } from './pages/LabProducts';

function ThemeToggle() {
  const dark = useResolvedTheme() === 'dark';
  const label = dark ? '밝은 화면으로 전환' : '어두운 화면으로 전환';
  return (
    <button className={iconBtnCls} aria-label={label} title={label} onClick={toggleTheme}>
      {dark ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}

function Header({ sidebarOpen, sidebarToggle, onToggleSidebar }: {
  sidebarOpen: boolean;
  sidebarToggle: RefObject<HTMLButtonElement>;
  onToggleSidebar(): void;
}) {
  const toolbar = useGlassRegion('toolbar');
  const sidebarAction = sidebarOpen ? '사이드바 접기' : '사이드바 펼치기';
  const [location] = useLocation();
  const search = useCellSearch();
  const q = /^\/cells(?:\/|$)/i.test(location) ? search.get('q') ?? '' : '';
  const section = NAV.find((item) => item.href !== '/' && location.startsWith(item.href))?.label ?? '대시보드';
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [providerFocus, setProviderFocus] = useState<ProviderFocus>();
  useEffect(() => {
    const openProvider = (event: Event) => {
      setProviderFocus({ engine: (event as CustomEvent<ProviderFocus['engine']>).detail });
      setSettingsOpen(true);
    };
    window.addEventListener('celllab-open-provider-settings', openProvider);
    return () => window.removeEventListener('celllab-open-provider-settings', openProvider);
  }, []);
  useEffect(() => window.cellLabDesktop?.onOpenSettings(() => setSettingsOpen(true)), []);
  // The macOS app menu owns ⌘,; the Windows window has no menu bar, so the page handles Ctrl+,.
  useEffect(() => {
    if (!window.cellLabDesktop || isMac) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  return (
    <header className="app-header app-drag relative z-40 flex shrink-0 items-center">
      <div className="cell-titlebar-tools">
        <button ref={sidebarToggle} type="button" className={iconBtnCls} aria-label={sidebarAction} title={sidebarAction}
          aria-expanded={sidebarOpen} aria-controls="cell-sidebar" onClick={onToggleSidebar}>
          <PanelLeft size={16} aria-hidden />
        </button>
        <Link
          href={cellHref('/cells', q, { focus: 'search' })}
          replace={isCellLibrary(location)}
          className={`${iconBtnCls} cell-library-search`}
          aria-label="세포주 검색"
          title="세포주 검색"
        >
          <Search size={15} aria-hidden />
          <span>세포주 검색</span>
        </Link>
      </div>
      <div className="cell-titlebar-main">
        <Link href="/" className="cell-titlebar-home shrink-0 text-xs text-fg-muted">
          CellLab
        </Link>
        <ChevronRight size={12} className="cell-titlebar-separator shrink-0 text-fg-dim" aria-hidden />
        <span className="min-w-0 truncate text-xs">{section}</span>
        <div className="flex-1" />
        <div ref={toolbar} role="group" aria-label="앱 도구" className="cell-app-tools no-drag">
          <AiPicker />
          <ThemeToggle />
          <button
            className={iconBtnCls}
            aria-label="설정"
            title={window.cellLabDesktop ? `설정 (${SETTINGS_SHORTCUT})` : '설정'}
            onClick={() => setSettingsOpen(true)}
          >
            <SettingsIcon size={16} />
          </button>
        </div>
      </div>
      {settingsOpen && <SettingsDialog providerFocus={providerFocus} onClose={() => {
        setSettingsOpen(false);
        setProviderFocus(undefined);
      }} />}
    </header>
  );
}

const MAIN_NAV = [
  { href: '/', label: '대시보드', Icon: LayoutDashboard },
  { href: '/cells', label: '세포주', Icon: FlaskConical },
  { href: '/bradford', label: '단백질 정량', Icon: TestTube },
  { href: '/western', label: 'Western blot', Icon: Rows3 },
] as const;
const RESOURCE_NAV = [
  { href: '/protocols', label: '프로토콜', Icon: BookOpen },
  { href: '/catalog', label: '입력 선택지', Icon: ListChecks },
  { href: '/lab-products', label: '제품·용품', Icon: Package },
] as const;
const NAV = [...MAIN_NAV, ...RESOURCE_NAV];

function SidebarLineCultures({ lineId, nodeId, q }: { lineId: string; nodeId: string | null; q: string }) {
  const { data: detail, error, loading, reload } = useApiResource<CellLineDetailDto>(`/api/cell-lines/${lineId}`);
  const [endedOpen, setEndedOpen] = useState(false);
  return (
    <div className="cell-project-children">
      {detail && (
        <CellSidebarCultures cultures={detail.cultures} lineId={lineId} nodeId={nodeId} q={q}
          endedOpen={endedOpen} onToggleEnded={() => setEndedOpen(value => !value)} />
      )}
      {loading && !detail && <p className="cell-tree-message" role="status">배양 불러오는 중…</p>}
      {error && (
        <p className="cell-tree-message" role="alert">
          배양을 불러오지 못했습니다. <button type="button" className="underline" onClick={reload}>다시 시도</button>
        </p>
      )}
      {!error && detail && !detail.cultures.length && <p className="cell-tree-message">등록된 배양 없음</p>}
    </div>
  );
}

function Sidebar({ open }: { open: boolean }) {
  const sidebar = useGlassRegion('sidebar');
  const [location] = useLocation();
  const search = useCellSearch();
  const selectedLine = location.match(/^\/cells\/([^/]+)\/?$/i)?.[1] ?? null;
  const inLibrary = isCellLibrary(location);
  const q = inLibrary || selectedLine ? search.get('q') ?? '' : '';
  const libraryHref = cellHref('/cells', q);
  const selectedNode = selectedLine ? search.get('node') : null;
  const lineCulturesId = useId();
  const lineHeadingId = useId();
  const { data: lines, error, loading, reload } = useApiResource<CellLineListItem[]>('/api/cell-lines');
  const previousLocation = useRef<string | null>(location);
  useEffect(() => {
    if (!open) {
      previousLocation.current = null;
      return;
    }
    if (previousLocation.current === location) return;
    previousLocation.current = location;
    reload();
  }, [open, location, reload]);

  const [disclosure, setDisclosure] = useState({ selectedLine, selectedNode, expandedLine: selectedLine });
  useLayoutEffect(() => {
    setDisclosure(previous => followSidebarSelection(previous, selectedLine, selectedNode));
  }, [selectedLine, selectedNode]);
  const expanded = disclosure.expandedLine;
  const navLink = ({ href, label, Icon }: (typeof NAV)[number]) => {
    const current = location === href ? 'page' : href !== '/' && location.startsWith(`${href}/`) ? 'location' : undefined;
    return (
      <Link key={href} href={href === '/cells' ? libraryHref : href} replace={href === '/cells' && inLibrary}
        className="workbench-nav" aria-current={current} aria-label={open ? undefined : label} title={open ? undefined : label}>
        <Icon size={16} strokeWidth={1.6} aria-hidden />
        {open && label}
      </Link>
    );
  };
  return (
    <aside ref={sidebar} id="cell-sidebar" className="workbench-sidebar cell-shell-sidebar flex shrink-0 flex-col" aria-label="실험실 탐색">
      <nav aria-label="주 메뉴" className="cell-sidebar-nav">
        {MAIN_NAV.map(navLink)}
      </nav>
      {open && <nav aria-labelledby={lineHeadingId} className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain border-t border-line px-2.5 py-3">
        <div className="mb-1.5 flex items-center justify-between px-2.5">
          <p id={lineHeadingId} className="workbench-eyebrow">등록 세포주</p>
          <Link
            href={cellHref('/cells', q, { action: 'register' })}
            replace={inLibrary}
            className="text-fg-muted hover:text-fg"
            aria-label="세포주 등록"
            title="세포주 등록"
          >
            <Plus size={14} />
          </Link>
        </div>
        {lines?.map((line) => (
          <div key={line.id}>
            <div className="cell-project-row">
              <button
                type="button"
                className="cell-project-disclosure"
                aria-label={`${line.name} 배양 ${expanded === line.id ? '접기' : '펼치기'}`}
                aria-expanded={expanded === line.id}
                aria-controls={`${lineCulturesId}-${line.id}`}
                onClick={() => setDisclosure({ selectedLine, selectedNode, expandedLine: expanded === line.id ? null : line.id })}
              >
                <ChevronRight size={12} aria-hidden style={{ transform: expanded === line.id ? 'rotate(90deg)' : undefined }} />
              </button>
              <Link href={cellHref(`/cells/${line.id}`, q)} className="workbench-nav" title={line.name}
                aria-current={selectedLine === line.id ? selectedNode ? 'location' : 'page' : undefined}>
                <Folder size={15} strokeWidth={1.6} aria-hidden />
                <span className="min-w-0 flex-1 truncate">{line.name}</span>
                <span className={`text-xs tabular-nums text-fg-muted ${line.activeCultures ? 'shrink-0' : 'sr-only'}`}>
                  <span className="sr-only">활성 배양 </span>{line.activeCultures}<span className="sr-only">개</span>
                </span>
              </Link>
            </div>
            <div id={`${lineCulturesId}-${line.id}`} hidden={expanded !== line.id}>
              {expanded === line.id && (
                <SidebarLineCultures lineId={line.id} nodeId={selectedLine === line.id ? selectedNode : null} q={q} />
              )}
            </div>
          </div>
        ))}
        {loading && !lines && <p className="px-2.5 pt-1 text-[12px] text-fg-dim" role="status">세포주 불러오는 중…</p>}
        {lines?.length === 0 && !error && (
          <p className="px-2.5 pt-1 text-[12px] leading-relaxed text-fg-dim">
            세포주를 등록하면
            <br />
            이곳에서 바로 열 수 있습니다.
          </p>
        )}
        {error && (
          <p className="px-2.5 text-[12px] text-warning" role="alert">
            목록을 불러오지 못했습니다. <button type="button" className="underline" onClick={reload}>다시 시도</button>
          </p>
        )}
      </nav>}
      <nav aria-label="실험실 자료" className="cell-sidebar-nav mt-auto border-t border-line">
        {open && <p className="workbench-eyebrow px-2.5 pb-1">자료</p>}
        {RESOURCE_NAV.map(navLink)}
      </nav>
      <p className="cell-sidebar-storage" title={open ? undefined : '저장 위치: 이 기기'}>
        <Laptop size={14} aria-hidden />
        <span className={open ? undefined : 'sr-only'}>저장 위치: 이 기기</span>
      </p>
    </aside>
  );
}

export function App() {
  const [pathname] = useLocation();
  return <GlassProvider pathname={pathname}><CellShell /></GlassProvider>;
}

const COMPACT_SIDEBAR_QUERY = '(max-width: 840px)';

function CellShell() {
  const [sectionDock, setSectionDock] = useState<HTMLDivElement | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [wideSidebarOpen, setWideSidebarOpen] = useState(true);
  const [compactSidebarOpen, setCompactSidebarOpen] = useState(false);
  const [compactSidebar, setCompactSidebar] = useState(() => matchMedia(COMPACT_SIDEBAR_QUERY).matches);
  const sidebarOpen = compactSidebar ? compactSidebarOpen : wideSidebarOpen;
  const sidebarToggle = useRef<HTMLButtonElement>(null);
  const main = useRef<HTMLElement>(null);
  const [location] = useLocation();
  const search = useCellSearch();
  const node = search.get('node');
  const action = search.get('action');
  const focus = search.get('focus');
  const dismissCompactSidebar = useCallback((restoreFocus: boolean) => {
    const toggle = sidebarToggle.current;
    if (restoreFocus && toggle?.getAttribute('aria-expanded') === 'true' &&
      document.getElementById('cell-sidebar')?.contains(document.activeElement)) {
      toggle.focus();
    }
    setCompactSidebarOpen(false);
  }, []);
  useEffect(() => {
    const media = matchMedia(COMPACT_SIDEBAR_QUERY);
    const sync = () => setCompactSidebar(media.matches);
    media.addEventListener('change', sync);
    sync();
    return () => media.removeEventListener('change', sync);
  }, []);
  useLayoutEffect(() => {
    dismissCompactSidebar(compactSidebar);
  }, [action, compactSidebar, dismissCompactSidebar, focus, location, node]);
  const [setupError, setSetupError] = useState<string | null>(null);
  const loadSetup = useCallback(async () => {
    if (!window.cellLabDesktop) return;
    setSetupError(null);
    try {
      const settings = await api<Settings>('/api/settings');
      setSetupOpen(!settings.onboardingDone);
    } catch (error) {
      setSetupError(error instanceof Error ? error.message : '초기 설정을 확인하지 못했습니다');
    }
  }, []);
  useEffect(() => {
    void loadSetup();
  }, [loadSetup]);
  return (
    <ToastProvider>
      <EditTransitionGate />
      <WesternTimerHost />
      <div
        className="cell-shell flex h-full flex-col"
        data-sidebar={sidebarOpen ? 'expanded' : 'collapsed'}
        data-compact={compactSidebar || undefined}
        onKeyDown={event => {
          if (!compactSidebarOpen || event.key !== 'Escape' || event.defaultPrevented ||
            !event.currentTarget.contains(event.target as Node)) return;
          event.preventDefault();
          dismissCompactSidebar(true);
        }}
      >
        <a href="#cell-workspace"
          className="no-drag sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-24 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-accent focus:shadow-lg"
          onClick={event => { event.preventDefault(); dismissCompactSidebar(false); main.current?.focus({ preventScroll: true }); }}>
          본문으로 건너뛰기
        </a>
        <Header sidebarOpen={sidebarOpen} sidebarToggle={sidebarToggle}
          onToggleSidebar={() => (compactSidebar ? setCompactSidebarOpen : setWideSidebarOpen)(open => !open)} />
        {setupError && (
          <div role="alert" className="border-b border-danger/30 bg-danger-soft px-4 py-2 text-[13px] text-danger">
            {setupError}{' '}
            <button className="ml-2 underline" onClick={() => void loadSetup()}>
              다시 시도
            </button>
          </div>
        )}
        <div className="cell-shell-body">
          <Sidebar open={sidebarOpen} />
          <div ref={setSectionDock} className="cell-section-dock" />
          <main ref={main} tabIndex={-1} id="cell-workspace" className="cell-reading-pane min-h-0 min-w-0 overflow-auto">
            <Switch>
              <Route path="/lab-products">
                <LabProducts />
              </Route>
              <Route path="/catalog">
                <Catalog />
              </Route>
              <Route path="/cells">
                <CellLines />
              </Route>
              <Route path="/cells/:id">{(params) => <CellLineDetail key={params.id} id={params.id} sectionDock={sectionDock} />}</Route>
              <Route path="/bradford">
                <BradfordList />
              </Route>
              <Route path="/bradford/:id">{(params) => <BradfordEditor key={params.id} id={params.id} />}</Route>
              <Route path="/protocols">
                <Protocols />
              </Route>
              <Route path="/protocols/:id">{(params) => <ProtocolDetail key={params.id} id={params.id} />}</Route>
              <Route path="/western">
                <WesternList />
              </Route>
              <Route path="/western/:id">{(params) => <WesternRun key={params.id} id={params.id} />}</Route>
              <Route path="/">
                <Dashboard />
              </Route>
              <Route>
                <div className="p-8 text-fg-muted">
                  <p className="mb-3">없는 페이지입니다.</p>
                  <Link href="/" className={btnCls}>대시보드로 돌아가기</Link>
                </div>
              </Route>
            </Switch>
          </main>
        </div>
      </div>
      {setupOpen && <OnboardingDialog onDone={() => setSetupOpen(false)} />}
    </ToastProvider>
  );
}
