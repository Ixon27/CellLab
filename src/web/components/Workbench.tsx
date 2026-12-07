import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApiResource } from '../state/useApiResource';
import { btnCls, Dialog, Field, inputCls, smallBtnCls } from './Dialog';
import { ProtocolPreview, type ReadonlyProtocol } from './ProtocolPreview';
import { reducedMotion } from './motion';

/** Title block every list and reference page opens with. */
export function PageHeader({ eyebrow, title, note, actions }: { eyebrow?: string; title: string; note?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="workbench-head">
      <div className="min-w-0">
        {eyebrow && <p className="workbench-eyebrow mb-1">{eyebrow}</p>}
        <h1>{title}</h1>
        {note && <p className="workbench-head-note">{note}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function LoadError({ message, onRetry }: { message: string; onRetry(): void }) {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 py-2 text-[13px] text-danger">
      <span>{message}</span>
      <button type="button" className="text-accent underline" onClick={onRetry}>다시 시도</button>
    </div>
  );
}

export type SaveState = 'saved' | 'pending' | 'saving' | 'failed';
const saveLabels: Record<Exclude<SaveState, 'failed'>, string> = { saved: '저장됨', pending: '저장 대기…', saving: '저장 중…' };

export function SaveStatus({ state }: { state: SaveState }) {
  if (state === 'failed') return null;
  return (
    <span className="workbench-save" role="status" data-state={state}>
      <i aria-hidden />
      {saveLabels[state]}
    </span>
  );
}

export interface WorkflowStep {
  /** DOM id of the section this step scrolls to. */
  id: string;
  title: string;
  done: boolean;
  /** Live one-line state, e.g. "88/96칸" or "R² 0.9981". */
  summary: string;
}

type StepNotice = { message: string; actionLabel: string; onAction(): void; busy?: boolean };

/** Current is a reading position, not a completion status. */
export function StepRail({ steps, label, notice }: { steps: WorkflowStep[]; label: string; notice?: StepNotice }) {
  const rail = useRef<HTMLElement>(null);
  const [visibleId, setVisibleId] = useState<string | null>(null);
  const sectionIds = steps.map(step => step.id).join(' ');
  const next = steps.find(step => !step.done);
  const visible = steps.find(step => step.id === visibleId);

  useEffect(() => {
    const nav = rail.current;
    const pane = nav?.closest('main');
    if (!nav || !pane) return;
    const sections = sectionIds.split(' ').flatMap(id => document.getElementById(id) ?? []);
    let frame = 0;
    let railHeight = 0;
    const track = () => {
      frame = 0;
      const viewport = pane.getBoundingClientRect();
      const bar = nav.getBoundingClientRect();
      const height = Math.ceil(bar.height);
      if (railHeight !== height) {
        railHeight = height;
        pane.style.setProperty('--workflow-rail-height', `${height}px`);
      }
      const top = Math.max(viewport.top, bar.bottom);
      const bottom = Math.min(viewport.bottom, window.innerHeight);
      let current: string | null = null;
      if (top < bottom) {
        const active = document.activeElement;
        const focusedSection = active?.matches(':focus-visible')
          ? active.closest<HTMLElement>('.workbench-section[id]')
          : null;
        if (active && focusedSection && sections.includes(focusedSection)) {
          const bounds = active.getBoundingClientRect();
          if (bounds.bottom > top && bounds.top < bottom) current = focusedSection.id;
        }
        if (!current) {
          const atEnd = pane.scrollTop > 0 && pane.scrollHeight - pane.clientHeight - pane.scrollTop <= 1;
          for (const section of sections) {
            const bounds = section.getBoundingClientRect();
            if (bounds.bottom <= top || bounds.top >= bottom) continue;
            current = section.id;
            // At the end, a short final step may never reach the top of the pane.
            if (!atEnd) break;
          }
        }
      }
      setVisibleId(current);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(track);
    };
    const resize = new ResizeObserver(schedule);
    resize.observe(nav);
    resize.observe(pane);
    if (nav.parentElement) resize.observe(nav.parentElement);
    track();
    pane.addEventListener('scroll', schedule, { passive: true });
    pane.addEventListener('focusin', schedule);
    pane.addEventListener('focusout', schedule);
    return () => {
      pane.removeEventListener('scroll', schedule);
      pane.removeEventListener('focusin', schedule);
      pane.removeEventListener('focusout', schedule);
      resize.disconnect();
      cancelAnimationFrame(frame);
      pane.style.removeProperty('--workflow-rail-height');
    };
  }, [sectionIds]);

  return (
    <nav ref={rail} className="workbench-steps" aria-label={label}>
      {notice && (
        <div className="workbench-step-notice">
          <span role="alert">{notice.message}</span>
          <button type="button" className={smallBtnCls} disabled={notice.busy} onClick={notice.onAction}>
            {notice.busy ? '저장 중…' : notice.actionLabel}
          </button>
        </div>
      )}
      <div className="workbench-step-links">
        {steps.map((step, i) => (
          <button
            key={step.id}
            type="button"
            className="workbench-step"
            data-state={step.done ? 'done' : step === next ? 'next' : 'todo'}
            aria-current={step === visible ? 'step' : undefined}
            onClick={() => {
              const section = document.getElementById(step.id);
              section?.focus({ preventScroll: true });
              section?.scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth', block: 'start', inline: 'nearest' });
            }}
          >
            <span className="workbench-step-n" aria-hidden>{i + 1}</span>
            <span className="workbench-step-text">
              <b>{step.title}</b>
              <small>{step.summary}</small>
              {step.done && <span className="sr-only">완료</span>}
              {step === next && <span className="sr-only">다음 할 일</span>}
            </span>
          </button>
        ))}
      </div>
      <div className="workbench-step-progress" aria-hidden>
        <span>{visible && <><b>보고 있는 단계</b> · {visible.title}</>}</span>
        <span>{next && <><b>다음 할 일</b> · {next.title}</>}</span>
      </div>
    </nav>
  );
}

/** One numbered section of a workflow page; `id` matches its WorkflowStep. */
export function StepSection({
  id,
  n,
  title,
  hint,
  actions,
  children,
}: {
  id: string;
  n: number;
  title: string;
  hint?: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section id={id} className="workbench-section workbench-panel" tabIndex={-1} aria-labelledby={`${id}-title`}>
      <header className="workbench-section-head">
        <span className="workbench-section-num" aria-hidden>
          {n}
        </span>
        <h2 id={`${id}-title`}>{title}</h2>
        {hint && <p className="workbench-section-hint">{hint}</p>}
        {actions && <div className="ml-auto flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      <div className="workbench-section-body">{children}</div>
    </section>
  );
}

interface ProtocolChoice {
  id: string;
  title: string;
}

function LinkedProtocolPreview({ id }: { id: string }) {
  const { data, error, reload } = useApiResource<
    Omit<ReadonlyProtocol, 'body_md'> & { title: string; body_md?: string; bodyMd?: string }
  >(`/api/protocols/${id}`);
  if (error) return <LoadError message={error} onRetry={reload} />;
  if (!data) return <p role="status" className="text-sm text-fg-muted">프로토콜을 불러오는 중…</p>;
  return (
    <>
      <h3 className="text-sm font-semibold">{data.title}</h3>
      <ProtocolPreview protocol={{ ...data, body_md: data.body_md ?? data.bodyMd ?? '' }} />
    </>
  );
}

export function WorkflowProtocol({ choices, value, onChange }: {
  choices: readonly ProtocolChoice[];
  value: string | null;
  onChange(id: string | null): void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={btnCls} aria-haspopup="dialog" onClick={() => setOpen(true)}>프로토콜 보기</button>
      {open && (
        <Dialog title="연결 프로토콜" width={660} onClose={() => setOpen(false)}>
          <div className="space-y-4">
            <Field label="연결 프로토콜">
              <select className={inputCls} value={value ?? ''} onChange={e => onChange(e.target.value || null)}>
                <option value="">연결한 프로토콜 없음</option>
                {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.title}</option>)}
              </select>
            </Field>
            {value
              ? <LinkedProtocolPreview id={value} />
              : <p className="text-sm text-fg-muted">프로토콜을 선택하면 이 실험에 연결하고 내용을 볼 수 있습니다.</p>}
          </div>
        </Dialog>
      )}
    </>
  );
}
