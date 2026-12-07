import { useRef, useState, type ReactNode } from 'react';
import type { CultureDto, ProfileDto } from '../../../shared/cell-line';
import type { PlanStage } from '../../../shared/culture-plan';
import { Field, ghostBtnCls, inputCls } from '../../components/Dialog';
import { requestEditTransition, usePendingEdit } from '../../state/edit-transition';
import { CulturePlanGuide } from '../CulturePlanGuide';
import { executionProfile, executionSnapshot } from '../culture-plan-state';
import '../record-actions.css';

/** `YYYY-MM-DDTHH:mm` in local time, the value format of datetime-local inputs. */
export function localInput(value: Date | string | number = Date.now()): string {
  const d = new Date(value);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
/** ISO time for a datetime-local value; throws a Korean message when it is empty or invalid. */
export function isoFromInput(value: string): string {
  const time = Date.parse(value);
  if (!value || !Number.isFinite(time)) throw new Error('일시를 확인하세요');
  return new Date(time).toISOString();
}
/** Blank → null, otherwise the number (NaN is rejected so a typo never becomes a silent null). */
export function optionalNumber(value: string, label: string): number | null {
  if (!value.trim()) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) throw new Error(`${label}을(를) 숫자로 입력하세요`);
  return n;
}
/** Short readable number for derived inputs. */
export function plainNumber(n: number): string {
  return Number.isFinite(n) ? String(Number(n.toPrecision(6))) : '';
}

/** The user-entered actual values of the plan's record labels, with the condition snapshot, merged into the log note. */
export function composeOperationNote(
  note: string,
  profile: ProfileDto | null,
  stage: PlanStage,
  records: Record<string, string>,
): string {
  const labels = profile?.executionPlan?.steps[stage].recordLabels ?? [];
  const recorded = Object.entries(records)
    .filter(([key, value]) => labels.includes(key) && value.trim())
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n');
  const composed = [note, recorded].filter(Boolean).join('\n') + executionSnapshot(profile, stage);
  if (composed.length > 10000) throw new Error('기록과 조건 스냅샷이 메모 한도(10,000자)를 넘습니다. 조건 설명을 간결하게 정리하세요.');
  return composed;
}

/** Compare the record's actual values, not whether a field ever received an input event. */
export function useRecordDraft(value: unknown, save: () => Promise<boolean>, label: string, discard = () => {}, pending = false) {
  const current = JSON.stringify(value);
  const [baseline, setBaseline] = useState(current);
  const dirty = pending || current !== baseline;
  const guard = usePendingEdit({ dirty, save, discard, label });
  return { dirty, changed: current !== baseline, guard, markSaved: (next = value) => setBaseline(JSON.stringify(next)) };
}

export function RecordTarget({ name }: { name: string }) {
  return <p className="mb-3 rounded-lg bg-sunken px-3 py-2 text-sm"><span className="text-fg-muted">기록 대상 · </span><strong>{name}</strong></p>;
}

export function RecordFooter({ busy, onCancel, children }: { busy: boolean; onCancel?: () => void; children: ReactNode }) {
  return (
    <>
      {onCancel && <button type="button" className={ghostBtnCls} disabled={busy} onClick={() => requestEditTransition(onCancel)}>취소</button>}
      {children}
    </>
  );
}

export class RecordIssue extends Error {
  constructor(message: string, readonly selector?: string) {
    super(message);
  }
}

export function useRecordError<T extends HTMLElement = HTMLFormElement>() {
  const root = useRef<T>(null);
  const [error, setError] = useState<string | null>(null);
  function focusError(selector?: string) {
    requestAnimationFrame(() => {
      const element = (selector && root.current?.querySelector<HTMLElement>(selector))
        || root.current?.querySelector<HTMLElement>('[data-record-error]');
      if (!element) return;
      for (let ancestor = element.parentElement; ancestor && ancestor !== root.current; ancestor = ancestor.parentElement) {
        if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
      }
      element.focus({ preventScroll: true });
      element.scrollIntoView({ block: 'nearest' });
    });
  }
  function showError(problem: unknown) {
    setError((problem as Error).message);
    focusError(problem instanceof RecordIssue ? problem.selector : undefined);
  }
  function validate(scope?: string) {
    const area = scope ? root.current?.querySelector(scope) : root.current;
    const invalid = ':is(input, select, textarea):invalid:not([data-record-aux] *)';
    const field = area?.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(invalid);
    if (!field) return;
    const label = field.getAttribute('aria-label') ?? field.labels?.[0]?.querySelector('span')?.textContent ?? '입력값';
    const detail = field.validity.valueMissing ? '필수 입력입니다.' :
      field.validity.rangeUnderflow ? `${field.getAttribute('min')} 이상이어야 합니다.` :
      field.validity.rangeOverflow ? `${field.getAttribute('max')} 이하여야 합니다.` :
      field.validity.stepMismatch ? '허용되는 단위로 입력하세요.' : '입력 형식을 확인하세요.';
    throw new RecordIssue(`${label}: ${detail}`, scope ? `${scope} ${invalid}` : invalid);
  }
  return { root, error, clearError: () => setError(null), showError, focusError, validate };
}

export function RecordGuide({ children, changes }: { children: ReactNode; changes?: number }) {
  return (
    <details className="record-guide">
      <summary>조건 안내{changes !== undefined && ` · 프로토콜 · 이번만 변경 ${changes}단계`}</summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}

/** Plan guidance and the plan's own "record these actual values" inputs for one stage. */
export function PlanRecordSection({
  profiles,
  culture,
  profile: explicit,
  stage,
  lineId,
  records,
  onRecords,
  changes,
  children,
}: {
  profiles: ProfileDto[];
  culture?: CultureDto;
  /** When given, replaces the profile resolved from the culture. */
  profile?: ProfileDto | null;
  stage: PlanStage;
  lineId: string;
  records: Record<string, string>;
  onRecords(next: Record<string, string>): void;
  changes?: number;
  children?: ReactNode;
}) {
  const context = executionProfile(profiles, culture);
  const profile = explicit === undefined ? context.profile : explicit;
  const labels = profile?.executionPlan?.steps[stage].recordLabels ?? [];
  return (
    <RecordGuide changes={changes}>
      <CulturePlanGuide profile={profile} fallback={!!culture && context.fallback} stage={stage} lineId={lineId} />
      {children}
      {labels.map((label) => (
        <Field key={label} label={`${label} (실제 수행값)`}>
          <input
            className={inputCls}
            value={records[label] ?? ''}
            onChange={(e) => {
              const next = { ...records };
              if (e.target.value) next[label] = e.target.value;
              else delete next[label];
              onRecords(next);
            }}
          />
        </Field>
      ))}
    </RecordGuide>
  );
}

export function FormError({ children }: { children: ReactNode }) {
  if (!children) return null;
  return (
    <p role="alert" tabIndex={-1} data-record-error className="record-error mb-3 whitespace-pre-line text-sm text-danger">
      {children}
    </p>
  );
}

/** Two-column grid used by the numeric inputs of the operation forms. */
export function FieldRow({ children }: { children: ReactNode }) {
  return <div className="mb-1 grid grid-cols-2 gap-3">{children}</div>;
}
