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

function renderDashboard(recentExperiments: DashboardRecentExperiment[]) {
  vi.mocked(useApiResource).mockReturnValue({
    data: { activeCultures: [], lowStock: [], recentExperiments }, error: null, loading: false, reload: () => {},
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
