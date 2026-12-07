type LibraryFilters = { query: string; category: string };

export function protocolLibraryFilters(search: URLSearchParams): LibraryFilters {
  return { query: search.get('q') ?? '', category: search.get('category') ?? '' };
}

export function protocolLibraryHref(path: string, { query, category }: LibraryFilters): string {
  if (!query && !category) return path;
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  if (category) params.set('category', category);
  return `${path}?${params}`;
}
