import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SourceRefDetails, sourceDisplayName } from '../src/web/cells/SourceRefDetails';

describe('저장된 출처 근거 표시', () => {
  it('자료 제목이 비어 있거나 내부 키뿐이어도 제목과 연도를 읽을 수 있다', () => {
    expect(sourceDisplayName('  가상 기록의 제목  ', { kind: 'paper', pmcid: 'PMC99000001' })).toBe('가상 기록의 제목');
    expect(sourceDisplayName('PMC99000001', { kind: 'paper', year: 2020, index: 1 })).toBe('논문 2 (2020)');
    expect(sourceDisplayName('bank/internal-ref', { key: 'bank/internal-ref', kind: 'provider', index: 0 })).toBe('분양처 자료 1');
  });

  it('이전 채택 근거의 원문과 사유는 보존하되 내부 식별자는 노출하지 않는다', () => {
    const html = renderToStaticMarkup(createElement(SourceRefDetails, {
      sourceRef: {
        field: 'base_medium',
        sourceLabel: 'legacy-source-key',
        sourceKey: 'legacy-source-key',
        url: 'https://example.invalid/report',
        quote: '가상 자료의 원문 문장',
        reason: '가상 자료의 채택 사유',
        evidenceIds: ['internal-quote-ref-a', 'internal-quote-ref-b'],
      },
    }));
    expect(html).toContain('이름이 등록되지 않은 출처');
    expect(html).toContain('가상 자료의 원문 문장');
    expect(html).toContain('가상 자료의 채택 사유');
    expect(html).toContain('https://example.invalid/report');
    expect(html).not.toMatch(/legacy-source-key|internal-quote-ref/);
  });
});
