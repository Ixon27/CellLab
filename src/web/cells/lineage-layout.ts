import dagre from '@dagrejs/dagre';

// Keep ordinary ranks close enough for seven generations in an inline work area. Height accommodates wrapped names.
export const NODE_SIZE = { lineage: { width: 200, height: 152 }, plate: { width: 144, height: 44 } } as const;
type Entries = readonly (readonly [string, keyof typeof NODE_SIZE])[];
type Links = readonly (readonly [string, string])[];

export function lineagePositions(ids: Entries, links: Links) {
  const g = new dagre.graphlib.Graph();
  g.setGraph({ rankdir: 'LR', nodesep: 24, ranksep: 52, edgesep: 16 });
  g.setDefaultEdgeLabel(() => ({}));
  for (const [id, type] of ids) g.setNode(id, { ...NODE_SIZE[type] });
  for (const [source, target] of links) if (g.hasNode(source) && g.hasNode(target)) g.setEdge(source, target);
  dagre.layout(g);
  return new Map(ids.map(([id, type]) => {
    const p = g.node(id) as { x: number; y: number };
    return [id, { x: p.x - NODE_SIZE[type].width / 2, y: p.y - NODE_SIZE[type].height / 2 }];
  }));
}
