import type { Viewport, XYPosition } from '@xyflow/react';

export interface GraphSize {
  width: number;
  height: number;
}

export function readableViewport(center: XYPosition, size: GraphSize): Viewport {
  return { x: size.width / 2 - center.x, y: size.height / 2 - center.y, zoom: 1 };
}

/** Keep the same graph point under the center when resizing or when its layout position moves. */
export function reframeViewport(viewport: Viewport, from: GraphSize, to: GraphSize, deltaX = 0, deltaY = 0): Viewport {
  return {
    x: viewport.x + (to.width - from.width) / 2 - deltaX * viewport.zoom,
    y: viewport.y + (to.height - from.height) / 2 - deltaY * viewport.zoom,
    zoom: viewport.zoom,
  };
}

/** Project just the selected marker and its label; the underlying overview stays at fit scale. */
export function overviewSelection(center: XYPosition, height: number, viewport: Viewport, size: GraphSize) {
  const { zoom } = viewport;
  const x = center.x * zoom + viewport.x;
  const y = center.y * zoom + viewport.y;
  if (x < 0 || x > size.width || y < 0 || y > size.height) return null;
  const offset = height * zoom / 2 + 8;
  const below = y - offset < 44;
  return { x, y, labelY: below ? y + offset : y - offset, below };
}
