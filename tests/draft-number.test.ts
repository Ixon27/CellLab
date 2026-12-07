import { describe, expect, it } from 'vitest';
import { readDraftNumber } from '../src/web/components/DraftNumber';
import { concentrationText } from '../src/web/components/concentration-text';

describe('기록용 숫자 입력', () => {
  it('필수 입력을 지워도 실제 0이 되지 않고, 선택 입력은 미기록으로 저장한다', () => {
    expect(readDraftNumber('', {}).error).toBeTruthy();
    expect(readDraftNumber(' ', { nullable: true })).toEqual({ value: null, error: undefined });
    expect(readDraftNumber('0', { min: 0 })).toEqual({ value: 0, error: undefined });
  });
  it('소수·지수 입력을 끝까지 보존하고, 완성하지 않은 숫자는 저장하지 않는다', () => {
    for (const v of ['-', '.', '1e', '1e-', 'Infinity', '0x10']) expect(readDraftNumber(v, {}).error).toBeTruthy();
    expect(readDraftNumber('.05', {}).value).toBe(0.05);
    expect(readDraftNumber('1.2e3', {}).value).toBe(1200);
  });
  it('범위·정수와 입력 대상의 고유 조건을 함께 적용한다', () => {
    expect(readDraftNumber('-1', { min: 0 }).error).toBeTruthy();
    expect(readDraftNumber('11', { max: 10 }).error).toBeTruthy();
    expect(readDraftNumber('1.5', { integer: true }).error).toBeTruthy();
    expect(readDraftNumber('4', { validate: v => v === 4 ? '이미 사용한 값' : undefined }).error).toBe('이미 사용한 값');
  });
  it('농도 표시는 계산 오차 자릿수를 숨기지만 원래 편집값은 그대로 읽는다', () => {
    const raw = 1.2999999999999998;
    expect(concentrationText(raw)).toBe('1.3');
    expect(readDraftNumber(String(raw), { min: 0 }).value).toBe(raw);
    expect(concentrationText(0)).toBe('0');
    expect(Number(concentrationText(1.23e-16))).toBe(1.23e-16);
  });
});
