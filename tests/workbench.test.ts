import { parse } from 'node-html-parser';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { StepRail } from '../src/web/components/Workbench';

it.each([false, true])('완료 정보가 보는 위치를 대신하지 않는다 (모두 완료: %s)', allDone => {
  const page = parse(renderToStaticMarkup(createElement(StepRail, {
    label: '기록 단계',
    steps: [
      { id: 'draft', title: '초안', done: true, summary: '작성함' },
      { id: 'review', title: '검토', done: allDone, summary: '기록 1개' },
      { id: 'archive', title: '보관', done: allDone, summary: '보관함' },
    ],
  })));
  expect(page.querySelector('[aria-current]')).toBeNull();
  const next = page.querySelectorAll('button').filter(button => button.textContent.includes('다음 할 일'));
  if (allDone) expect(next).toEqual([]);
  else expect(next.map(button => button.querySelector('b')?.textContent)).toEqual(['검토']);
});

it.each([false, true])('단계 탐색에서 저장 실패 원인을 확인할 수 있다 (재시도 중: %s)', busy => {
  const page = parse(renderToStaticMarkup(createElement(StepRail, {
    label: 'Western 단계',
    steps: [{ id: 'wr-loading', title: '시료 로딩', summary: '시료 1개', done: false }],
    notice: {
      message: '저장 실패 · 디스크 공간이 부족합니다.',
      actionLabel: '저장 다시 시도',
      onAction() {},
      busy,
    },
  })));
  const nav = page.querySelector('nav[aria-label="Western 단계"]');
  expect(nav?.querySelector('[role="alert"]')?.textContent).toContain('디스크 공간이 부족합니다.');
  const action = nav?.querySelectorAll('button').find(button => button.textContent === (busy ? '저장 중…' : '저장 다시 시도'));
  expect(action?.hasAttribute('disabled')).toBe(busy);
});
