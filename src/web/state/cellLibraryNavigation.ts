import { useMemo } from 'react';
import { useSearch } from 'wouter/use-browser-location';

export function useCellSearch() {
  // The top-level wouter hook decodes the whole query before URLSearchParams can parse it.
  const search = useSearch();
  return useMemo(() => new URLSearchParams(search), [search]);
}

export function isCellLibrary(path: string): boolean {
  return /^\/cells\/?$/i.test(path);
}

export function cellHref(path: string, q: string, extra?: Record<string, string>): string {
  if (!q && !extra) return path;
  const search = new URLSearchParams(extra);
  if (q) search.set('q', q);
  return `${path}?${search}`;
}
