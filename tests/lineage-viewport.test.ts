import { describe, expect, it } from 'vitest';
import {
  lineageLandmarkIds, pickLineageNode, placeLineageLabels, readableViewport, readingBranch, reframeViewport,
  type LineageAnchor,
} from '../src/web/cells/lineage-viewport';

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

  it('prioritizes visible splits and merges, rather than labeling every linear step or a filtered branch', () => {
    const ids = ['root', 'step', 'split', 'left', 'right', 'merge', 'leaf', 'isolated'];
    const edges = [
      { source: 'root', target: 'step' },
      { source: 'step', target: 'split' },
      { source: 'step', target: 'filtered' },
      { source: 'split', target: 'left' },
      { source: 'split', target: 'right' },
      { source: 'left', target: 'merge' },
      { source: 'right', target: 'merge' },
      { source: 'merge', target: 'leaf' },
    ];
    expect(lineageLandmarkIds(ids, edges)).toEqual(['split', 'merge', 'root', 'isolated']);
  });

  it('keeps an extreme-fit selection readable, and moves its caption inside the canvas at the top or sides', () => {
    const selected = { id: 'selected', x: 4300, y: 1120, height: 104, selected: true };
    const viewport = { x: 190, y: 2, zoom: 0.025 };
    const [top] = placeLineageLabels([selected], viewport, inline);
    expect(top.point).toEqual({ x: 297.5, y: 30 });
    expect(top.rect.top).toBeCloseTo(39.3);

    const [panned] = placeLineageLabels([selected], { ...viewport, x: -106.5, y: 102 }, inline);
    expect(panned.point).toEqual({ x: 1, y: 130 });
    expect(panned.rect.left).toBeGreaterThan(0);
    expect(panned.rect.top + panned.rect.height).toBeLessThan(panned.point.y);
    expect(panned.rect.height).toBe(top.rect.height);
    expect(placeLineageLabels([selected], { ...viewport, x: -120 }, inline)).toEqual([]);
  });

  it('omits crowded landmarks and fits the remaining labels around the inspection card', () => {
    const anchors = [
      { id: 'selected', x: 2600, y: 3600, height: 104, selected: true },
      { id: 'crowded', x: 2640, y: 3600, height: 104 },
      { id: 'branch', x: 8600, y: 3600, height: 104 },
      { id: 'blocked', x: 2600, y: 400, height: 104 },
    ];
    const viewport = { x: 0, y: 0, zoom: 0.05 };
    const inspection = { id: 'leaf', point: { x: 120, y: 235 }, rect: { left: 8, top: 8, width: 300, height: 65 } };
    const labels = placeLineageLabels(anchors, viewport, inline, inspection);
    expect(labels.map(({ id }) => id)).toEqual(['selected', 'branch']);
    expect(labels[0].rect.left + labels[0].rect.width).toBeLessThan(labels[1].rect.left);
  });

  it('limits the number of passive captions even when many branches fit without collisions', () => {
    const branches = Array.from({ length: 14 }, (_, index) => ({
      id: `branch-${index}`, x: (100 + (index % 7) * 185) * 10,
      y: (220 + Math.floor(index / 7) * 240) * 10, height: 104,
    }));
    const labels = placeLineageLabels(branches, { x: 0, y: 0, zoom: 0.1 }, focus);
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThan(branches.length);
  });

  it('picks an unannotated node or plate near the pointer at deep fit without grabbing empty canvas', () => {
    const nodes: LineageAnchor[] = [
      { id: 'branch', x: 4200, y: 1120, height: 104 },
      { id: 'unannotated', x: 4500, y: 1200, height: 104 },
      { id: 'plate', x: 4800, y: 1180, height: 44 },
    ];
    const viewport = { x: 185, y: 6, zoom: 0.02 };
    expect(pickLineageNode(nodes, { x: 276, y: 33 }, viewport, inline)).toBe('unannotated');
    expect(pickLineageNode(nodes, { x: 284, y: 33 }, viewport, inline)).toBe('plate');
    expect(pickLineageNode(nodes, { x: 284, y: 50 }, viewport, inline)).toBeUndefined();
  });
});
