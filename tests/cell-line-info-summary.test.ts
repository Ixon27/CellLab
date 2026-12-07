import { parse } from 'node-html-parser';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { CellLineDto } from '../src/shared/cell-line';
import { cellLinePayload, createCellLineDraft } from '../src/web/cells/cell-line-draft';
import { CellLineInfoSummary } from '../src/web/cells/CellLineInfoSummary';

function readout(fields: Partial<CellLineDto>) {
  const line: CellLineDto = {
    ...cellLinePayload(createCellLineDraft({ name: '세포주 A' }))!,
    id: 'line',
    sopProtocolId: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...fields,
  };
  return parse(renderToStaticMarkup(createElement(CellLineInfoSummary, { line })));
}

describe('세포주 정보 요약', () => {
  it('omits blank fields without dropping zero or flattening saved notes', () => {
    const notes = '첫 줄\n둘째 줄 <메모>';
    const page = readout({ synonyms: ['', '별칭 A', ' ', '별칭 B'], species: ' ', maxPassage: 0, notes });
    const fields = Object.fromEntries(page.querySelectorAll('dt').map((entry) => [entry.textContent, entry.nextElementSibling?.textContent]));
    expect(fields).toMatchObject({ 이름: '세포주 A', 별칭: '별칭 A, 별칭 B', '최대 passage': '0' });
    expect(fields).not.toHaveProperty('종');
    expect(fields).not.toHaveProperty('분양처 URL');
    expect(page.querySelector('p')?.textContent).toBe(notes);
  });

  it('renders legacy and malformed source addresses as text and links only absolute HTTP(S) sources', () => {
    const unsafe = 'javascript:alert(1)';
    const malformed = 'https://';
    const https = 'https://example.com/catalog?item=123&ref=bank';
    const http = 'http://example.org/catalog/456';
    const page = readout({
      providerUrl: unsafe,
      providers: [
        { database: 'Bank X', accession: 'legacy', url: malformed },
        { database: 'Bank Y', accession: '123', url: https },
        { database: 'Bank Z', accession: '456', url: http },
      ],
    });
    expect(page.textContent).toContain(unsafe);
    expect(page.textContent).toContain(malformed);
    expect(page.querySelectorAll('a').map((link) => [link.getAttribute('href'), link.getAttribute('rel')])).toEqual([
      [https, 'noopener noreferrer'],
      [http, 'noopener noreferrer'],
    ]);
  });
});
