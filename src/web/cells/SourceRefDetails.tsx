import type { SourceRef } from '../../shared/cell-line';
import { FIELD_USAGE_LABELS, MEDIUM_PURPOSE_LABELS } from '../../shared/literature';
import type { ReportSource } from '../../shared/literature';

export function sourceDisplayName(
  label: string,
  { key, pmcid, kind, year, index }: Partial<Pick<ReportSource, 'key' | 'pmcid' | 'kind' | 'year'>> & { index?: number } = {},
) {
  const text = label.trim();
  const opaque = !text || text === key || text === pmcid || /^(?:PMC\d+|PMID[:\s]*\d+|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(text);
  if (!opaque) return text;
  const type = kind === 'paper' ? '논문' : kind === 'provider' ? '분양처 자료' : '이름이 등록되지 않은 출처';
  return `${type}${index === undefined ? '' : ` ${index + 1}`}${year ? ` (${year})` : ''}`;
}

/** 저장된 출처 근거(원문 문장, 채택 사유, 용도·사용 상태)를 다시 볼 수 있게 보여 준다. */
export function SourceRefDetails({ sourceRef, expanded = false }: { sourceRef: SourceRef; expanded?: boolean }) {
  const badges = [
    sourceRef.usage === 'explicit_not_used' ? FIELD_USAGE_LABELS.explicit_not_used : null,
    sourceRef.purpose && sourceRef.purpose !== 'growth' ? `원문 용도: ${MEDIUM_PURPOSE_LABELS[sourceRef.purpose]}` : null,
    sourceRef.purposeConfirmed ? '용도 다름 확인함' : null,
  ].filter((b): b is string => b !== null);
  return (
    <details open={expanded} className="mt-1 break-words text-fg-muted">
      <summary className="cursor-pointer">
        {sourceDisplayName(sourceRef.sourceLabel, { key: sourceRef.sourceKey })}
        {badges.map((b) => (
          <span key={b} className="ml-2 rounded bg-sunken px-1 text-xs">
            {b}
          </span>
        ))}
      </summary>
      {sourceRef.reason && (
        <p className="mt-2 text-fg">
          <span className="text-xs text-fg-muted">채택 사유 · </span>
          {sourceRef.reason}
        </p>
      )}
      <blockquote className="mt-2 whitespace-pre-wrap border-l-2 border-line pl-3">{sourceRef.quote || '근거 문장 미등록'}</blockquote>
      {!!sourceRef.evidenceIds?.length && <p className="mt-1 text-xs">연결된 원문 근거 {sourceRef.evidenceIds.length}개</p>}
      {/^https?:\/\//i.test(sourceRef.url) && (
        <a className="mt-1 inline-block text-accent" href={sourceRef.url} target="_blank" rel="noreferrer">
          원문 열기
        </a>
      )}
    </details>
  );
}
