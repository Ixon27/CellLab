import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/web/api';
import { invalidateLabProducts, loadMediumProducts } from '../src/web/state/lab-products';

vi.mock('../src/web/api', () => ({ api: vi.fn() }));

beforeEach(() => {
  vi.mocked(api).mockReset();
  invalidateLabProducts();
});

describe('product list retries', () => {
  it('can load registered products on retry after the first request fails', async () => {
    vi.mocked(api)
      .mockRejectedValueOnce(new Error('일시적으로 사용할 수 없습니다'))
      .mockResolvedValueOnce([{ id: 'registered', label: '등록한 제품' }]);

    await expect(loadMediumProducts()).rejects.toThrow('일시적으로 사용할 수 없습니다');
    await expect(loadMediumProducts()).resolves.toEqual([{ id: 'registered', label: '등록한 제품' }]);
  });

  it('keeps the post-delete list when a superseded read fails late', async () => {
    const oldRead = Promise.withResolvers<never>();
    vi.mocked(api)
      .mockImplementationOnce(() => oldRead.promise)
      .mockResolvedValueOnce([{ id: 'remaining', label: '남은 제품' }])
      .mockRejectedValueOnce(new Error('목록을 다시 불러올 수 없습니다'));

    const oldFailure = expect(loadMediumProducts()).rejects.toThrow('이전 요청 실패');
    invalidateLabProducts();
    await expect(loadMediumProducts()).resolves.toEqual([{ id: 'remaining', label: '남은 제품' }]);
    oldRead.reject(new Error('이전 요청 실패'));
    await oldFailure;
    await expect(loadMediumProducts()).resolves.toEqual([{ id: 'remaining', label: '남은 제품' }]);
  });
});
