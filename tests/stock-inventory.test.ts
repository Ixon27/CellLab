import { parse } from 'node-html-parser';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { LotDto } from '../src/shared/cell-line';
import { StockInventory } from '../src/web/cells/StockInventory';

const at = '2026-01-01T12:00:00.000Z';

function stock(id: string, remaining: number, fields: Partial<LotDto> = {}): LotDto {
  return {
    id, cellLineId: 'line', sourceCultureId: null, label: id, origin: 'received', passage: null,
    vialsRemaining: remaining, vialsInitial: 123_456_789, location: '', notes: '', eventAt: at, createdAt: at,
    cellsPerVial: null, freezingMedium: null, supplierLot: null, freezePlan: null, representativeThaw: null, recovery: null,
    ...fields,
  };
}

function readout(lots: LotDto[], depletedId: string | null = null) {
  return parse(renderToStaticMarkup(createElement(StockInventory, {
    headingId: 'cell-stock-inventory',
    lots,
    selectedId: depletedId,
    historySelection: depletedId,
    onSelect: () => {},
    onThaw: () => {},
  })));
}

const exhaustedToggle = '[aria-controls][aria-expanded]';

describe('동결 바이알 재고', () => {
  it('offers a named focus destination even when the inventory is empty', () => {
    const page = readout([]);
    const inventory = page.querySelector('section[aria-labelledby]');
    const heading = inventory?.querySelector(`#${inventory.getAttribute('aria-labelledby')}`);
    expect(heading?.textContent).toBe('동결 · stock 재고');
    expect(heading?.getAttribute('tabindex')).toBe('-1');
    expect(inventory?.textContent).toContain('등록된 동결 재고가 없습니다.');
  });

  it('leads with name, location and remaining count without losing recovery status or initial quantity', () => {
    const page = readout([
      stock('동결 A', 123_456_700, { passage: 0, origin: 'frozen', location: '탱크 2 · 랙 C', recovery: { status: 'poor', observedAt: at, note: '보존된 기록' } }),
      stock('지난 입고', 0),
    ]);
    const current = page.querySelector('[aria-label="현재 재고 표"]');
    expect(current?.querySelectorAll('th').map((cell) => cell.textContent)).toEqual(['이름', '보관 위치', '남은 바이알']);
    const cells = current?.querySelectorAll('td') ?? [];
    expect(cells[0]?.textContent).toContain('회복 불량');
    expect(cells[0]?.textContent).toContain('P0');
    expect(cells[0]?.querySelector('time')?.parentNode?.textContent).toContain('동결');
    expect(cells[1]?.textContent).toBe('탱크 2 · 랙 C');
    expect(cells[2]?.textContent).toContain('123,456,700개');
    expect(cells[2]?.textContent).toContain('최초 123,456,789개');
    expect(page.querySelector(exhaustedToggle)?.textContent.trim()).toBe('소진 기록 1개');
    expect(current?.textContent).not.toContain('지난 입고');
  });

  it('keeps all-depleted inventory folded by default and exposes a selected historical record without a thaw action', () => {
    const lots = [stock('지난 입고', 0)];
    const unselected = readout(lots);
    expect(unselected.textContent).toContain('남은 바이알이 없습니다.');
    expect(unselected.querySelector(exhaustedToggle)?.getAttribute('aria-expanded')).toBe('false');

    const selected = readout(lots, '지난 입고');
    expect(selected.querySelector(exhaustedToggle)?.getAttribute('aria-expanded')).toBe('true');
    const record = selected.querySelector('[aria-label="소진 기록 표"] tbody tr');
    expect(record?.textContent).toContain('위치 미정');
    expect(record?.textContent).toContain('0개');
    expect(record?.querySelectorAll('button').map((button) => button.getAttribute('aria-label'))).toEqual(['지난 입고 상세 열기']);

    const revived = readout([stock('지난 입고', 1)]);
    expect(revived.querySelector(exhaustedToggle)).toBeNull();
    expect(revived.querySelector('[aria-label="현재 재고 표"] button[aria-label="지난 입고 해동"]')?.textContent).toBe('해동');
  });
});
