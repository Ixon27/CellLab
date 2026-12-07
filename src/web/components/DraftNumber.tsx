import { useId, useLayoutEffect, useRef, useState, type InputHTMLAttributes } from 'react';
import { usePendingEdit } from '../state/edit-transition';

type Bounds = { min?: string | number; max?: string | number; nullable?: boolean; integer?: boolean; validate?(value: number | null): string | undefined };

/** Parse only a complete decimal, not an in-progress sign, exponent, or JavaScript number literal. */
export function readDraftNumber(text: string, { min, max, nullable, integer, validate }: Bounds): { value: number | null; error?: string } {
  const raw = text.trim();
  if (!raw) return { value: null, error: nullable ? validate?.(null) : '값을 입력하세요.' };
  const value = Number(raw);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(raw) || !Number.isFinite(value)) return { value: null, error: '숫자를 입력하세요.' };
  if (integer && !Number.isInteger(value)) return { value, error: '정수를 입력하세요.' };
  if (min !== undefined && value < Number(min)) return { value, error: `${min} 이상의 값을 입력하세요.` };
  if (max !== undefined && value > Number(max)) return { value, error: `${max} 이하의 값을 입력하세요.` };
  return { value, error: validate?.(value) };
}

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'defaultValue' | 'onChange'> & Bounds & {
  value: number | null;
  managed?: boolean;
  formatDisplay?(value: number): string;
  onCommit(value: number | null): void;
};

/** A draft stays editable; autosave only receives validated numbers (or an explicitly optional blank). */
export function DraftNumber({ value, onCommit, managed = false, nullable = false, integer, min, max, validate, formatDisplay, step: _step, onFocus, onBlur, onKeyDown, onInvalid, ...attrs }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const [focused, setFocused] = useState(false);
  const [showError, setShowError] = useState(false);
  const errorId = useId();
  const input = useRef<HTMLInputElement>(null);
  const raw = value == null ? '' : String(value);
  const text = draft ?? (focused || value == null || !formatDisplay ? raw : formatDisplay(value));
  const candidate = readDraftNumber(draft ?? raw, { min, max, integer, nullable: nullable && !attrs.required, validate });
  const invalid = !!candidate.error && (draft !== null || showError);
  const changed = draft !== null && draft !== raw;
  useLayoutEffect(() => { input.current?.setCustomValidity(candidate.error ?? ''); }, [candidate.error]);
  usePendingEdit({
    label: String(attrs['aria-label'] ?? '숫자 입력'),
    dirty: !managed && changed && !!candidate.error,
    save: () => { setShowError(true); input.current?.focus(); input.current?.reportValidity(); return false; },
    discard: () => { setDraft(null); setShowError(false); },
  });
  function commit() {
    if (draft === null) return;
    if (candidate.error) { setShowError(true); return; }
    if (candidate.value !== value) onCommit(candidate.value);
    setDraft(null);
    setShowError(false);
  }
  const described = [attrs['aria-describedby'], invalid && showError ? errorId : undefined].filter(Boolean).join(' ') || undefined;
  return <>
    <input {...attrs} ref={input} type="text" inputMode={integer ? 'numeric' : 'decimal'} value={text} aria-invalid={invalid || attrs['aria-invalid']}
      data-number-pending={changed || undefined}
      aria-describedby={described} onChange={e => setDraft(e.currentTarget.value)}
      onFocus={e => { if (formatDisplay) setFocused(true); onFocus?.(e); }}
      onInvalid={e => { setShowError(true); onInvalid?.(e); }}
      onBlur={e => { if (formatDisplay) setFocused(false); commit(); onBlur?.(e); }}
      onKeyDown={e => {
        onKeyDown?.(e);
        if (e.defaultPrevented || e.nativeEvent.isComposing || draft === null) return;
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setDraft(null); setShowError(false); }
        else if (e.key === 'Enter') { e.preventDefault(); commit(); }
      }} />
    {showError && invalid && <small id={errorId} className="block text-xs text-danger" role="alert">{candidate.error}</small>}
  </>;
}
