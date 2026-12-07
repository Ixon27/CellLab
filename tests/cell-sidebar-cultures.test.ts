import { parse } from 'node-html-parser';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Router } from 'wouter';
import { CellSidebarCultures, followSidebarSelection } from '../src/web/components/CellSidebarCultures';

const cultures = [
  { id: 'past', label: '첫 기록', passage: 1, status: 'split' },
  { id: 'active', label: '현재 배양', passage: 2, status: 'active' },
  { id: 'archived', label: '둘째 기록', passage: 2, status: 'frozen' },
] as const;
const q = '배양 + A&B';

function sidebar(records: Parameters<typeof CellSidebarCultures>[0]['cultures'], nodeId: string | null = null, endedOpen = false) {
  const children = createElement(CellSidebarCultures, {
    cultures: records, lineId: 'line', q, nodeId, endedOpen, onToggleEnded: () => {},
  });
  const page = parse(renderToStaticMarkup(createElement(Router, { ssrPath: '/cells/line', children })));
  const button = page.querySelector('button');
  const links = page.querySelectorAll('a');
  const ids = links.map(link => new URL(link.getAttribute('href')!, 'https://cell.test').searchParams.get('node'));
  return { button, links, ids };
}

describe('세포주 사이드바 배양 목록', () => {
  it('shows active cultures first and reveals the historical group only when opened', () => {
    const collapsed = sidebar(cultures);
    expect(collapsed.ids).toEqual(['active']);
    expect(collapsed.button?.textContent).toBe('종료된 배양 2개');
    expect(collapsed.button?.getAttribute('aria-expanded')).toBe('false');

    const opened = sidebar(cultures, null, true);
    expect(opened.ids).toEqual(['active', 'past', 'archived']);
    expect(opened.button?.getAttribute('aria-expanded')).toBe('true');
    expect(opened.links.find(link => link.textContent.includes('첫 기록'))?.querySelector('.sr-only')?.textContent).toBe('종료');
    expect(opened.links[0]?.querySelector('.sr-only')?.textContent).toBe('활성');
    for (const link of opened.links) {
      const url = new URL(link.getAttribute('href')!, 'https://cell.test');
      expect(url.pathname).toBe('/cells/line');
      expect(url.searchParams.get('tab')).toBe('lineage');
      expect(url.searchParams.get('q')).toBe(q);
    }
  });

  it('pins an ended deep-linked culture without duplicates or an automatic expansion', () => {
    const ended = sidebar(cultures, 'archived');
    expect(ended.ids).toEqual(['active', 'archived']);
    expect(ended.links[1]?.getAttribute('aria-current')).toBe('page');
    expect(ended.button?.getAttribute('aria-expanded')).toBe('false');
    expect(sidebar(cultures, 'past').ids).toEqual(['active', 'past']);
    expect(sidebar(cultures, 'archived', true).ids).toEqual(['active', 'past', 'archived']);

    const active = sidebar(cultures, 'active');
    expect(active.ids).toEqual(['active']);
    expect(active.links[0]?.getAttribute('aria-current')).toBe('page');
    expect(sidebar(cultures, 'active', true).ids).toEqual(['active', 'past', 'archived']);
  });

  it('keeps all-ended lines usable and omits the history toggle for all-active and empty lines', () => {
    const allEnded = [cultures[0], cultures[2]];
    expect(sidebar(allEnded).button?.textContent).toBe('종료된 배양 2개');
    expect(sidebar(allEnded).ids).toEqual([]);
    expect(sidebar(allEnded, 'past').ids).toEqual(['past']);
    expect(sidebar(allEnded, null, true).ids).toEqual(['past', 'archived']);
    expect(sidebar([cultures[1]]).button).toBeNull();
    const empty = sidebar([]);
    expect(empty.button).toBeNull();
    expect(empty.ids).toEqual([]);
  });

  it('respects a closed line until a different record or line is selected', () => {
    const closed = { selectedLine: 'line', selectedNode: 'past', expandedLine: null };
    expect(followSidebarSelection(closed, 'line', 'past').expandedLine).toBeNull();
    expect(followSidebarSelection(closed, 'line', null).expandedLine).toBeNull();
    expect(followSidebarSelection(closed, 'line', 'active').expandedLine).toBe('line');
    expect(followSidebarSelection(closed, 'other', null).expandedLine).toBe('other');
  });
});
