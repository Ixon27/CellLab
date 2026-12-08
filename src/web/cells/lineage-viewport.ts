import { getViewportForBounds, type Rect, type Viewport, type XYPosition } from '@xyflow/react';

export interface GraphSize {
  width: number;
  height: number;
}

export function readableViewport(center: XYPosition, size: GraphSize): Viewport {
  return { x: size.width / 2 - center.x, y: size.height / 2 - center.y, zoom: 1 };
}

export function fitLineageViewport(bounds: Rect, size: GraphSize): Viewport {
  return getViewportForBounds(bounds, size.width, size.height, 0, 1, 0.16);
}

/** Keep the same graph point under the center when resizing or when its layout position moves. */
export function reframeViewport(viewport: Viewport, from: GraphSize, to: GraphSize, deltaX = 0, deltaY = 0): Viewport {
  return {
    x: viewport.x + (to.width - from.width) / 2 - deltaX * viewport.zoom,
    y: viewport.y + (to.height - from.height) / 2 - deltaY * viewport.zoom,
    zoom: viewport.zoom,
  };
}
