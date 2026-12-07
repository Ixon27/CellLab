import { expect, it } from 'vitest';
import { experimentTitle } from '../src/web/components/ExperimentCreateDialog';

it.each(['정량', 'Western'])('%s: the automatic title follows the selected date until the title is edited', prefix => {
  const initial = experimentTitle(prefix, '2026-11-10', null);
  const laterDate = '2026-11-25';
  expect(initial).toBe(`${prefix} 2026-11-10`);
  expect(experimentTitle(prefix, laterDate, null)).toBe(`${prefix} ${laterDate}`);
  expect(experimentTitle(prefix, laterDate, '내 실험')).toBe('내 실험');
  expect(experimentTitle(prefix, laterDate, initial)).toBe(initial);
  expect(experimentTitle(prefix, laterDate, '')).toBe('');
});
