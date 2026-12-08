import { ChevronRight, MapPin } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import type { LotDto } from '../../shared/cell-line';
import { RECOVERY_LABELS } from '../../shared/culture-operations';
import { smallBtnCls } from '../components/Dialog';
import { recordDateParts } from './record-display';
import { stockIdentity } from './stock-identity';

interface StockSelection {
  selectedId: string | null;
  onSelect(id: string): void;
}

const vialCount = (count: number | null | undefined) => count == null ? '미기록' : `${count.toLocaleString('ko-KR')}개`;
const recoveryTone = { unverified: undefined, confirmed: 'success', poor: 'danger' } as const;

function StockList({ lots, duplicateIds, regionLabel, selectedId, onSelect, onThaw }: StockSelection & {
  lots: readonly LotDto[];
  duplicateIds: ReadonlySet<string>;
  regionLabel: string;
  onThaw?(lot: LotDto): void;
}) {
  return (
    <ul className="cell-stock-list" aria-label={regionLabel}>
      {lots.map((lot) => {
        const duplicate = duplicateIds.has(lot.id);
        const identity = duplicate ? stockIdentity(lot) : lot.label;
        const selected = selectedId === lot.id;
        const recovery = lot.recovery?.status;
        return (
          <li key={lot.id} data-stock-id={lot.id} data-selected={selected || undefined}>
            <div className="cell-stock-name">
              <button type="button" className="cell-text-button cell-stock-label" aria-label={`${identity} 상세 열기`}
                aria-current={selected || undefined} onClick={() => onSelect(lot.id)}>{lot.label}</button>
              {duplicate && <span className="cell-stock-ref">재고 ID <bdi>{lot.id}</bdi></span>}
            </div>
            <div className="cell-stock-facts">
              <span className="cell-stock-location"><MapPin size={13} aria-hidden /><span>{lot.location.trim() || '위치 미정'}</span></span>
              <span>{lot.passage == null ? '계대 미정' : `P${lot.passage}`}</span>
              <span>{lot.origin === 'received' ? '입고' : '동결'} <time dateTime={lot.eventAt}>{recordDateParts(lot.eventAt).date}</time></span>
            </div>
            <div className="cell-stock-status">
              {recovery ? <span className="cell-chip" data-tone={recoveryTone[recovery]}>{RECOVERY_LABELS[recovery]}</span> : <span>회복 미기록</span>}
              {lot.representativeThaw && <span>대표 해동 계획</span>}
            </div>
            <div className="cell-stock-balance">
              <span>남음 <strong>{vialCount(lot.vialsRemaining)}</strong></span>
              <span className="cell-stock-initial">최초 {vialCount(lot.vialsInitial)}</span>
              {onThaw && lot.vialsRemaining > 0 && <button type="button" className={smallBtnCls} aria-label={`${identity} 해동`} onClick={() => onThaw(lot)}>해동</button>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ExhaustedStocks({ lots, duplicateIds, historySelection, selectedId, onSelect }: StockSelection & {
  lots: readonly LotDto[];
  duplicateIds: ReadonlySet<string>;
  historySelection: string | null;
}) {
  const id = useId();
  const [disclosure, setDisclosure] = useState<{ selection: string | null; choice: 'open' | 'closed' | null }>({ selection: historySelection, choice: null });
  const selectionChanged = disclosure.selection !== historySelection;
  // A dismissal applies to this visit only; an explicit user expansion is independent of selection.
  const choice = selectionChanged && disclosure.choice === 'closed' ? null : disclosure.choice;
  if (selectionChanged) setDisclosure({ selection: historySelection, choice });
  const open = choice === 'open' || (choice === null && historySelection !== null);
  return (
    <div className="cell-stock-exhausted" data-stock-section="exhausted">
      <button
        type="button"
        className="cell-stock-disclosure"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setDisclosure({ selection: historySelection, choice: open ? 'closed' : 'open' })}
      >
        <ChevronRight size={15} aria-hidden /> 소진 기록 {lots.length}개
      </button>
      <div id={id} hidden={!open}>
        {open && <StockList lots={lots} duplicateIds={duplicateIds} regionLabel="소진 기록" selectedId={selectedId} onSelect={onSelect} />}
      </div>
    </div>
  );
}

export function StockInventory({ headingId, lots, historySelection, selectedId, onSelect, onThaw }: StockSelection & {
  headingId: string;
  lots: readonly LotDto[];
  historySelection: string | null;
  onThaw(lot: LotDto): void;
}) {
  const { current, exhausted, remaining, unknown, duplicateIds } = useMemo(() => {
    const current: LotDto[] = [], exhausted: LotDto[] = [];
    const firstId = new Map<string, string>(), duplicateIds = new Set<string>();
    let remaining = 0, unknown = 0;
    for (const lot of lots) {
      const key = lot.label.trim().normalize('NFC').toLowerCase();
      const first = firstId.get(key);
      if (first === undefined) firstId.set(key, lot.id);
      else { duplicateIds.add(first); duplicateIds.add(lot.id); }
      if (lot.vialsRemaining === 0) exhausted.push(lot);
      else {
        current.push(lot);
        if (lot.vialsRemaining == null) unknown++;
        else remaining += lot.vialsRemaining;
      }
    }
    return { current, exhausted, remaining, unknown, duplicateIds };
  }, [lots]);
  const total = remaining.toLocaleString('ko-KR');
  const summary = unknown ? `${current.length}건 · 확인된 ${total}바이알 · 수량 미기록 ${unknown}건` : `${current.length}건 · ${total}바이알`;
  return (
    <section className="workbench-panel cell-ws-stock nokey" aria-labelledby={headingId}>
      <div className="cell-panel-heading">
        <h3 id={headingId} tabIndex={-1}>동결 재고</h3>
        <span>{summary}</span>
      </div>
      <div data-stock-section="current">
        {current.length > 0
          ? <StockList lots={current} duplicateIds={duplicateIds} regionLabel="현재 동결 재고" selectedId={selectedId} onSelect={onSelect} onThaw={onThaw} />
          : <p className="cell-empty">{exhausted.length ? '남은 바이알이 없습니다.' : '등록된 동결 재고가 없습니다.'}</p>}
      </div>
      {exhausted.length > 0 && <ExhaustedStocks lots={exhausted} duplicateIds={duplicateIds} historySelection={historySelection} selectedId={selectedId} onSelect={onSelect} />}
    </section>
  );
}
