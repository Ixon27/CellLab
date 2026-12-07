import { parse } from 'node-html-parser';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { Router } from 'wouter';
import type { DashboardRecentExperiment } from '../src/shared/dashboard';
import { Dashboard } from '../src/web/pages/Dashboard';
import { useApiResource } from '../src/web/state/useApiResource';

vi.mock('../src/web/state/useApiResource', () => ({ useApiResource: vi.fn() }));

const bradford: DashboardRecentExperiment = {
  kind: 'bradford', id: 'shared', title: '정량 기록', performedAt: '2026-10-01', status: null,
};
const western: DashboardRecentExperiment = {
  kind: 'western', id: 'shared', title: '블롯 기록', performedAt: '2026-10-02T09:00:00Z', status: 'in_progress',
};
const emptyMessage = '아직 실험 기록이 없습니다.';

interface CultureExample {
  id: string;
  observation: { pct: number; at: string } | null;
  alerts: boolean;
}

function renderDashboard(recentExperiments: DashboardRecentExperiment[], examples: CultureExample[] = [], remaining: number[] = [], hasRegisteredLines = !!(examples.length || remaining.length)) {
  const activeCultures = examples.map(({ id, observation, alerts }) => ({
    id, label: `보관 기록 ${id}`, lineId: 'line A', lineName: '자료 보관함', passage: 7, vessel: '보관함 B',
    startedAt: '2026-10-01T12:00:00Z', daysInCulture: 2, lastLog: null, lastConfluency: observation,
    daysSinceFeed: 2, feedOverdue: alerts, overPassage: alerts,
  }));
  const lowStock = remaining.map((vialsRemaining, i) => ({ lineId: 'line A', lotId: `lot-${i}`, label: `재고 ${i}`, lineName: '자료 보관함', vialsRemaining }));
  vi.mocked(useApiResource).mockReturnValue({
    data: { hasRegisteredLines, activeCultures, lowStock, recentExperiments }, error: null, loading: false, reload: () => {},
  });
  return renderToStaticMarkup(createElement(Router, { ssrPath: '/', children: createElement(Dashboard) }));
}

describe('대시보드 최근 실험 기록', () => {
  it('두 종류의 기록 id가 같아도 목록에서 서로 다른 실험을 연다', () => {
    const html = renderDashboard([western, bradford]);
    expect(html).toContain('최근 실험 기록');
    const links = Array.from(html.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/g), ([, href, text]) => [href, text]);
    expect(links.filter(([href]) => href.endsWith('/shared'))).toEqual([
      ['/western/shared', expect.stringMatching(/블롯 기록.*Western blot.*2026-10-02.*진행 중/s)],
      ['/bradford/shared', expect.stringMatching(/정량 기록.*Bradford.*2026-10-01/s)],
    ]);
  });

  it('비어 있을 때만 공통 안내를 한 번 표시한다', () => {
    expect(renderDashboard([]).split(emptyMessage)).toHaveLength(2);
    for (const record of [bradford, western]) {
      const html = renderDashboard([record]);
      expect(html).toContain(record.title);
      expect(html).not.toContain(emptyMessage);
    }
  });
});

it('활성 배양이 없을 때 처음 등록할 사용자와 기존 기록을 읽을 사용자를 서로 다른 곳으로 안내한다', () => {
  const action = (registered: boolean) => parse(renderDashboard([], [], [], registered))
    .querySelector('[aria-labelledby="dashboard-active-cultures"] .space-y-1 a');
  expect(action(false)?.getAttribute('href')).toBe('/cells?action=register');
  expect(action(true)?.getAttribute('href')).toBe('/cells');
  expect(action(true)?.textContent).toBe('등록 세포주 보기');
});

it('활성 배양의 실제 0%와 관찰 날짜·두 알림을 보존하고 미기록과 구분한다', () => {
  const page = parse(renderDashboard([], [
    { id: 'C', observation: null, alerts: false },
    { id: 'A&B', observation: { pct: 0, at: '2026-10-03T12:00:00Z' }, alerts: true },
  ]));
  const rows = page.querySelectorAll('[data-dashboard-culture]');
  const first = rows.find(row => row.textContent.includes('보관 기록 A&B'))!;
  expect(first.querySelector('a')?.getAttribute('href')).toBe('/cells/line%20A?tab=lineage&node=A%26B');
  expect(first.textContent).toContain('0%');
  expect(first.querySelector('time')?.getAttribute('datetime')).toContain('2026-10-03');
  expect(first.textContent).toContain('배지 교체 지연');
  expect(first.textContent).toContain('최대 passage 초과');
  const second = rows.find(row => row.textContent.includes('보관 기록 C'))!;
  expect(second.textContent).toContain('관찰 기록 없음');
  expect(second.textContent).not.toContain('0%');
  expect(second.querySelector('time')).toBeNull();
  expect(rows[0]).toBe(first);
  expect(first.closest('section')?.getAttribute('aria-label')).toBe('확인할 배양');
  expect(second.textContent).not.toContain('알림 없음');
});

it('모두 일반이면 구분 제목을 생략하고 모두 확인 대상이면 확인 제목을 유지한다', () => {
  for (const alerts of [false, true]) {
    const page = parse(renderDashboard([], [{ id: 'A', observation: null, alerts }]));
    const panel = page.querySelector('[aria-labelledby="dashboard-active-cultures"]')!;
    expect(panel.querySelector('h3')?.textContent).toBe(alerts ? '확인할 배양' : undefined);
    expect(panel.querySelector('a[href*="node=A"]')?.textContent).toBe('보관 기록 A');
  }
});

it('1–2개 남은 재고와 소진 이력의 링크를 겹치지 않게 구분한다', () => {
  const section = parse(renderDashboard([], [], [0, 1, 2])).querySelector('[aria-labelledby=\"dashboard-stock\"]')!;
  const history = section.querySelector('details')!;
  expect(history.hasAttribute('open')).toBe(false);
  expect(history.querySelector('a')?.getAttribute('href')).toContain('node=lot-0');
  expect(section.querySelectorAll('a').filter(a => !a.closest('details')).map(a => a.textContent)).toEqual([
    expect.stringContaining('남은 1 바이알'), expect.stringContaining('남은 2 바이알'),
  ]);
});
