import { Link } from 'wouter';
import { ArrowUpRight, FlaskConical, Plus, RotateCw } from 'lucide-react';
import type { LogDto } from '../../shared/cell-line';
import type { DashboardRecentExperiment } from '../../shared/dashboard';
import { useApiResource } from '../state/useApiResource';
import { btnCls, primaryBtnCls } from '../components/Dialog';
import { LoadError, PageHeader } from '../components/Workbench';

interface DashboardData {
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

export function Dashboard() {
  const { data, error, loading, reload } = useApiResource<DashboardData>('/api/dashboard');
  return (
    <div className="workbench-page space-y-5">
      <PageHeader
        eyebrow={`Lab overview · ${new Date().toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}`}
        title="실험실"
        note="진행 중인 배양과 다음 작업을 한눈에 확인하세요."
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
          <section className="workbench-panel overflow-hidden">
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <h2 className="flex items-center gap-2 text-[13px] font-semibold">
                <FlaskConical size={15} strokeWidth={1.5} />
                활성 배양 <span className="ml-1 text-[12px] font-normal tabular-nums text-fg-dim">{data.activeCultures.length}</span>
              </h2>
              <Link href="/cells" className="flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg">
                전체 세포주
                <ArrowUpRight size={12} />
              </Link>
            </div>
            {data.activeCultures.length === 0 ? (
              <div className="py-8 text-center text-sm text-fg-muted">
                세포주를 등록하고 stock을 입고하세요{' '}
                <Link href="/cells?action=register" className="ml-2 text-accent">
                  세포주 등록
                </Link>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-fg-muted">
                    <tr>
                      {['세포주', '라벨', 'P', '용기', '배양 일수', '마지막 confluency', '배지 교체 경과', '알림'].map((s) => (
                        <th key={s} className="whitespace-nowrap px-2 py-2">
                          {s}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {data.activeCultures.map((c) => {
                      const href = `/cells/${c.lineId}?tab=lineage&node=${encodeURIComponent(c.id)}`;
                      return (
                        <tr key={c.id} className="relative border-t border-line hover:bg-sunken">
                          <td className="px-3 py-2.5">{c.lineName}</td>
                          <td className="px-3 py-2.5">
                            <Link href={href} className="font-medium text-fg after:absolute after:inset-0 hover:underline">
                              {c.label}
                            </Link>
                          </td>
                          <td className="px-3 py-2.5">{c.passage}</td>
                          <td className="px-3 py-2.5">{c.vessel}</td>
                          <td className="px-3 py-2.5">{c.daysInCulture}일</td>
                          <td className="px-3 py-2.5">{c.lastConfluency ? <><span>{c.lastConfluency.pct}%</span><span className="block text-xs text-fg-muted">{new Date(c.lastConfluency.at).toLocaleString('ko-KR')} · 관찰 당시</span></> : '미정'}</td>
                          <td className="px-3 py-2.5">{c.daysSinceFeed}일</td>
                          <td className="px-3 py-2.5">
                            <div className="flex gap-1">
                              {c.feedOverdue && (
                                <span className="whitespace-nowrap rounded bg-warning-soft px-2 py-1 text-xs text-warning">
                                  배지 교체 지연
                                </span>
                              )}
                              {c.overPassage && (
                                <span className="whitespace-nowrap rounded bg-danger-soft px-2 py-1 text-xs text-danger">
                                  최대 passage 초과
                                </span>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <div className="grid gap-4 xl:grid-cols-3">
            <section className="workbench-panel p-4">
              <h2 className="mb-3 font-semibold">바이알 부족 (2개 이하)</h2>
              {data.lowStock.length === 0 && <p className="text-sm text-fg-muted">부족한 재고가 없습니다.</p>}
              {data.lowStock.map((l) => (
                <Link key={l.lotId} href={`/cells/${encodeURIComponent(l.lineId)}?tab=lineage&node=${encodeURIComponent(l.lotId)}`}
                  className="group block border-t border-line py-3 text-sm">
                  <span className="flex items-center gap-1 font-medium text-accent group-hover:underline">
                    {l.label} <ArrowUpRight size={13} aria-hidden />
                  </span>
                  <div className="text-xs text-fg-muted">
                    {l.lineName} · 남은 {l.vialsRemaining} 바이알
                  </div>
                </Link>
              ))}
            </section>
            <section className="workbench-panel p-4 xl:col-span-2" aria-labelledby="recent-experiments-heading">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h2 id="recent-experiments-heading" className="font-semibold">최근 실험 기록</h2>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  <Link href="/bradford" className="flex items-center gap-1 text-[11px] text-fg-muted hover:text-fg">
                    Bradford 전체 보기 <ArrowUpRight size={12} aria-hidden />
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
