import { describe, expect, it } from 'vitest';
import { computeBradford, type BradfordData } from '../src/shared/bradford';
import { bradfordHandoff, movePlateFocus } from '../src/web/components/bradford-workspace';
import { bradfordFieldErrors, bradfordSaveFields } from '../src/web/components/bradford-save';

const loading = { proteinUg: 1, finalUl: 20, sampleBufferX: 4 };
const data: BradfordData = {
  wavelengthNm: 595,
  fit: 'linear',
  subtractBlank: false,
  notes: '',
  standards: [0, 100, 200].map((conc) => ({ conc, reps: [{ abs: conc / 100, excluded: false }] })),
  samples: [
    { name: '정상', abs: 1.5, dilution: 1 },
    { name: '경고', abs: 0.3, dilution: 10 },
    { name: '누락', abs: null, dilution: 1 },
    { name: '영점', abs: 0, dilution: 1 },
    { name: '낮은 농도', abs: 0.1, dilution: 1 },
  ].map(({ name, abs, dilution }) => ({ name, dilution, cultureId: null, reps: [{ abs, excluded: false }] })),
};

describe('Bradford에서 Western 전달', () => {
  it('positive warned samples remain selectable while missing, true zero, and infeasible plans do not transfer', () => {
    const preview = bradfordHandoff(data.samples, computeBradford(data), loading, [4, 3, 2, 1, 0, 1, 97]);
    expect(preview.chosen).toEqual([1, 0]);
    expect(preview.usable).toEqual([0, 1]);
    expect(preview.warned).toEqual([{ name: '경고', warnings: ['표준 범위 미만'] }]);
    expect(preview.rows[2]).toMatchObject({ concentration: null, excluded: '농도 계산 불가', warnings: ['측정값 없음'] });
    expect(preview.rows[3]).toMatchObject({ concentration: 0, excluded: '양수 농도 필요' });
    expect(preview.rows[4].excluded).toMatch('조제 불가');
  });

  it('drops a stale selection when edited loading conditions make every plan infeasible', () => {
    const preview = bradfordHandoff(data.samples, computeBradford(data), { ...loading, proteinUg: 100 }, [0, 1]);
    expect(preview.usable).toEqual([]);
    expect(preview.chosen).toEqual([]);
    expect(preview.rows[1].warnings).toEqual(['표준 범위 미만']);
  });
});

describe('Bradford 자동 저장', () => {
  const saved = { assay: { title: '원본', performed_at: '2026-11-10', protocol_id: null }, data };

  it.each([' ', '가'.repeat(201)])('유효하지 않은 제목은 요청하지 않고 올바른 날짜와 데이터만 저장한다', (title) => {
    const invalid = { ...saved, assay: { ...saved.assay, title } };
    expect(bradfordFieldErrors(invalid.assay).title).toMatch(/실험 제목/);
    expect(bradfordSaveFields(invalid, saved)).toBeNull();

    const edited = { ...invalid, assay: { ...invalid.assay, performed_at: '2026-11-11' }, data: { ...data, notes: '저장할 메모' } };
    const partial = bradfordSaveFields(edited, saved);
    expect(partial).toEqual({ performedAt: '2026-11-11', data: edited.data });
    const acknowledged = { assay: { ...saved.assay, performed_at: '2026-11-11' }, data: edited.data };
    expect(bradfordSaveFields({ ...edited, assay: { ...edited.assay, title: '  수정한 제목  ' } }, acknowledged))
      .toEqual({ title: '수정한 제목' });
  });

  it('날짜를 비워도 수정한 제목을 저장하고, 실험일을 재입력하면 날짜만 저장한다', () => {
    const draft = { ...saved, assay: { ...saved.assay, title: '새 제목', performed_at: '' } };
    expect(bradfordFieldErrors(draft.assay).date).toBe('실험일을 선택하세요.');
    expect(bradfordSaveFields(draft, saved)).toEqual({ title: '새 제목' });
    const acknowledged = { ...saved, assay: { ...saved.assay, title: '새 제목' } };
    expect(bradfordSaveFields({ ...draft, assay: { ...draft.assay, performed_at: '2026-11-12' } }, acknowledged))
      .toEqual({ performedAt: '2026-11-12' });
  });
});

describe('플레이트 키보드 이동', () => {
  it('stays in bounds without wrapping across corners and row edges', () => {
    expect(movePlateFocus(0, 'ArrowUp')).toBe(0);
    expect(movePlateFocus(0, 'ArrowLeft')).toBe(0);
    expect(movePlateFocus(11, 'ArrowRight')).toBe(11);
    expect(movePlateFocus(12, 'ArrowLeft')).toBe(12);
    expect(movePlateFocus(95, 'ArrowDown')).toBe(95);
    expect(movePlateFocus(23, 'ArrowDown')).toBe(35);
    expect(movePlateFocus(35, 'ArrowUp')).toBe(23);
    expect(movePlateFocus(34, 'Home')).toBe(24);
    expect(movePlateFocus(34, 'End')).toBe(35);
    expect(movePlateFocus(34, 'Tab')).toBeUndefined();
  });
});
