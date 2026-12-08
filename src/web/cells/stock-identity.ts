import type { LotDto } from '../../shared/cell-line';

/** The ID follows the same lot through selection, depletion and thaw; never renumber matching names. */
export function stockIdentity({ label, id }: Pick<LotDto, 'label' | 'id'>): string {
  return `${label} · 재고 ID ${id}`;
}
