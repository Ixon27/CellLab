import { ChevronRight } from 'lucide-react';
import { useId, useState } from 'react';
import type { LotDto } from '../../shared/cell-line';
import { RECOVERY_LABELS } from '../../shared/culture-operations';
import { smallBtnCls } from '../components/Dialog';
import { recordDateParts } from './record-display';

interface StockSelection {
  selectedId: string | null;
  onSelect(id: string): void;
}

const vialCount = (count: number | null | undefined) => count == null ? '미기록' : `${count.toLocaleString('ko-KR')}개`;
const recoveryTone = { unverified: undefined, confirmed: 'success', poor: 'danger' } as const;

function StockTable({ lots, regionLabel, selectedId, onSelect, onThaw }: StockSelection & {
  lots: readonly LotDto[];
  regionLabel: string;
  onThaw?(lot: LotDto): void;
}) {
  return (
    <div className="cell-table-scroll" role="region" aria-label={regionLabel} tabIndex={0}>
      <table className="cell-workspace-table cell-stock-table">
        <thead>
          <tr>
            <th scope="col">이름</th>
            <th scope="col">보관 위치</th>
            <th scope="col" className="is-num">남은 바이알</th>
          </tr>
        </thead>
        <tbody>
          {lots.map((lot) => {
            const selected = selectedId === lot.id;
            const recovery = lot.recovery?.status;
            return (
              <tr key={lot.id} data-stock-id={lot.id} className={selected ? 'is-selected' : undefined}>
                <td>
                  <button
                    type="button"
                    className="cell-text-button cell-stock-label"
                    aria-label={`${lot.label} 상세 열기`}
                    aria-current={selected || undefined}
                    onClick={() => onSelect(lot.id)}
                  >
                    {lot.label}
                  </button>
                  <div className="cell-stock-meta">
                    <span>{lot.passage == null ? '계대 미정' : `P${lot.passage}`}</span>
                    <span>{lot.origin === 'received' ? '입고' : '동결'} <time dateTime={lot.eventAt}>{recordDateParts(lot.eventAt).date}</time></span>
                  </div>
                  <div className="cell-stock-flags">
                    {recovery ? <span className="cell-chip" data-tone={recoveryTone[recovery]}>{RECOVERY_LABELS[recovery]}</span> : <span>회복 미기록</span>}
                    {lot.representativeThaw && <span>대표 해동 계획</span>}
                  </div>
                </td>
                <td>{lot.location.trim() || <span className="cell-stock-secondary">위치 미정</span>}</td>
                <td className="is-num">
                  {lot.vialsRemaining == null ? <span className="cell-stock-secondary">미기록</span> : <strong className="cell-stock-quantity">{vialCount(lot.vialsRemaining)}</strong>}
                  <span className="cell-stock-secondary cell-stock-initial">최초 {vialCount(lot.vialsInitial)}</span>
                  {onThaw && lot.vialsRemaining > 0 && (
                    <button type="button" className={`${smallBtnCls} cell-stock-thaw`} aria-label={`${lot.label} 해동`} onClick={() => onThaw(lot)}>
                      해동
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function ExhaustedStocks({ lots, historySelection, selectedId, onSelect }: StockSelection & {
  lots: readonly LotDto[];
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
        {open && <StockTable lots={lots} regionLabel="소진 기록 표" selectedId={selectedId} onSelect={onSelect} />}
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
  const current: LotDto[] = [];
  const exhausted: LotDto[] = [];
  let remaining = 0;
  let unknown = 0;
  for (const lot of lots) {
    if (lot.vialsRemaining === 0) {
      exhausted.push(lot);
    } else {
      current.push(lot);
      if (lot.vialsRemaining == null) unknown += 1;
      else remaining += lot.vialsRemaining;
    }
  }
  const summary = unknown
    ? `확인된 바이알 ${vialCount(remaining)} · 수량 미기록 ${unknown}건`
    : `남은 바이알 ${vialCount(remaining)} · 재고 ${current.length}건`;
  return (
    <section className="workbench-panel cell-ws-stock nokey" aria-labelledby={headingId}>
      <div className="cell-panel-heading">
        <h3 id={headingId} tabIndex={-1}>동결 · stock 재고</h3>
        <span>{summary}</span>
      </div>
      <div data-stock-section="current">
        {current.length > 0
          ? <StockTable lots={current} regionLabel="현재 재고 표" selectedId={selectedId} onSelect={onSelect} onThaw={onThaw} />
          : <p className="cell-empty">{exhausted.length ? '남은 바이알이 없습니다.' : '등록된 동결 재고가 없습니다.'}</p>}
      </div>
      {exhausted.length > 0 && <ExhaustedStocks lots={exhausted} historySelection={historySelection} selectedId={selectedId} onSelect={onSelect} />}
    </section>
  );
}
