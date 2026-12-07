import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { CatalogCategory, CatalogOption } from '../../shared/catalog';
import { loadCatalog } from '../state/catalog';
import { inputCls } from './Dialog';

const EMPTY_OPTIONS: CatalogOption[] = [];
const EMPTY_EXCLUDE: readonly string[] = [];
type CatalogResult = { category: CatalogCategory; options: CatalogOption[]; status: 'ready' | 'error' };

/** Options of a category, refreshed whenever the list is opened. */
function useCatalogOptions(category: CatalogCategory, open: boolean) {
  const [result, setResult] = useState<CatalogResult>();
  useEffect(() => {
    if (!open) return;
    let alive = true;
    loadCatalog(category).then(
      (options) => { if (alive) setResult({ category, options, status: 'ready' }); },
      () => { if (alive) setResult((previous) => ({ category, options: previous?.category === category ? previous.options : EMPTY_OPTIONS, status: 'error' })); },
    );
    return () => { alive = false; };
  }, [category, open]);
  return result?.category === category ? result : null;
}

interface Row {
  label: string;
  custom: boolean;
}

/**
 * Text input with a filtered dropdown of catalog options. Free text is always accepted;
 * when nothing matches exactly, the last row offers `직접 입력: "<text>"`.
 */
function useOptionList(category: CatalogCategory, query: string, open: boolean, excluded: readonly string[] = EMPTY_EXCLUDE) {
  const result = useCatalogOptions(category, open);
  const options = result?.options ?? EMPTY_OPTIONS;
  const exclude = excluded.length ? excluded : EMPTY_EXCLUDE;
  const rows = useMemo<Row[]>(() => {
    const q = query.trim().toLowerCase();
    const taken = new Set(exclude.map((v) => v.toLowerCase()));
    const rows: Row[] = options
      .filter((o) => !taken.has(o.label.toLowerCase()) && (!q || o.label.toLowerCase().includes(q)))
      .map((o) => ({ label: o.label, custom: false }));
    if (q && !taken.has(q) && !options.some((o) => o.label.toLowerCase() === q)) rows.push({ label: query.trim(), custom: true });
    return rows;
  }, [options, query, exclude]);
  return { rows, status: result?.status };
}

const optionId = (id: string, index: number) => `${id}-option-${index}`;

function OptionList({ id, rows, active, status, onPick }: {
  id: string;
  rows: Row[];
  active: number;
  status: 'ready' | 'error' | undefined;
  onPick(label: string): void;
}) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    if (active < 0) return;
    const scroller = list.current;
    const row = scroller?.children[active] as HTMLElement | undefined;
    if (!scroller || !row) return;
    const bounds = scroller.getBoundingClientRect();
    const option = row.getBoundingClientRect();
    if (option.top < bounds.top) scroller.scrollTop += option.top - bounds.top;
    else if (option.bottom > bounds.bottom) scroller.scrollTop += option.bottom - bounds.bottom;
  }, [active, rows]);
  const message = status === 'error' ? '추천 목록을 불러오지 못했습니다. 직접 입력할 수 있습니다.'
    : !status ? '추천 목록을 불러오는 중…' : !rows.length ? '표시할 추천 항목이 없습니다.' : null;
  return (
    <div className="pr-pop absolute left-0 right-0 top-full z-50 mt-1 rounded-lg border border-line bg-raised shadow-pop">
      <ul ref={list} id={id} role="listbox" aria-label="추천 항목" className="max-h-60 overflow-y-auto py-1 empty:p-0">
        {rows.map((row, i) => (
          <li
            key={`${row.custom ? 'custom:' : ''}${row.label}`}
            id={optionId(id, i)}
            role="option"
            aria-selected={i === active}
            className={`cursor-pointer px-3 py-1.5 text-[13px] ${i === active ? 'bg-accent-soft text-accent' : 'text-fg hover:bg-hover'}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onPick(row.label)}
          >
            {row.custom ? <span className="text-fg-muted">직접 입력: "{row.label}"</span> : row.label}
          </li>
        ))}
      </ul>
      {message && <p role="status" className="px-3 py-2 text-xs text-fg-muted">{message}</p>}
    </div>
  );
}

function useListKeys(rows: Row[], open: boolean, setOpen: (v: boolean) => void, onPick: (label: string) => void) {
  const [cursor, setCursor] = useState<{ rows: Row[]; index: number } | null>(null);
  const active = !open || !cursor || !rows.length ? -1
    : cursor.rows === rows ? cursor.index
    : cursor.rows.length === 0 ? (cursor.index === 0 ? 0 : rows.length - 1)
    : -1;
  const reset = () => setCursor(null);
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!open) setOpen(true);
      const down = e.key === 'ArrowDown';
      const index = !rows.length ? (down ? 0 : -1)
        : down ? Math.min(rows.length - 1, active + 1)
        : active < 0 ? rows.length - 1 : Math.max(0, active - 1);
      setCursor({ rows, index });
    } else if (e.key === 'Enter' && active >= 0 && rows[active]) {
      e.preventDefault();
      onPick(rows[active].label);
      reset();
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      reset();
    }
  };
  return { active, onKeyDown, reset };
}

export function OptionCombobox({
  category,
  value,
  onChange,
  placeholder,
  id,
  disabled,
  'aria-invalid': invalid,
  'aria-describedby': describedBy,
}: {
  category: CatalogCategory;
  value: string;
  onChange(v: string): void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const { rows, status } = useOptionList(category, value, open);
  const pick = (label: string) => {
    onChange(label);
    setOpen(false);
  };
  const { active, onKeyDown, reset } = useListKeys(rows, open, setOpen, pick);
  return (
    <div className="relative">
      <input
        id={id}
        className={inputCls}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={active < 0 ? undefined : optionId(listId, active)}
        aria-autocomplete="list"
        aria-invalid={invalid}
        aria-describedby={describedBy}
        autoComplete="off"
        placeholder={placeholder}
        disabled={disabled}
        value={value}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={() => { setOpen(false); reset(); }}
        onChange={(e) => {
          reset();
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={onKeyDown}
      />
      {open && <OptionList id={listId} rows={rows} active={active} status={status} onPick={(label) => { pick(label); reset(); }} />}
    </div>
  );
}

/** Same list behaviour for several values; chips stay editable. */
export function OptionMultiSelect({
  category,
  value,
  onChange,
  placeholder,
  id,
  disabled,
  'aria-invalid': invalid,
  'aria-describedby': describedBy,
}: {
  category: CatalogCategory;
  value: string[];
  onChange(v: string[]): void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const { rows, status } = useOptionList(category, query, open, value);
  const inputRef = useRef<HTMLInputElement>(null);
  const add = (label: string) => {
    const v = label.trim();
    if (v && !value.some((x) => x.toLowerCase() === v.toLowerCase())) onChange([...value, v]);
    setQuery('');
  };
  const { active, onKeyDown, reset } = useListKeys(rows, open, setOpen, add);
  return (
    <div className="relative">
      <div
        className={`${inputCls} flex flex-wrap items-center gap-1.5 !py-1.5`}
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) {
            e.preventDefault();
            inputRef.current?.focus();
          }
        }}
      >
        {value.map((chip, i) => (
          <span key={i} className="inline-flex items-center rounded-full border border-accent/40 bg-accent-soft pl-2 text-[12px] text-accent">
            <input
              aria-label={`항목 ${i + 1} 편집`}
              className="bg-transparent outline-none"
              size={Math.max(4, chip.length)}
              value={chip}
              disabled={disabled}
              onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))}
              onBlur={() => {
                if (!chip.trim()) onChange(value.filter((_, j) => j !== i));
              }}
            />
            <button
              type="button"
              className="px-1.5 text-accent/70 hover:text-accent"
              aria-label={`${chip} 제거`}
              disabled={disabled}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              ×
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          id={id}
          className="min-w-24 flex-1 bg-transparent py-0.5 outline-none placeholder:text-fg-dim"
          role="combobox"
          aria-expanded={open}
          aria-controls={open ? listId : undefined}
          aria-activedescendant={active < 0 ? undefined : optionId(listId, active)}
          aria-autocomplete="list"
          aria-invalid={invalid}
          aria-describedby={describedBy}
          autoComplete="off"
          placeholder={value.length ? '' : placeholder}
          disabled={disabled}
          value={query}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onBlur={() => { setOpen(false); reset(); }}
          onChange={(e) => {
            reset();
            setQuery(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !query && value.length) onChange(value.slice(0, -1));
            else onKeyDown(e);
          }}
        />
      </div>
      {open && <OptionList id={listId} rows={rows} active={active} status={status} onPick={(label) => { add(label); reset(); }} />}
    </div>
  );
}
