import type { BradfordData, BradfordResult, SampleFlag } from '../../shared/bradford';
import { loadingPlan, type WesternData } from '../../shared/western';
import { concentrationText } from './concentration-text';

export const flagLabels: Record<SampleFlag, string> = {
  above_range: '표준 범위 초과',
  below_range: '표준 범위 미만',
  high_cv: 'CV 10% 초과',
  no_root: '농도 역산 불가',
  no_data: '측정값 없음',
};

export const plateColumns = 12;
export const plateRows = 'ABCDEFGH';

export function movePlateFocus(index: number, key: string): number | undefined {
  const row = Math.floor(index / plateColumns);
  const column = index % plateColumns;
  switch (key) {
    case 'ArrowLeft': return column > 0 ? index - 1 : index;
    case 'ArrowRight': return column < plateColumns - 1 ? index + 1 : index;
    case 'ArrowUp': return row > 0 ? index - plateColumns : index;
    case 'ArrowDown': return row < plateRows.length - 1 ? index + plateColumns : index;
    case 'Home': return row * plateColumns;
    case 'End': return (row + 1) * plateColumns - 1;
  }
}

interface HandoffRow {
  name: string;
  concentration: number | null;
  plan: { ok: boolean; sampleUl: number; diluentUl: number; bufferUl: number } | null;
  warnings: string[];
  excluded: string | null;
}

export interface BradfordHandoff {
  rows: HandoffRow[];
  usable: number[];
  chosen: number[];
  warned: { name: string; warnings: string[] }[];
  curveWarnings: string[];
}

export function bradfordHandoff(
  samples: BradfordData['samples'],
  result: BradfordResult,
  loading: WesternData['loading'],
  selected: number[],
): BradfordHandoff {
  const usable: number[] = [];
  const rows = samples.map((sample, index) => {
    const name = sample.name || `시료 ${index + 1}`;
    const concentration = result.samples[index]?.stockUgPerUl ?? null;
    const warnings = result.samples[index]?.flags.map((flag) => flagLabels[flag]) ?? [];
    const plan = loadingPlan(concentration, loading);
    const excluded = plan
      ? plan.ok ? null : `현재 조건에서 조제 불가 (최소 ${concentrationText(plan.minConc)} µg/µL)`
      : concentration === null || !Number.isFinite(concentration) ? '농도 계산 불가' : '양수 농도 필요';
    if (excluded === null) usable.push(index);
    return { name, concentration, plan, warnings, excluded };
  });
  // The selection order becomes the lane order in Western.
  const chosen = [...new Set(selected.filter((index) => rows[index]?.excluded === null))];
  const warned = chosen.flatMap((index) => {
    const { name, warnings } = rows[index];
    return warnings.length ? [{ name, warnings }] : [];
  });
  return { rows, usable, chosen, warned, curveWarnings: result.warnings };
}
