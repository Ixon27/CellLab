import { useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, Plus } from 'lucide-react';
import { useLocation } from 'wouter';
import type { CellLineDto } from '../../shared/cell-line';
import type { LiteratureReport } from '../../shared/literature';
import type { EpmcHit } from '../../server/services/europepmc';
import { api } from '../api';
import { AiUsageNotice } from '../components/AiUsageNotice';
import { btnCls, inputCls, primaryBtnCls } from '../components/Dialog';
import { useToast } from '../components/Toast';
import { useJob } from '../state/useJob';
import { useApiResource } from '../state/useApiResource';
import { LoadError } from '../components/Workbench';
import { ComparisonTable, SOURCE_STATUS_LABELS } from './ComparisonTable';
interface SearchResult {
  query: string;
  bankFilter: string | null;
  hitCount: number;
  hits: EpmcHit[];
}
interface ReportSummary {
  id: string;
  createdAt: string;
  sourceCount: number;
  okCount: number;
}
const BANKS: Record<string, true> = { ATCC: true, KCLB: true, DSMZ: true, ECACC: true, JCRB: true, 'RIKEN BRC': true, CLS: true };

function SavedReport({ id, onProfileCreated }: { id: string; onProfileCreated(id: string): void }) {
  const { data: report, error, reload } = useApiResource<LiteratureReport>(`/api/literature/${id}`);
  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!report) return <p role="status" className="text-sm text-fg-muted">보고서를 불러오는 중…</p>;
  return (
    <div className="space-y-4">
      <section aria-label="보고서 출처" className="workbench-panel overflow-hidden">
        <h3 className="border-b border-line px-4 py-2.5 text-[13px] font-semibold">출처 <span className="ml-1 font-normal text-fg-muted">{report.sources.length}</span></h3>
        {report.sources.length ? <ul className="divide-y divide-line">
          {report.sources.map(s => (
            <li key={s.key} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-4 py-2.5 text-[13px]">
              <span className="text-xs text-fg-muted">{s.kind === 'paper' ? '논문' : '분양처'}{s.year ? ` · ${s.year}` : ''}</span>
              <div className="min-w-0 flex-1 basis-40 break-words">
                {/^https?:\/\//i.test(s.url)
                  ? <a className="text-accent hover:underline" href={s.url} target="_blank" rel="noreferrer" aria-label={`${s.label} 원문 열기`}>
                      {s.label} <ArrowUpRight size={13} aria-hidden className="inline" />
                    </a>
                  : s.label}
              </div>
              <span className="text-xs text-fg-muted">{SOURCE_STATUS_LABELS[s.status]}</span>
            </li>
          ))}
        </ul> : <p className="px-4 py-3 text-sm text-fg-muted">저장된 출처가 없습니다.</p>}
      </section>
      <ComparisonTable report={report} onProfileCreated={onProfileCreated} />
    </div>
  );
}

export function LiteraturePanel({ line, onProfileCreated }: { line: CellLineDto; onProfileCreated(profileId: string): void }) {
  const toast = useToast();
  const [, navigate] = useLocation();
  const bankAvailable = BANKS[line.sourceBank ?? ''] === true;
  const [providerUrl, setProviderUrl] = useState(line.providerUrl ?? '');
  const [providerText, setProviderText] = useState('');
  const [bank, setBank] = useState(bankAvailable);
  const [search, setSearch] = useState<SearchResult | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [searching, setSearching] = useState(false);
  const [starting, setStarting] = useState(false);
  const { data: reports, error, reload } = useApiResource<ReportSummary[]>(`/api/cell-lines/${line.id}/literature`);
  const [pickedReport, setPickedReport] = useState('');
  const [composing, setComposing] = useState(false);
  const latest = reports?.[0];
  const current = (pickedReport && reports?.find(row => row.id === pickedReport)) || latest;
  const showComposer = reports !== null && (!latest || composing);
  useEffect(() => {
    setProviderUrl(line.providerUrl ?? '');
    setProviderText('');
    setBank(bankAvailable);
    setSearch(null);
    setSelected([]);
  }, [line.id, line.providerUrl, bankAvailable]);
  const job = useJob(line.id, 'literature', { onFinish: finished => {
    if (finished.status === 'done') {
      setPickedReport('');
      setComposing(false);
      reload();
    }
  } });
  async function searchPapers(withBank = bank) {
    setSearching(true);
    try {
      const r = await api<SearchResult>(`/api/cell-lines/${line.id}/literature/search?bank=${withBank ? '1' : '0'}`);
      setSearch(r);
      setSelected(r.hits.slice(0, 5).map((p) => p.pmcid));
    } catch (e) {
      toast(e instanceof Error ? e.message : '논문 검색에 실패했습니다', { tone: 'error' });
    } finally {
      setSearching(false);
    }
  }
  async function start() {
    setStarting(true);
    try {
      const r = await api<{ jobId: string }>(`/api/cell-lines/${line.id}/literature`, {
        method: 'POST',
        json: {
          papers: search?.hits.filter((p) => selected.includes(p.pmcid)) ?? [],
          providerUrl: providerUrl.trim() || null,
          providerText: providerText.trim() || null,
          query: search?.query ?? null,
          bankFilter: search?.bankFilter ?? null,
        },
      });
      job.attach(r.jobId);
    } catch (e) {
      toast(e instanceof Error ? e.message : '자료 분석을 시작하지 못했습니다', { tone: 'error' });
    } finally {
      setStarting(false);
    }
  }
  const composer = showComposer && (
    <div className="space-y-4">
      <section className="rounded-xl border border-line bg-raised p-4 space-y-3">
        <h3 className="font-semibold">분양처 정보</h3>
        <label className="block text-sm">
          분양처 페이지 주소
          <input className={inputCls} value={providerUrl} onChange={(e) => setProviderUrl(e.target.value)} placeholder="https://…" />
        </label>
        <details>
          <summary className="cursor-pointer text-sm text-accent">페이지 내용 붙여넣기</summary>
          <p className="my-2 text-xs text-fg-muted">KCLB처럼 자동으로 읽을 수 없는 페이지는 내용을 복사해 붙여넣어 주세요.</p>
          <textarea
            aria-label="분양처 페이지 내용"
            className={`${inputCls} min-h-40`}
            maxLength={50000}
            value={providerText}
            onChange={(e) => setProviderText(e.target.value)}
          />
        </details>
      </section>
      <section className="rounded-xl border border-line bg-raised p-4 space-y-3">
        <h3 className="font-semibold">논문 검색</h3>
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-sm">
            <input type="checkbox" disabled={!bankAvailable} checked={bank} onChange={(e) => setBank(e.target.checked)} className="mr-2" />
            같은 분양처 논문만
          </label>
          {!bankAvailable && (
            <div className="w-full rounded-lg bg-sunken p-3 text-xs text-fg-muted" data-testid="bank-filter-explainer">
              <p>
                {line.sourceBank
                  ? `이 세포주의 분양처 “${line.sourceBank}”는 논문 검색용 별칭이 등록된 분양처(${Object.keys(BANKS).join(', ')})에 없어 분양처 필터를 쓸 수 없습니다. 분양처 이름을 목록의 이름으로 바꾸면 사용할 수 있습니다.`
                  : `이 세포주에 분양처가 설정되어 있지 않아 분양처 필터를 쓸 수 없습니다. 세포주 정보에서 분양처(${Object.keys(BANKS).join(', ')})를 지정하면 같은 분양처에서 받은 논문만 검색할 수 있습니다.`}
              </p>
              <button className={`${btnCls} mt-2`} onClick={() => navigate(`/cells/${line.id}?tab=info`)}>
                세포주 정보에서 분양처 설정
              </button>
            </div>
          )}
          <button className={btnCls} disabled={searching} onClick={() => void searchPapers()}>
            {searching ? '검색 중…' : '논문 검색'}
          </button>
        </div>
        {search && (
          <>
            <p className="text-sm text-fg-muted">
              검색 결과 {search.hitCount.toLocaleString()}건 · {selected.length}/8편 선택
            </p>
            <details className="text-xs text-fg-dim">
              <summary>검색식</summary>
              {search.query}
            </details>
            {search.hitCount === 0 && search.bankFilter && (
              <button
                className={btnCls}
                onClick={() => {
                  setBank(false);
                  void searchPapers(false);
                }}
              >
                분양처 조건 없이 다시 검색
              </button>
            )}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-line text-left">
                    <th className="p-2">선택</th>
                    <th className="p-2">제목</th>
                    <th className="p-2">저널</th>
                    <th className="p-2">연도</th>
                    <th className="p-2">인용수</th>
                    <th className="p-2">원문</th>
                  </tr>
                </thead>
                <tbody>
                  {search.hits.map((p) => (
                    <tr className="border-b border-line" key={p.pmcid}>
                      <td className="p-2">
                        <input
                          type="checkbox"
                          aria-label={`${p.title} 선택`}
                          checked={selected.includes(p.pmcid)}
                          disabled={!selected.includes(p.pmcid) && selected.length >= 8}
                          onChange={(e) => setSelected(e.target.checked ? [...selected, p.pmcid] : selected.filter((id) => id !== p.pmcid))}
                        />
                      </td>
                      <td className="p-2">{p.title}</td>
                      <td className="p-2">{p.journal ?? '—'}</td>
                      <td className="p-2">{p.year ?? '—'}</td>
                      <td className="p-2">{p.cited}</td>
                      <td className="p-2">
                        <a className="text-accent" href={`https://europepmc.org/article/PMC/${p.pmcid}`} target="_blank" rel="noreferrer">
                          Europe PMC
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
      <section className="space-y-3">
        <h3 className="font-semibold">선택한 자료</h3>
        <AiUsageNotice
          requests={selected.length + (providerUrl.trim() || providerText.trim() ? 1 : 0)}
          detail="선택한 자료의 원문 근거만 사용하며 결과를 직접 확인해야 합니다."
        />
        <button
          className={primaryBtnCls}
          disabled={job.running || starting || (!selected.length && !providerUrl.trim() && !providerText.trim())}
          onClick={() => void start()}
        >
          선택한 자료에서 조건 추출
        </button>
      </section>
    </div>
  );
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[17px] font-semibold">{!reports ? '문헌·분양처 비교' : showComposer ? '자료 선택' : current === latest ? '최근 보고서' : '이전 보고서'}</h2>
          {current && !showComposer && <p className="mt-0.5 text-xs text-fg-muted">
            {reports?.length === 1 && <><time dateTime={current.createdAt}>{new Date(current.createdAt).toLocaleString('ko-KR')}</time> · </>}
            자료 {current.sourceCount}개 중 {current.okCount}개 분석 완료
          </p>}
        </div>
        {latest && <div className="flex flex-wrap items-center gap-2">
          {!showComposer && reports && reports.length > 1 && <select aria-label="보고서 선택" className={`${inputCls} w-auto max-w-full`}
            value={current?.id} onChange={e => setPickedReport(e.target.value)}>
            {reports.map(r => <option key={r.id} value={r.id}>{new Date(r.createdAt).toLocaleString('ko-KR')}{r.id === latest.id ? ' · 최근' : ''}</option>)}
          </select>}
          <button type="button" className={btnCls} aria-controls="cell-comparison-composer" aria-expanded={showComposer}
            onClick={() => setComposing(!showComposer)}>
            {showComposer ? <><ArrowLeft size={14} aria-hidden /> 보고서로 돌아가기</> : <><Plus size={14} aria-hidden /> 새 비교</>}
          </button>
        </div>}
      </header>
      {error && <LoadError message={error} onRetry={reload} />}
      {!reports && !error && <p role="status" className="text-sm text-fg-muted">저장된 보고서를 확인하는 중…</p>}
      {job.running && <div className="space-y-2 rounded-lg bg-sunken p-3">
        <progress aria-label="자료 분석 진행률" className="w-full" value={job.job?.progress ?? 0} max={1} />
        <p role="status" className="text-sm">{job.job?.message ?? '자료 분석 중…'}</p>
        <button className={btnCls} onClick={() => void job.cancel().catch((e: Error) => toast(e.message, { tone: 'error' }))}>취소</button>
      </div>}
      {job.job?.status === 'error' && <p role="alert" className="text-sm text-danger">{job.job.error}</p>}
      {current && <div hidden={showComposer}>
        <SavedReport key={current.id} id={current.id} onProfileCreated={onProfileCreated} />
      </div>}
      <div id="cell-comparison-composer" hidden={!showComposer}>{composer}</div>
    </div>
  );
}
