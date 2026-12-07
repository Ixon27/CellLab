import { describe, expect, it } from 'vitest';
import { overviewSelection, readableViewport, reframeViewport } from '../src/web/cells/lineage-viewport';

const inline = { width: 620, height: 360 };
const focus = { width: 1420, height: 760 };

const screenPoint = (point: { x: number; y: number }, viewport: { x: number; y: number; zoom: number }) => ({
  x: point.x * viewport.zoom + viewport.x,
  y: point.y * viewport.zoom + viewport.y,
});

describe('lineage viewport', () => {
  it('starts at readable scale even when the selected branch is far from the graph origin', () => {
    const selected = { x: 4300, y: 1120 };
    const viewport = readableViewport(selected, inline);
    expect(screenPoint(selected, viewport)).toEqual({ x: 310, y: 180 });
    expect(screenPoint({ x: selected.x + 16, y: selected.y }, viewport).x).toBe(326);
  });

  it('keeps the same area in view when entering focus mode with a panned and zoomed viewport', () => {
    const viewport = { x: -390, y: -30, zoom: 0.5 };
    const worldCenter = { x: 1400, y: 420 };
    const focused = reframeViewport(viewport, inline, focus);
    expect(screenPoint(worldCenter, focused)).toEqual({ x: 710, y: 380 });
    expect(reframeViewport(focused, focus, inline)).toEqual(viewport);
  });

  it('preserves the saved framing around the previous node when its branch is laid out again', () => {
    const saved = { x: -190, y: -10, zoom: 0.5 };
    const before = { x: 700, y: 200 };
    const after = { x: 1150, y: 520 };
    const narrow = { width: 400, height: 300 };
    const restored = reframeViewport(saved, inline, narrow, after.x - before.x, after.y - before.y);
    expect(screenPoint(before, saved)).toEqual({ x: 160, y: 90 });
    expect(screenPoint(after, restored)).toEqual({ x: 50, y: 60 });
  });

  it('tracks the selected marker even at an extreme fit scale and avoids clipping its label at the top', () => {
    const node = { x: 4300, y: 1120 };
    const viewport = { x: 190, y: 2, zoom: 0.025 };
    const marker = overviewSelection(node, 104, viewport, inline);
    expect(marker).toEqual({ x: 297.5, y: 30, labelY: 39.3, below: true });

    const panned = overviewSelection(node, 104, { ...viewport, x: 100, y: 102 }, inline);
    expect(panned).toEqual({ x: 207.5, y: 130, labelY: 120.7, below: false });
    expect(overviewSelection(node, 104, { ...viewport, x: -120 }, inline)).toBeNull();
  });
});
