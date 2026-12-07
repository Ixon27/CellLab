import { describe, expect, it } from 'vitest';
import { protocolLibraryFilters, protocolLibraryHref } from '../src/web/state/protocolLibraryNavigation';

const origin = 'http://localhost';

function returnToLibrary(href: string) {
  return protocolLibraryHref('/protocols', protocolLibraryFilters(new URL(href, origin).searchParams));
}

describe('protocol library navigation', () => {
  it('carries a literal title/body query and category through a detail URL and back', () => {
    const query = '검수 + & # 100% ';
    const list = `/protocols?q=${encodeURIComponent(query)}&category=other`;
    const detail = new URL(protocolLibraryHref('/protocols/sample', protocolLibraryFilters(new URL(list, origin).searchParams)), origin);

    expect(detail.searchParams.get('q')).toBe(query);
    expect(detail.searchParams.get('category')).toBe('other');
    expect(detail.hash).toBe('');
    const back = new URL(returnToLibrary(detail.href), origin);
    expect(back.pathname).toBe('/protocols');
    expect(back.searchParams.get('q')).toBe(query);
    expect(back.searchParams.get('category')).toBe('other');
  });

  it('preserves category-only filtering without importing history or nested cell library parameters', () => {
    const cellSearch = encodeURIComponent('q=catalog+search&tab=protocols&protocol=sample');
    expect(returnToLibrary(`/protocols/sample?category=other&history=1&edit=1&cellSearch=${cellSearch}`))
      .toBe('/protocols?category=other');
    expect(returnToLibrary(`/protocols/sample?history=1&cellSearch=${cellSearch}`)).toBe('/protocols');
  });
});
