import { describe, expect, it } from 'vitest';
import { fitLineageViewport, readableViewport, reframeViewport } from '../src/web/cells/lineage-viewport';
import { getNodesBounds } from '@xyflow/react';
import { lineagePositions, NODE_SIZE } from '../src/web/cells/lineage-layout';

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

  it('fits all seven generations without clipping the first or last card or overlapping siblings', () => {
    const parents = [-1, 0, 0, 1, 1, 2, 3, 3, 4, 5, 6, 8, 9, 10, 11, 13];
    const ids = parents.map((_, i) => [String(i), 'lineage'] as const);
    const positions = lineagePositions(ids, parents.flatMap((p, i) => p < 0 ? [] : [[String(p), String(i)] as const]));
    const nodes = ids.map(([id, type]) => ({ id, data: {}, position: positions.get(id)!, ...NODE_SIZE[type] }));
    const size = { width: 791, height: 499 };
    const viewport = fitLineageViewport(getNodesBounds(nodes), size);
    for (const n of nodes) {
      const start = screenPoint(n.position, viewport);
      const end = screenPoint({ x: n.position.x + n.width, y: n.position.y + n.height }, viewport);
      expect(start.x).toBeGreaterThanOrEqual(11.99); expect(end.x).toBeLessThanOrEqual(size.width - 11.99);
      expect(start.y).toBeGreaterThan(0); expect(end.y).toBeLessThan(size.height);
      expect(end.x).toBeGreaterThan(start.x);
      for (const other of nodes.filter(o => o !== n && o.position.x === n.position.x)) {
        expect(Math.abs(other.position.y - n.position.y)).toBeGreaterThan(n.height);
      }
    }
  });

  it('fits every card of a long or tall lineage instead of clamping the view to one end', () => {
    for (const bounds of [{ x: -1200, y: 40, width: 30_000, height: 104 }, { x: 40, y: -800, width: 232, height: 16_000 }]) {
      const v = fitLineageViewport(bounds, inline);
      const first = screenPoint(bounds, v);
      const last = screenPoint({ x: bounds.x + bounds.width, y: bounds.y + bounds.height }, v);
      expect(first.x).toBeGreaterThanOrEqual(0);
      expect(first.y).toBeGreaterThanOrEqual(0);
      expect(last.x).toBeLessThanOrEqual(inline.width);
      expect(last.y).toBeLessThanOrEqual(inline.height);
      expect(last.x).toBeGreaterThan(first.x);
      expect(last.y).toBeGreaterThan(first.y);
    }
  });

  it('centers a single card without magnifying it', () => {
    const bounds = { x: 4000, y: -810, width: 232, height: 104 };
    const center = { x: bounds.x + 116, y: bounds.y + 52 };
    const viewport = fitLineageViewport(bounds, inline);
    expect(viewport.zoom).toBe(1);
    expect(screenPoint(center, viewport)).toEqual({ x: inline.width / 2, y: inline.height / 2 });
  });
});
