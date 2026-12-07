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
