import { useLayoutEffect, useRef } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowUpRight, FlaskConical, Plus, Search, TriangleAlert, X } from 'lucide-react';
import type { CellLineListItem } from '../../shared/cell-line';
import { btnCls, iconBtnCls, inputCls, primaryBtnCls } from '../components/Dialog';
import { RegisterCellLineDialog } from '../cells/RegisterCellLineDialog';
import { LoadError, PageHeader } from '../components/Workbench';
import { cellHref, useCellSearch } from '../state/cellLibraryNavigation';
import { useApiResource } from '../state/useApiResource';

export function CellLines() {
  const { data: lines, error, loading, reload } = useApiResource<CellLineListItem[]>('/api/cell-lines');
  const [, navigate] = useLocation();
  const search = useCellSearch();
  const q = search.get('q') ?? '';
  const register = search.get('action') === 'register';
  const focusSearch = search.get('focus') === 'search';
  const libraryHref = cellHref('/cells', q);
  const searchInput = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => {
    if (!focusSearch || register) return;
    searchInput.current?.focus();
    navigate(libraryHref, { replace: true });
  }, [focusSearch, libraryHref, navigate, register]);

  function setQuery(value: string) {
    navigate(cellHref('/cells', value), { replace: true });
  }

  function clearSearch() {
    setQuery('');
    searchInput.current?.focus();
  }

  function openRegistration() {
    navigate(cellHref('/cells', q, { action: 'register' }), { replace: true });
  }

  function closeRegistration() {
    navigate(libraryHref, { replace: true });
  }

  const query = q.trim().toLowerCase();
  const filtered = (query ? lines?.filter((l) => [l.name, l.species, ...l.tags].join(' ').toLowerCase().includes(query)) : lines) ?? [];
  const groups = [...new Set(filtered.map((l) => l.category || '기타'))];
  return (
    <div className="workbench-page">
      <PageHeader
        eyebrow="Cell library"
        title="세포주"
        note="세포주를 열어 배양 계보와 일별 기록을 이어가세요."
        actions={
          <button className={primaryBtnCls} onClick={openRegistration}>
            <Plus size={14} />
            세포주 등록
          </button>
        }
      />
      <div className="mb-7 max-w-sm">
        <div className="relative">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-fg-dim" aria-hidden />
          <input
            ref={searchInput}
            role="searchbox"
            className={`${inputCls} !pl-8 ${q ? '!pr-9' : ''}`}
            aria-label="세포주 검색"
            placeholder="이름, 태그, 종으로 검색"
            value={q}
            onChange={(e) => setQuery(e.target.value)}
          />
          {q && (
            <button
              type="button"
              className={`${iconBtnCls} absolute right-0.5 top-1/2 -translate-y-1/2`}
              aria-label="검색어 지우기"
              title="검색어 지우기"
              onClick={clearSearch}
            >
              <X size={14} aria-hidden />
            </button>
          )}
        </div>
        {query && lines && <p className="mt-1.5 text-[12px] text-fg-muted" role="status">검색 결과 {filtered.length}개</p>}
      </div>
      {error && <LoadError message={error} onRetry={reload} />}
      {groups.map((group) => (
        <section key={group} className="mb-6">
          <div className="mb-2 flex items-center gap-2 px-1">
            <span className="workbench-eyebrow">{group}</span>
            <span className="text-[11px] tabular-nums text-fg-dim">{filtered.filter((l) => (l.category || '기타') === group).length}</span>
          </div>
          <div className="workbench-panel divide-y divide-line">
            {filtered
              .filter((l) => (l.category || '기타') === group)
              .map((l) => (
                <Link key={l.id} href={cellHref(`/cells/${l.id}`, q)} className="group flex items-center gap-4 px-4 py-4 hover:bg-hover">
                  <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line text-fg-muted">
                    <FlaskConical size={17} strokeWidth={1.5} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate text-[14px] font-semibold">{l.name}</h3>
                      {l.caution && (
                        <span title={l.caution}>
                          <TriangleAlert size={13} className="text-warning" aria-label="주의 사항 있음" />
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 truncate text-[12px] text-fg-muted">
                      {[l.species, [l.sourceBank, l.catalogNo].filter(Boolean).join(' ')].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <div className="hidden min-w-0 max-w-56 flex-1 text-[12px] text-fg-muted xl:block">
                    <span className="block truncate">{l.activeProfileName || '배양 조건 미설정'}</span>
                  </div>
                  <div className="flex shrink-0 gap-5 text-right text-[12px] tabular-nums">
                    <div>
                      <span className="font-medium">{l.activeCultures}</span>
                      <span className="ml-1.5 text-fg-dim">배양</span>
                    </div>
                    <div>
                      <span className="font-medium">{l.vialsRemaining}</span>
                      <span className="ml-1.5 text-fg-dim">바이알</span>
                    </div>
                  </div>
                  <ArrowUpRight size={14} className="shrink-0 text-fg-dim group-hover:text-fg" aria-hidden />
                </Link>
              ))}
          </div>
        </section>
      ))}
      {loading && !lines && <p className="text-[13px] text-fg-muted" role="status">세포주를 불러오는 중…</p>}
      {!error && lines && !filtered.length && (
        <div className="workbench-panel px-8 py-14 text-center">
          <FlaskConical size={24} strokeWidth={1.3} className="mx-auto mb-3 text-fg-dim" />
          <p className="font-medium">{query ? '검색 결과가 없습니다' : '첫 세포주를 등록하세요'}</p>
          <p className="mb-5 mt-1 text-[12px] text-fg-muted">
            {query ? '다른 이름, 태그나 종으로 검색해 보세요.' : 'Cellosaurus에서 찾거나 직접 입력할 수 있습니다.'}
          </p>
          {query ? (
            <button className={btnCls} onClick={clearSearch}>전체 세포주 보기</button>
          ) : (
            <button className={primaryBtnCls} onClick={openRegistration}>
              <Plus size={14} />
              세포주 등록
            </button>
          )}
        </div>
      )}
      {register && (
        <RegisterCellLineDialog
          onClose={closeRegistration}
          onCreated={(line) => {
            closeRegistration();
            navigate(cellHref(`/cells/${line.id}`, q));
          }}
        />
      )}
    </div>
  );
}
