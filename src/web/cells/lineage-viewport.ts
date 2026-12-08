import type { Edge, Node, Rect, Viewport, XYPosition } from '@xyflow/react';

export interface GraphSize {
  width: number;
  height: number;
}

// A culture card at this scale still has room for two lines of name and one line of state.
export const MIN_LINEAGE_ZOOM = 0.44;

/** Fit the real node bounds (including disconnected lots). Never trade names for a smaller camera. */
export function overviewViewport(bounds: Rect, size: GraphSize, point: XYPosition, atZoom?: number) {
  const inset = 12;
  const fit = Math.min(1, (size.width - 2 * inset) / bounds.width, (size.height - 2 * inset) / bounds.height);
  const zoom = atZoom ?? Math.max(MIN_LINEAGE_ZOOM, fit);
  const offset = (start: number, length: number, screen: number, center: number) => {
    if (length * zoom <= screen - 2 * inset) return screen / 2 - (start + length / 2) * zoom;
    return Math.max(screen - inset - (start + length) * zoom, Math.min(inset - start * zoom, screen / 2 - center * zoom));
  };
  return { viewport: { x: offset(bounds.x, bounds.width, size.width, point.x), y: offset(bounds.y, bounds.height, size.height, point.y), zoom },
    needsMap: fit < MIN_LINEAGE_ZOOM };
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
