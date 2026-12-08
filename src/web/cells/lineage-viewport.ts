import type { Edge, Node, Viewport, XYPosition } from '@xyflow/react';

export interface GraphSize {
  width: number;
  height: number;
}

export interface LineageAnchor extends XYPosition {
  id: string;
  height: number;
  selected?: boolean;
}

export interface GraphRect extends GraphSize {
  left: number;
  top: number;
}

const overviewLabelHeight = 40;
const canvasInset = 8;
const markerGap = 8;
const labelGap = 5;
const maxOverviewLabels = 7;

export function lineageZoomLevel(zoom: number) {
  return zoom < 0.6 ? 'far' : zoom < 0.8 ? 'compact' : 'detail';
}

type PositionedNode = Pick<Node, 'id' | 'position' | 'width' | 'height'>;

/** A reading view follows one hop in each direction. A distant fork must not shrink the current card. */
export function readingBranch(selected: PositionedNode, nodes: ReadonlyMap<string, PositionedNode>, edges: readonly Pick<Edge, 'source' | 'target'>[]) {
  const centerY = (n: PositionedNode) => n.position.y + (n.height ?? 0) / 2;
  const y = centerY(selected);
  let parent: PositionedNode | undefined, child: PositionedNode | undefined;
  for (const edge of edges) {
    if (edge.target === selected.id) {
      const n = nodes.get(edge.source);
      if (n && (!parent || Math.abs(centerY(n) - y) < Math.abs(centerY(parent) - y))) parent = n;
    }
    if (edge.source === selected.id) {
      const n = nodes.get(edge.target);
      if (n && (!child || Math.abs(centerY(n) - y) < Math.abs(centerY(child) - y))) child = n;
    }
  }
  const focus = { left: selected.position.x, top: selected.position.y, width: selected.width ?? 0, height: selected.height ?? 0 };
  let left = focus.left, top = focus.top, right = left + focus.width, bottom = top + focus.height;
  for (const n of [parent, child]) {
    if (!n) continue;
    left = Math.min(left, n.position.x);
    top = Math.min(top, n.position.y);
    right = Math.max(right, n.position.x + (n.width ?? 0));
    bottom = Math.max(bottom, n.position.y + (n.height ?? 0));
  }
  return { focus, bounds: { left, top, width: right - left, height: bottom - top } };
}

export function readableViewport({ focus, bounds }: ReturnType<typeof readingBranch>, size: GraphSize): Viewport {
  const margin = 18;
  const zoom = Math.max(0.95, Math.min(1.15, (size.width - 2 * margin) / Math.max(1, bounds.width), (size.height - 2 * margin) / Math.max(1, bounds.height)));
  // On narrow canvases pan to see the rest, rather than scaling the labels into dots.
  const offset = (screen: number, start: number, length: number, around: number) => {
    const center = start + length / 2;
    const room = Math.max(0, (screen - length * zoom) / 2 - margin);
    return screen / 2 - center * zoom - Math.max(-room, Math.min(room, (around - center) * zoom));
  };
  return { x: offset(size.width, focus.left, focus.width, bounds.left + bounds.width / 2),
    y: offset(size.height, focus.top, focus.height, bounds.top + bounds.height / 2), zoom };
}

/** Keep the same graph point under the center when resizing or when its layout position moves. */
export function reframeViewport(viewport: Viewport, from: GraphSize, to: GraphSize, deltaX = 0, deltaY = 0): Viewport {
  return {
    x: viewport.x + (to.width - from.width) / 2 - deltaX * viewport.zoom,
    y: viewport.y + (to.height - from.height) / 2 - deltaY * viewport.zoom,
    zoom: viewport.zoom,
  };
}

/** Prefer junctions, then the origins of visible components. Ignore plate display links. */
export function lineageLandmarkIds(ids: readonly string[], edges: readonly { source: string; target: string }[]) {
  const degrees = new Map(ids.map((id) => [id, { incoming: 0, outgoing: 0 }]));
  for (const { source, target } of edges) {
    const from = degrees.get(source);
    const to = degrees.get(target);
    if (!from || !to) continue;
    from.outgoing++;
    to.incoming++;
  }
  return [...degrees]
    .filter(([, { incoming, outgoing }]) => incoming === 0 || incoming > 1 || outgoing > 1)
    .sort(([, a], [, b]) => Math.max(b.incoming, b.outgoing) - Math.max(a.incoming, a.outgoing))
    .map(([id]) => id);
}

export function lineageScreenPoint(point: XYPosition, { x, y, zoom }: Viewport): XYPosition {
  return { x: point.x * zoom + x, y: point.y * zoom + y };
}

function overlaps(a: GraphRect, b: GraphRect) {
  return a.left < b.left + b.width + labelGap && a.left + a.width + labelGap > b.left
    && a.top < b.top + b.height + labelGap && a.top + a.height + labelGap > b.top;
}

function markerBounds({ x, y }: XYPosition): GraphRect {
  return { left: x - 5, top: y - 5, width: 10, height: 10 };
}

/** The caller supplies landmarks in priority order (selected first). Rectangles live in screen pixels. */
export function placeLineageLabels(
  anchors: readonly LineageAnchor[],
  viewport: Viewport,
  size: GraphSize,
  inspection?: { id: string; point: XYPosition; rect: GraphRect },
) {
  const labels: { id: string; point: XYPosition; rect: GraphRect; marker: GraphRect }[] = [];
  const inspectionMarker = inspection && markerBounds(inspection.point);
  for (const anchor of anchors) {
    if (labels.length === maxOverviewLabels) break;
    if (anchor.id === inspection?.id) continue;
    const point = lineageScreenPoint(anchor, viewport);
    const { x, y } = point;
    if (x < 0 || x > size.width || y < 0 || y > size.height) continue;
    const width = Math.min(anchor.selected ? 208 : 152, size.width - canvasInset * 2);
    if (width <= 0) break;
    const left = Math.max(canvasInset, Math.min(x - width / 2, size.width - width - canvasInset));
    const offset = anchor.height * viewport.zoom / 2 + markerGap;
    const marker = markerBounds(point);
    if (inspection && (overlaps(inspection.rect, marker) || (!anchor.selected && overlaps(inspectionMarker!, marker)))) continue;
    if (labels.some((label) => overlaps(label.rect, marker) || overlaps(label.marker, marker))) continue;
    for (const top of [y - offset - overviewLabelHeight, y + offset]) {
      if (top < canvasInset || top + overviewLabelHeight > size.height - canvasInset) continue;
      const rect = { left, top, width, height: overviewLabelHeight };
      if (inspection && (overlaps(inspection.rect, rect) || overlaps(inspectionMarker!, rect))) continue;
      if (labels.some((label) => overlaps(label.rect, rect) || overlaps(label.marker, rect))) continue;
      labels.push({ id: anchor.id, point, rect, marker });
      break;
    }
  }
  return labels;
}

/** Supplement the DOM hit target when a far-fit node is only a few pixels wide. */
export function pickLineageNode(byX: readonly LineageAnchor[], point: XYPosition, viewport: Viewport, size: GraphSize) {
  const x = (point.x - viewport.x) / viewport.zoom;
  const y = (point.y - viewport.y) / viewport.zoom;
  const radius = 9 / viewport.zoom;
  let start = 0;
  let end = byX.length;
  while (start < end) {
    const mid = (start + end) >>> 1;
    if (byX[mid].x < x - radius) start = mid + 1;
    else end = mid;
  }
  let closest: string | undefined;
  let distance = radius * radius;
  for (let i = start; i < byX.length && byX[i].x <= x + radius; i++) {
    const node = byX[i];
    const squared = (node.x - x) ** 2 + (node.y - y) ** 2;
    if (squared >= distance) continue;
    const screen = lineageScreenPoint(node, viewport);
    if (screen.x < 0 || screen.x > size.width || screen.y < 0 || screen.y > size.height) continue;
    distance = squared;
    closest = node.id;
  }
  return closest;
}
