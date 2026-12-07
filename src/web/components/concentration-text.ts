const decimal = new Intl.NumberFormat('ko-KR', { maximumSignificantDigits: 6, useGrouping: false });
const scientific = new Intl.NumberFormat('ko-KR', { maximumSignificantDigits: 6, notation: 'scientific' });

/** Presentation only: keep the original double in records, calculations and edit drafts. */
export function concentrationText(value: number): string {
  const magnitude = Math.abs(value);
  return (magnitude !== 0 && (magnitude < 0.0001 || magnitude >= 1e9) ? scientific : decimal).format(value === 0 ? 0 : value);
}
