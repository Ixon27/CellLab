export function cellDetailHref(
  id: string,
  search: string,
  tab: string,
  selection?: { node?: string | null; plate?: string | null; profile?: string | null; protocol?: string | null },
) {
  const params = new URLSearchParams(search);
  params.set('tab', tab);
  if (selection) {
    for (const [key, value] of Object.entries(selection)) {
      if (value === null) params.delete(key);
      else if (value !== undefined) params.set(key, value);
    }
  }
  return `/cells/${encodeURIComponent(id)}?${params}`;
}
