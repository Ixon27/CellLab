import { describe, expect, it } from 'vitest';
import { cellLinePayload, createCellLineDraft, hasCellLineChanges } from '../src/web/cells/cell-line-draft';

describe('cell line drafts', () => {
  it('normalizes changed lists on commit without removing internal spaces or changing legacy unedited entries', () => {
    const draft = createCellLineDraft({ name: 'Archive', tags: ['legacy, single entry'] });
    const value = { ...draft.value, name: '  Archive edited  ', synonyms: ' first name,  , second  name, ' };

    expect(cellLinePayload({ ...draft, value })).toMatchObject({
      name: 'Archive edited',
      synonyms: ['first name', 'second  name'],
      tags: ['legacy, single entry'],
    });
  });

  it('does not accept a whitespace-only name and treats a reverted optional field as unchanged', () => {
    const draft = createCellLineDraft({ name: 'Archive', tissue: null });
    expect(cellLinePayload({ ...draft, value: { ...draft.value, name: '   ' } })).toBeNull();
    expect(hasCellLineChanges({ ...draft, value: { ...draft.value, tissue: 'sample' } })).toBe(true);
    expect(hasCellLineChanges({ ...draft, value: { ...draft.value, tissue: '' } })).toBe(false);
  });
});
