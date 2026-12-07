import { useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, TriangleAlert } from 'lucide-react';
import type { BradfordData } from '../../shared/bradford';
import { WESTERN_DEFAULT_WELLS, WESTERN_MAX_SAMPLES, westernDefaultLaneCapacity } from '../../shared/western';
import type { WesternData } from '../../shared/western';
import { DEFAULT_LOADING } from '../../shared/western-defaults';
import { btnCls, inputCls, primaryBtnCls } from './Dialog';
import { DraftNumber } from './DraftNumber';
import type { BradfordHandoff } from './bradford-workspace';
import { concentrationText } from './concentration-text';

interface Props {
  data: BradfordData;
  handoff: BradfordHandoff;
  onChange(data: BradfordData): void;
  onCreateWestern(loading: WesternData['loading'], indexes: number[]): Promise<void>;
  onSelectedChange(indexes: number[]): void;
}

/** Choose which calculated rows to carry over, without hiding their quality flags. */
export function BradfordLoading({ data, handoff, onChange, onCreateWestern, onSelectedChange }: Props) {
  const loading = data.loading ?? DEFAULT_LOADING;
  const [pending, setPending] = useState(false);
  const [review, setReview] = useState(false);
  const [error, setError] = useState('');
  const { rows, usable, chosen, warned, curveWarnings } = handoff;
  const all = usable.length > 0 && chosen.length === usable.length;
  const overLimit = chosen.length > WESTERN_MAX_SAMPLES;
  const unassigned = Math.max(0, chosen.length - westernDefaultLaneCapacity(WESTERN_DEFAULT_WELLS));
  const needsReview = warned.length > 0 || curveWarnings.length > 0 || unassigned > 0;
  const excluded = rows.length - usable.length;
  const reviewOpen = review && needsReview && chosen.length > 0 && !overLimit;
  const reviewPanel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (reviewOpen) reviewPanel.current?.focus();
  }, [reviewOpen]);

  async function send() {
    if (!chosen.length || overLimit) return;
    setPending(true);
    setError('');
    try {
      await onCreateWestern(loading, chosen);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Western 실험을 만들지 못했습니다');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        {(
          [
            ['proteinUg', '목표 단백질량', 'µg'],
            ['finalUl', '최종 부피', 'µL'],
            ['sampleBufferX', 'Sample buffer', 'X'],
          ] as const
        ).map(([key, label, unit]) => {
          const minimum = key === 'sampleBufferX' ? 1 : 0;
          return (
            <label key={key} className="block">
              <span className="mb-1 block text-[12px] font-medium text-fg-muted">{label}</span>
              <span className="flex items-center gap-1.5 text-[12.5px] text-fg-muted">
                <DraftNumber
                  aria-label={label}
                  step="any"
                  className={`${inputCls} w-24`}
                  value={loading[key]}
                  validate={(value) => value !== null && value > minimum ? undefined : `${minimum}보다 큰 값을 입력하세요`}
                  onCommit={(value) => {
                    if (value !== null) updateLoading(key, value);
                  }}
                />
                {unit}
              </span>
            </label>
          );
        })}
        <p className="min-w-0 flex-1 basis-64 text-[12px] leading-relaxed text-fg-muted">
          희석배수가 이미 반영된 원액 농도로 계산합니다. 희석액은 연결할 프로토콜에 맞게 고르세요.
        </p>
      </div>
      {rows.length > 0 ? (
        <>
          <div className="overflow-x-auto">
            <table className="pr-table bf-identity-table" aria-label="Western 전달 시료">
              <thead>
                <tr>
                  <th scope="col">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        aria-label="전달 가능한 시료 모두 선택"
                        checked={all}
                        ref={(input) => { if (input) input.indeterminate = chosen.length > 0 && !all; }}
                        disabled={!usable.length || pending}
                        onChange={(e) => select(e.target.checked ? usable : [])}
                      />
                      시료
                    </label>
                  </th>
                  <th className="num">원액 µg/µL</th>
                  <th className="num">단백질 원액 µL</th>
                  <th className="num">희석액 µL</th>
                  <th className="num">Buffer µL</th>
                  <th>전달 상태</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ name, concentration, plan, warnings, excluded }, index) => (
                  <tr key={index}>
                    <th scope="row">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          aria-label={`${name} 전달 선택`}
                          aria-describedby={`bf-transfer-status-${index}`}
                          checked={chosen.includes(index)}
                          disabled={!!excluded || pending}
                          onChange={(e) => select(e.target.checked ? [...chosen, index] : chosen.filter((i) => i !== index))}
                        />
                        <span className="min-w-0 break-words">{name}</span>
                      </label>
                    </th>
                    <td className="num">{concentration === null ? '—' : concentrationText(concentration)}</td>
                    <td className="num font-semibold">{plan?.ok ? plan.sampleUl.toFixed(1) : '—'}</td>
                    <td className="num">{plan?.ok ? plan.diluentUl.toFixed(1) : '—'}</td>
                    <td className="num">{plan?.ok ? plan.bufferUl.toFixed(1) : '—'}</td>
                    <td id={`bf-transfer-status-${index}`} className="bf-transfer-status">
                      {excluded
                        ? <p className="font-medium text-danger">전달 제외 · {excluded}</p>
                        : <p className={warnings.length ? 'font-medium text-warning' : 'text-fg-muted'}>{warnings.length ? '경고 확인 후 전달 가능' : '전달 가능'}</p>}
                      {warnings.length > 0 && <p className="text-warning">{warnings.join(' · ')}</p>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p role="status" className="text-[12.5px] text-fg-muted">
            {usable.length ? `전달 가능 ${usable.length}개 · 선택 ${chosen.length}개` : '현재 전달 가능한 시료가 없습니다'}
            {excluded > 0 && ` · 전달 제외 ${excluded}개`}
          </p>
          {curveWarnings.length > 0 && (
            <div className="flex items-start gap-2 text-[12.5px] text-warning">
              <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
              <div>
                <p className="font-medium">표준곡선 · 플레이트 경고</p>
                <ul>{curveWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
              </div>
            </div>
          )}
        </>
      ) : (
        <p className="workbench-empty">시료 농도가 계산되면 여기서 보낼 시료를 고릅니다.</p>
      )}
      {overLimit ? (
        <p role="alert" className="text-[12.5px] text-danger">한 Western 실험에는 시료를 최대 {WESTERN_MAX_SAMPLES}개까지 보낼 수 있습니다. 보낼 시료를 다시 고르세요.</p>
      ) : unassigned > 0 && (
        <p role="status" className="flex items-start gap-2 text-[12.5px] text-warning">
          <TriangleAlert size={14} className="mt-0.5 shrink-0" aria-hidden />
          기본 {WESTERN_DEFAULT_WELLS}웰 배치에서 {unassigned}개 시료는 미배치 상태로 남습니다. 선택한 시료는 모두 전달됩니다.
        </p>
      )}
      {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
      {reviewOpen ? (
        <section ref={reviewPanel} tabIndex={-1} aria-label="Western 전달 경고 확인" className="rounded-lg border border-warning/30 bg-warning-soft p-3">
          <h3 className="flex items-center gap-2 text-[13px] font-semibold text-warning">
            <TriangleAlert size={15} aria-hidden /> 경고를 확인한 뒤 전달하세요
          </h3>
          {unassigned > 0 && <p className="mt-1 text-[12.5px]">남는 시료 {unassigned}개는 삭제되지 않습니다. Western에서 웰 수를 바꾸거나 직접 레인에 연결할 수 있습니다.</p>}
          <ul className="mt-1 space-y-0.5 text-[12.5px]">
            {curveWarnings.map((warning) => <li key={warning}>{warning}</li>)}
            {warned.map(({ name, warnings }, i) => <li key={i}>{name}: {warnings.join(' · ')}</li>)}
          </ul>
          <p className="mt-2 text-[12.5px] text-fg-muted">선택한 시료 {chosen.length}개만 전달합니다.{excluded > 0 && ` 전달 제외 ${excluded}개는 보내지 않습니다.`}</p>
          <div className="mt-2 flex justify-end gap-2">
            <button className={btnCls} disabled={pending} onClick={() => setReview(false)}>취소</button>
            <button className={primaryBtnCls} disabled={pending} onClick={() => void send()}>
              {pending ? 'Western 실험 만드는 중…' : '경고 확인 후 Western 전달'}
            </button>
          </div>
        </section>
      ) : (
        <div className="flex justify-end">
          <button
            className={primaryBtnCls}
            disabled={!chosen.length || overLimit || pending}
            onClick={() => {
              setError('');
              if (needsReview) setReview(true);
              else void send();
            }}
          >
            {pending ? 'Western 실험 만드는 중…' : chosen.length ? `시료 ${chosen.length}개로 Western 실험 만들기` : '보낼 시료를 선택하세요'}
            {!pending && chosen.length > 0 && <ArrowRight size={14} aria-hidden />}
          </button>
        </div>
      )}
    </div>
  );

  function select(indexes: number[]) {
    setReview(false);
    setError('');
    onSelectedChange(indexes);
  }

  function updateLoading(key: keyof WesternData['loading'], value: number) {
    setReview(false);
    setError('');
    onChange({ ...data, loading: { ...loading, [key]: value } });
  }
}
