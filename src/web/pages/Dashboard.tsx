import { Link } from 'wouter';
import { ArrowUpRight, FlaskConical, Plus, RotateCw } from 'lucide-react';
import type { LogDto } from '../../shared/cell-line';
import type { DashboardRecentExperiment } from '../../shared/dashboard';
import { cellDetailHref } from '../cells/detail-location';
import { useApiResource } from '../state/useApiResource';
import { btnCls, primaryBtnCls } from '../components/Dialog';
import { LoadError, PageHeader } from '../components/Workbench';

interface DashboardData {
  hasRegisteredLines: boolean;
  activeCultures: {
    id: string;
    label: string;
    lineId: string;
    lineName: string;
    passage: number;
    vessel: string;
    startedAt: string;
    daysInCulture: number;
    lastLog: LogDto | null;
    lastConfluency: { pct: number; at: string } | null;
    daysSinceFeed: number;
    feedOverdue: boolean;
    overPassage: boolean;
  }[];
  lowStock: { lotId: string; lineId: string; label: string; lineName: string; vialsRemaining: number }[];
  recentExperiments: DashboardRecentExperiment[];
}

const experimentLabels = { bradford: 'Bradford', western: 'Western blot' };
const westernStatusLabels = { planned: '계획', in_progress: '진행 중', done: '완료' };
function partition<T>(rows: T[] | undefined, first: (row: T) => boolean): [T[], T[]] {
  const groups: [T[], T[]] = [[], []];
  for (const row of rows ?? []) groups[first(row) ? 0 : 1].push(row);
  return groups;
}

function StockLink({ lot }: { lot: DashboardData['lowStock'][number] }) {
  return <Link href={cellDetailHref(lot.lineId, '', 'lineage', { node: lot.lotId })} className="group block border-t border-line py-2.5">
    <span className="flex items-center gap-1 text-sm font-medium text-accent group-hover:underline">{lot.label}<ArrowUpRight size={13} aria-hidden /></span>
    <span className="mt-0.5 block text-xs text-fg-muted">{lot.lineName} · {lot.vialsRemaining ? `남은 ${lot.vialsRemaining} 바이알` : '소진'}</span>
  </Link>;
}

export function Dashboard() {
  const { data, error, loading, reload } = useApiResource<DashboardData>('/api/dashboard');
  const [attention, other] = partition(data?.activeCultures, c => c.feedOverdue || c.overPassage);
  const [available, depleted] = partition(data?.lowStock, lot => lot.vialsRemaining > 0);
  return (
    <div className="workbench-page space-y-5">
      <PageHeader
        title="대시보드"
        note={new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric', weekday: 'long' })}
        actions={
          <>
            <button className={btnCls} onClick={reload} disabled={loading}>
              <RotateCw size={13} />
              새로 고침
            </button>
            <Link href="/cells?action=register" className={primaryBtnCls}>
              <Plus size={14} />
              세포주 등록
            </Link>
          </>
        }
      />
      {error && <LoadError message={error} onRetry={reload} />}
      {!data && loading && <p className="text-sm text-fg-muted">불러오는 중…</p>}
      {data && (
        <>
          <section aria-labelledby="dashboard-active-cultures" className="workbench-panel @container overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-b border-line px-4 py-3">
              <h2 id="dashboard-active-cultures" className="flex items-center gap-2 text-[13px] font-semibold">
                <FlaskConical size={15} strokeWidth={1.5} />
                활성 배양 <span className="ml-1 text-[12px] font-normal tabular-nums text-fg-dim">{data.activeCultures.length}</span>
              </h2>
              <Link href="/cells" className="flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg">
                전체 세포주
                <ArrowUpRight size={12} />
              </Link>
            </div>
            {data.activeCultures.length === 0 ? (
              <div className="space-y-1 px-4 py-8 text-center text-sm text-fg-muted">
                <p className="font-medium text-fg">{data.hasRegisteredLines ? '현재 활성 배양이 없습니다.' : '아직 등록된 세포주가 없습니다.'}</p>
                {data.hasRegisteredLines ? <>
                  기존 기록과 보관 바이알은 그대로 확인할 수 있습니다.{' '}
                  <Link href="/cells" className="ml-2 text-accent">등록 세포주 보기</Link>
                </> : <Link href="/cells?action=register" className="text-accent">첫 세포주 등록</Link>}
              </div>
            ) : (
              [attention, other].map((group, index) => {
                if (!group.length) return null;
                const needsAttention = index === 0;
                const heading = needsAttention ? '확인할 배양' : '그 밖의 활성 배양';
                const list = <ul key={heading} role="list" className="divide-y divide-line">
                {group.map((culture) => {
                  const { lastConfluency } = culture;
                  return (
                    <li key={culture.id} data-dashboard-culture={culture.id}
                      className="relative grid gap-x-6 gap-y-3 px-4 py-3 hover:bg-sunken @3xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
                      <div className="min-w-0 wrap-anywhere">
                        <Link href={cellDetailHref(culture.lineId, '', 'lineage', { node: culture.id })}
                          className="inline-block rounded-sm text-sm font-semibold text-fg after:absolute after:inset-0 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
                          {culture.label}
                        </Link>
                        <p data-culture-identity className="mt-0.5 text-xs text-fg-muted">
                          {culture.lineName}{' · '}<span className="whitespace-nowrap tabular-nums">P{culture.passage}</span>{' · '}{culture.vessel}
                        </p>
                      </div>
                      <div className="min-w-0 space-y-2">
                        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-xs">
                          <div>
                            <dt className="text-fg-muted">배양 일수</dt>
                            <dd className="mt-0.5 whitespace-nowrap font-medium tabular-nums">{culture.daysInCulture}일</dd>
                          </div>
                          <div>
                            <dt className="text-fg-muted">배지 교체 경과</dt>
                            <dd className="mt-0.5 whitespace-nowrap font-medium tabular-nums">{culture.daysSinceFeed}일</dd>
                          </div>
                          <div>
                            <dt className="text-fg-muted">최근 덮임률</dt>
                            <dd className="mt-0.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                              {lastConfluency ? (
                                <>
                                  <span className="whitespace-nowrap font-medium tabular-nums">{lastConfluency.pct}%</span>
                                  <time dateTime={lastConfluency.at} className="whitespace-nowrap text-fg-muted tabular-nums">
                                    {new Date(lastConfluency.at).toLocaleDateString('ko-KR')}
                                  </time>
                                </>
                              ) : <span className="text-fg-muted">관찰 기록 없음</span>}
                            </dd>
                          </div>
                        </dl>
                        {(culture.feedOverdue || culture.overPassage) && <div className="flex flex-wrap items-center gap-1 text-xs">
                          {culture.feedOverdue && (
                            <span className="min-w-0 rounded bg-warning-soft px-2 py-1 text-warning wrap-anywhere">배지 교체 지연</span>
                          )}
                          {culture.overPassage && (
                            <span className="min-w-0 rounded bg-danger-soft px-2 py-1 text-danger wrap-anywhere">최대 passage 초과</span>
                          )}
                        </div>}
                      </div>
                    </li>
                  );
                })}
                </ul>;
                if (!needsAttention && !attention.length) return list;
                return <section key={heading} aria-label={heading}>
                  <h3 className={`border-b border-line px-4 py-2 text-xs font-semibold ${needsAttention ? 'bg-warning-soft text-warning' : 'border-t bg-sunken'}`}>
                    {heading}
                    {attention.length > 0 && other.length > 0 && <span className="ml-2 tabular-nums">{group.length}</span>}
                  </h3>
                  {list}
                </section>;
              })
            )}
          </section>
          <div className="grid gap-4 xl:grid-cols-3">
            <section className="workbench-panel p-4" aria-labelledby="dashboard-stock">
              <h2 id="dashboard-stock" className="font-semibold">남은 바이알 1–2개</h2>
              <p className="my-2 text-xs text-fg-muted">{available.length ? `사용 가능한 재고 ${available.length}건` : '1–2개 남은 재고는 없습니다.'}</p>
              {available.map(lot => <StockLink key={lot.lotId} lot={lot} />)}
              {depleted.length > 0 && <details className="mt-2 border-t border-line">
                <summary className="cursor-pointer py-2 text-xs font-medium text-fg-muted">소진 이력 {depleted.length}건</summary>
                {depleted.map(lot => <StockLink key={lot.lotId} lot={lot} />)}
              </details>}
            </section>
            <section className="workbench-panel p-4 xl:col-span-2" aria-labelledby="recent-experiments-heading">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="recent-experiments-heading" className="font-semibold">최근 실험 기록</h2>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <Link href="/bradford" className="flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg">
                    단백질 정량 전체 보기 <ArrowUpRight size={12} aria-hidden />
                  </Link>
                  <Link href="/western" className="flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg">
                    Western blot 전체 보기 <ArrowUpRight size={12} aria-hidden />
                  </Link>
                </div>
              </div>
              {!data.recentExperiments.length ? (
                <p className="text-sm text-fg-muted">아직 실험 기록이 없습니다.</p>
              ) : (
                <ol role="list" aria-labelledby="recent-experiments-heading">
                  {data.recentExperiments.map((record) => {
                    const date = /^\d{4}-\d{2}-\d{2}/.test(record.performedAt)
                      ? record.performedAt.slice(0, 10)
                      : new Date(record.performedAt).toISOString().slice(0, 10);
                    return (
                      <li key={`${record.kind}:${record.id}`} className="border-t border-line">
                        <Link href={`/${record.kind}/${encodeURIComponent(record.id)}`} className="block py-3 text-sm hover:bg-sunken">
                          <span className="break-words font-medium text-accent">{record.title}</span>
                          <span className="mt-1 block text-xs text-fg-muted">
                            {experimentLabels[record.kind]} · <time dateTime={date}>{date}</time>
                            {record.kind === 'western' && ` · ${westernStatusLabels[record.status]}`}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
