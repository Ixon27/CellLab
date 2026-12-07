import { useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Plus, Rows3, Trash2 } from 'lucide-react';
import type { WesternRunMeta, WesternRunView } from '../../shared/western';
import { api } from '../api';
import { btnCls, solidDangerBtnCls, Dialog, primaryBtnCls, smallIconBtnCls } from '../components/Dialog';
import { ExperimentCreateDialog } from '../components/ExperimentCreateDialog';
import { useToast } from '../components/Toast';
import { LoadError, PageHeader } from '../components/Workbench';
import { useApiResource } from '../state/useApiResource';
import { westernTimers } from '../state/western-timers';

const STATUS: Record<WesternRunMeta['status'], { label: string; cls: string }> = {
  planned: { label: '계획', cls: 'bg-hover text-fg-muted' },
  in_progress: { label: '진행 중', cls: 'bg-accent-soft text-accent' },
  done: { label: '완료', cls: 'bg-success-soft text-success' },
};

export function WesternList() {
  const { data, error, loading, reload } = useApiResource<WesternRunMeta[]>('/api/western');
  const [creating, setCreating] = useState(false);
  const [remove, setRemove] = useState<WesternRunMeta | null>(null);
  const [deletedIds, setDeletedIds] = useState<ReadonlySet<string>>(() => new Set());
  const runs = useMemo(() => (deletedIds.size ? data?.filter((run) => !deletedIds.has(run.id)) : data), [data, deletedIds]);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [, navigate] = useLocation(),
    toast = useToast();
  async function create(metadata: { title: string; performedAt: string }) {
    const result = await api<WesternRunView>('/api/western', { method: 'POST', json: metadata });
    navigate(`/western/${result.run.id}`);
  }

  async function deleteRun(id: string) {
    if (loading || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await api(`/api/western/${id}`, { method: 'DELETE' });
      westernTimers.removeRun(id);
      setDeletedIds((ids) => new Set(ids).add(id));
      setRemove(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : '삭제에 실패했습니다', { tone: 'error' });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const mutationDisabled = loading || busy;
  const newButton = (
    <button className={primaryBtnCls} disabled={mutationDisabled} onClick={() => setCreating(true)}>
      <Plus size={14} />새 실험
    </button>
  );
  return (
    <div className="workbench-page">
      <PageHeader title="Western blot" note="겔 조성부터 로딩·항체·단계 체크까지 한 실험씩 기록합니다." actions={newButton} />
      {error && <LoadError message={error} onRetry={reload} />}
      {!runs && loading && <p role="status" className="text-[13px] text-fg-muted">실험을 불러오는 중…</p>}
      {runs?.length === 0 && (
        <div className="workbench-panel px-8 py-14 text-center">
          <Rows3 size={24} strokeWidth={1.3} className="mx-auto mb-3 text-fg-dim" />
          <p className="font-medium">첫 Western 실험을 만드세요</p>
          <p className="mb-5 mt-1 text-[12px] text-fg-muted">단백질 정량의 마지막 단계에서 시료를 넘겨 시작할 수도 있습니다.</p>
          {newButton}
        </div>
      )}
      {runs && runs.length > 0 && (
        <div className="workbench-panel divide-y divide-line">
          {runs.map((r) => (
            <div key={r.id} className="group flex items-center gap-3 px-4 hover:bg-hover">
              <Link className="flex min-w-0 flex-1 items-center gap-4 py-3.5" href={`/western/${r.id}`}>
                <div className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-line text-fg-muted">
                  <Rows3 size={17} strokeWidth={1.5} />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-[14px] font-semibold" title={r.title}>{r.title}</h2>
                  <p className="mt-0.5 text-[12px] tabular-nums text-fg-muted">{r.performed_at.slice(0, 10)}</p>
                </div>
                <span className={`inline-flex h-5 items-center rounded-full px-2 text-[11px] font-medium ${STATUS[r.status].cls}`}>
                  {STATUS[r.status].label}
                </span>
              </Link>
              <button
                className={`${smallIconBtnCls} opacity-0 focus-visible:opacity-100 group-hover:opacity-100`}
                aria-label={`${r.title} 삭제`}
                title="실험 삭제"
                disabled={mutationDisabled}
                onClick={() => setRemove(r)}
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      )}
      {creating && (
        <ExperimentCreateDialog
          title="Western 실험 만들기"
          titlePrefix="Western"
          onClose={() => setCreating(false)}
          onCreate={create}
        />
      )}
      {remove && (
        <Dialog
          title="실험 삭제"
          onClose={() => setRemove(null)}
          dismissible={!busy}
          footer={(close) => (
            <>
              <button className={btnCls} disabled={busy} onClick={close}>
                취소
              </button>
              <button className={solidDangerBtnCls} disabled={mutationDisabled} onClick={() => void deleteRun(remove.id)}>
                삭제
              </button>
            </>
          )}
        >
          <p>“{remove.title}” 실험 기록을 삭제할까요? 되돌릴 수 없습니다.</p>
        </Dialog>
      )}
    </div>
  );
}
