import { useId, useLayoutEffect, useRef } from 'react';
import { BANK_TO_DATABASE } from '../../shared/catalog';
import { OptionCombobox } from '../components/OptionCombobox';
import { ScientificInput } from '../components/CellCounterFields';
import { inputCls } from '../components/Dialog';
import type { LineFormFields } from './cell-line-draft';

const textFields = [
  ['name', '이름'],
  ['cellosaurusAc', 'Cellosaurus 등록번호'],
  ['species', '종'],
  ['tissue', '조직'],
  ['disease', '질환'],
  ['category', '분류'],
  ['sex', '성별'],
  ['catalogNo', '카탈로그 번호'],
  ['providerUrl', '분양처 URL'],
  ['doublingTime', '배가 시간'],
  ['biosafety', '생물안전등급'],
] as const;
export function CellLineInfoForm({ value, onChange, nameError }: {
  value: LineFormFields;
  onChange(value: LineFormFields): void;
  nameError: boolean;
}) {
  const nameInput = useRef<HTMLInputElement>(null);
  const nameErrorId = useId();
  useLayoutEffect(() => {
    if (nameError && !nameInput.current?.closest('fieldset:disabled')) nameInput.current?.focus();
  }, [nameError]);
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {textFields.map(([key, label]) => (
        <label key={key} className="grid gap-1 text-sm">
          {label}
          <input
            ref={key === 'name' ? nameInput : undefined}
            name={key === 'name' ? 'cell-line-name' : undefined}
            required={key === 'name'}
            aria-invalid={key === 'name' && nameError ? true : undefined}
            aria-describedby={key === 'name' && nameError ? nameErrorId : undefined}
            className={inputCls}
            value={value[key] ?? ''}
            onChange={(e) => onChange({ ...value, [key]: e.target.value })}
          />
          {key === 'name' && nameError && <span id={nameErrorId} role="alert" className="text-danger">세포주 이름을 입력하세요.</span>}
        </label>
      ))}
      <label className="grid gap-1 text-sm">
        분양처
        <OptionCombobox
          category="bank"
          value={value.sourceBank ?? ''}
          onChange={(sourceBank) => {
            const provider = value.providers.find((p) => p.database === BANK_TO_DATABASE[sourceBank]);
            onChange({ ...value, sourceBank, ...(provider ? { catalogNo: provider.accession, providerUrl: provider.url } : {}) });
          }}
        />
      </label>
      <fieldset>
        <legend className="text-sm">배양 방식</legend>
        {(
          [
            ['adherent', '부착'],
            ['suspension', '부유'],
            ['mixed', '혼합'],
          ] as const
        ).map(([mode, label]) => (
          <label className="mr-3 text-sm" key={mode}>
            <input type="radio" checked={value.growthMode === mode} onChange={() => onChange({ ...value, growthMode: mode })} />
            {label}
          </label>
        ))}
      </fieldset>
      <label className="grid gap-1 text-sm">
        최대 passage
        <input
          type="number"
          min="0"
          className={inputCls}
          value={value.maxPassage ?? ''}
          onChange={(e) => onChange({ ...value, maxPassage: e.target.value === '' ? null : Number(e.target.value) })}
        />
      </label>
      <div className="grid gap-1 text-sm">
        세포 stock 농도 (cells/mL)
        <ScientificInput
          label="세포 stock 농도"
          value={value.stockCellsPerMl === null ? '' : String(value.stockCellsPerMl)}
          onChange={(text) => onChange({ ...value, stockCellsPerMl: text.trim() ? Number(text) : null })}
        />
        <span className="text-xs text-fg-muted">동결할 때 바이알당 세포 수(농도 × 바이알 부피, 기본 1 mL)로 자동 입력됩니다.</span>
      </div>
      <div className="grid gap-1 text-sm">
        계대 파종 밀도 (cells/cm²)
        <ScientificInput
          label="계대 파종 밀도"
          value={value.passageCellsPerCm2 === null ? '' : String(value.passageCellsPerCm2)}
          onChange={(text) => onChange({ ...value, passageCellsPerCm2: text.trim() ? Number(text) : null })}
        />
        <span className="text-xs text-fg-muted">계대할 때 새 용기 면적과 곱해 목표 생세포 수를 계산합니다.</span>
      </div>
      <label className="grid gap-1 text-sm">
        태그 (쉼표로 구분)
        <input
          className={inputCls}
          name="cell-line-tags"
          value={value.tags}
          onChange={(e) => onChange({ ...value, tags: e.target.value })}
        />
      </label>
      <label className="grid gap-1 text-sm">
        별칭 (쉼표로 구분)
        <input
          className={inputCls}
          name="cell-line-synonyms"
          value={value.synonyms}
          onChange={(e) => onChange({ ...value, synonyms: e.target.value })}
        />
      </label>
      <label className="grid gap-1 text-sm sm:col-span-2">
        주의 사항
        <textarea className={inputCls} value={value.caution ?? ''} onChange={(e) => onChange({ ...value, caution: e.target.value })} />
      </label>
      {value.caution && (
        <div role="alert" className="rounded-lg bg-danger-soft p-3 text-danger sm:col-span-2">
          {value.caution}
        </div>
      )}
      <label className="grid gap-1 text-sm sm:col-span-2">
        메모
        <textarea className={inputCls} value={value.notes} onChange={(e) => onChange({ ...value, notes: e.target.value })} />
      </label>
    </div>
  );
}
