import { describe, expect, it } from 'vitest';
import { MIN_LINEAGE_ZOOM, overviewViewport, readableViewport, readingBranch, reframeViewport } from '../src/web/cells/lineage-viewport';
import { getNodesBounds } from '@xyflow/react';
import { lineagePositions, NODE_SIZE } from '../src/web/cells/lineage-layout';

const inline = { width: 620, height: 360 };
const focus = { width: 1420, height: 760 };

const screenPoint = (point: { x: number; y: number }, viewport: { x: number; y: number; zoom: number }) => ({
  x: point.x * viewport.zoom + viewport.x,
  y: point.y * viewport.zoom + viewport.y,
});

describe('lineage viewport', () => {
  const card = (id: string, x: number, y: number) => ({ id, position: { x, y }, width: 232, height: 104 });
  const selected = card('P45', 4300, 1120);
  const before = card('P44', 3988, 1120), after = card('P46', 4612, 1180), fork = card('other', 4612, -2800);
  const nodes = new Map([selected, fork, after, before].map((n) => [n.id, n]));
  const edges = [{ source: 'P44', target: 'P45' }, { source: 'P45', target: 'other' }, { source: 'P45', target: 'P46' }];
  const branch = readingBranch(selected, nodes, edges);
  it('opens on the selected parent and child at reading size, even with a distant fork', () => {
    const v = readableViewport(branch, focus);
    expect(v.zoom * 16).toBeGreaterThanOrEqual(15);
    for (const n of [before, selected, after]) {
      const p = screenPoint(n.position, v);
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.x + n.width * v.zoom).toBeLessThanOrEqual(focus.width);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y + n.height * v.zoom).toBeLessThanOrEqual(focus.height);
    }
    expect(screenPoint(fork.position, v).y).toBeLessThan(0);
  });
  it('keeps a complete readable selection on a narrow canvas, including at the end of a branch', () => {
    for (const n of [before, selected, after]) {
      const v = readableViewport(readingBranch(n, nodes, edges), { width: 330, height: 260 });
      expect(v.zoom * 16).toBeGreaterThanOrEqual(15);
      const p = screenPoint(n.position, v);
      expect(p.x).toBeGreaterThanOrEqual(17);
      expect(p.x + n.width * v.zoom).toBeLessThanOrEqual(313);
    }
  });
  it('centers a lone card with no visible connections', () => {
    const v = readableViewport(readingBranch(selected, new Map([[selected.id, selected]]), edges), inline);
    expect(screenPoint({ x: 4416, y: 1172 }, v).x).toBeCloseTo(inline.width / 2);
    expect(screenPoint({ x: 4416, y: 1172 }, v).y).toBeCloseTo(inline.height / 2);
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

  it('fits all 16 named cards of a seven-generation tree in a regular 791px canvas, with no map or overlapping siblings', () => {
    const parents = [-1, 0, 0, 1, 1, 2, 3, 3, 4, 5, 6, 8, 9, 10, 11, 13];
    const ids = parents.map((_, i) => [String(i), 'lineage'] as const);
    const positions = lineagePositions(ids, parents.flatMap((p, i) => p < 0 ? [] : [[String(p), String(i)] as const]));
    const nodes = ids.map(([id, type]) => ({ id, data: {}, position: positions.get(id)!, ...NODE_SIZE[type] }));
    const size = { width: 791, height: 499 };
    const { viewport, needsMap } = overviewViewport(getNodesBounds(nodes), size, nodes[1].position);
    expect(needsMap).toBe(false);
    for (const n of nodes) {
      const start = screenPoint(n.position, viewport);
      const end = screenPoint({ x: n.position.x + n.width, y: n.position.y + n.height }, viewport);
      expect(start.x).toBeGreaterThanOrEqual(11.99); expect(end.x).toBeLessThanOrEqual(size.width - 11.99);
      expect(start.y).toBeGreaterThan(0); expect(end.y).toBeLessThan(size.height);
      expect(end.x - start.x).toBeGreaterThan(88);
      for (const other of nodes.filter(o => o !== n && o.position.x === n.position.x)) {
        expect(Math.abs(other.position.y - n.position.y)).toBeGreaterThan(n.height);
      }
    }
  });

  it('keeps the selected end readable on an extremely long or tall lineage and permits navigation to the other end', () => {
    for (const bounds of [{ x: 0, y: -100, width: 30_000, height: 104 }, { x: -20, y: 0, width: 232, height: 16_000 }]) {
      const end = { x: bounds.x + bounds.width - 116, y: bounds.y + bounds.height - 52 };
      const start = { x: bounds.x + 116, y: bounds.y + 52 };
      const atEnd = overviewViewport(bounds, inline, end);
      expect(atEnd.needsMap).toBe(true); expect(atEnd.viewport.zoom).toBe(MIN_LINEAGE_ZOOM);
      const atStart = overviewViewport(bounds, inline, start, atEnd.viewport.zoom);
      for (const [target, frame] of [[end, atEnd], [start, atStart]] as const) {
        const pt = screenPoint(target, frame.viewport);
        expect(pt.x - 116 * frame.viewport.zoom).toBeGreaterThanOrEqual(11.99);
        expect(pt.y - 52 * frame.viewport.zoom).toBeGreaterThanOrEqual(11.99);
        expect(pt.x + 116 * frame.viewport.zoom).toBeLessThanOrEqual(inline.width - 11.99);
        expect(pt.y + 52 * frame.viewport.zoom).toBeLessThanOrEqual(inline.height - 11.99);
      }
      const prevEnd = screenPoint(end, atStart.viewport);
      expect(prevEnd.x > inline.width || prevEnd.y > inline.height).toBe(true);
    }
  });

  it('centers a small or filtered graph without magnifying it or showing a navigator', () => {
    const bounds = { x: 4000, y: -810, width: 232, height: 104 };
    const center = { x: bounds.x + 116, y: bounds.y + 52 };
    const { viewport, needsMap } = overviewViewport(bounds, inline, center);
    expect(needsMap).toBe(false); expect(viewport.zoom).toBe(1);
    expect(screenPoint(center, viewport)).toEqual({ x: inline.width / 2, y: inline.height / 2 });
  });
});
