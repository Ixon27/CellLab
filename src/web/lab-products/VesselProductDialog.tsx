import { useRef, useState } from 'react';
import { VESSEL_AREA_CM2 } from '../../shared/catalog';
import { validateVesselProductInput, SPEC_STATUS_LABELS, SURFACE_LABELS, type SurfaceTreatment, type VesselProduct, type VesselProductInput, type VesselSpecStatus } from '../../shared/lab-products';
import { api } from '../api';
import { Dialog, Field, inputCls, primaryBtnCls, btnCls } from '../components/Dialog';
import { usePendingEdit } from '../state/edit-transition';
import { invalidateLabProducts } from '../state/lab-products';
import { useProductValidation } from './useProductValidation';

const numText = (n: number | null) => (n === null ? '' : String(n));
const parseOpt = (text: string): number | null => (text.trim() === '' ? null : Number(text));

/** Create or edit a user vessel product. `initial` without an id (e.g. cloned from a reference) creates a new one. */
export function VesselProductDialog({
  initial,
  onClose,
  onSaved,
}: {
  initial: Partial<VesselProduct> | null;
  onClose(): void;
  onSaved(product: VesselProduct): void;
}) {
  const [label, setLabel] = useState(initial?.label ?? '');
  const [format, setFormat] = useState(initial?.format ?? '');
  const [manufacturer, setManufacturer] = useState(initial?.manufacturer ?? '');
  const [catalogNo, setCatalogNo] = useState(initial?.catalogNo ?? '');
  const [surface, setSurface] = useState<SurfaceTreatment>(initial?.surfaceTreatment ?? 'unknown');
  const [wells, setWells] = useState(String(initial?.wellsPerUnit ?? 1));
  const [area, setArea] = useState(numText(initial?.areaCm2PerWell ?? null));
  const [mediumMin, setMediumMin] = useState(numText(initial?.mediumMinMlPerWell ?? null));
  const [mediumMax, setMediumMax] = useState(numText(initial?.mediumMaxMlPerWell ?? null));
  const [specStatus, setSpecStatus] = useState<VesselSpecStatus>(initial?.specStatus ?? 'reference');
  const [sourceLabel, setSourceLabel] = useState(initial?.sourceLabel ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pending = useRef<Promise<boolean> | null>(null);
  const validation = useProductValidation();
  const editing = Boolean(initial?.id);

  const save = () => {
    if (pending.current) return pending.current;
    const body: VesselProductInput = {
      label,
      format,
      manufacturer,
      catalogNo,
      surfaceTreatment: surface,
      wellsPerUnit: Number(wells),
      areaCm2PerWell: parseOpt(area),
      mediumMinMlPerWell: parseOpt(mediumMin),
      mediumMaxMlPerWell: parseOpt(mediumMax),
      specStatus,
      sourceLabel,
      url: url.trim() || null,
    };
    const valid = validation.read(validateVesselProductInput, body);
    if (!valid) return Promise.resolve(false);
    setBusy(true);
    setError(null);
    const request = api<VesselProduct>(editing ? `/api/lab-products/vessels/${initial!.id}` : '/api/lab-products/vessels', {
      method: editing ? 'PUT' : 'POST',
      json: valid,
    }).then((saved) => {
      invalidateLabProducts();
      onSaved(saved);
      return true;
    }, (e: Error) => {
      setError(e.message);
      return false;
    }).finally(() => {
      pending.current = null;
      setBusy(false);
    });
    pending.current = request;
    return request;
  };

  const dirty =
    label !== (initial?.label ?? '') || format !== (initial?.format ?? '') ||
    manufacturer !== (initial?.manufacturer ?? '') || catalogNo !== (initial?.catalogNo ?? '') ||
    surface !== (initial?.surfaceTreatment ?? 'unknown') || wells !== String(initial?.wellsPerUnit ?? 1) ||
    area !== numText(initial?.areaCm2PerWell ?? null) || mediumMin !== numText(initial?.mediumMinMlPerWell ?? null) ||
    mediumMax !== numText(initial?.mediumMaxMlPerWell ?? null) || specStatus !== (initial?.specStatus ?? 'reference') ||
    sourceLabel !== (initial?.sourceLabel ?? '') || url !== (initial?.url ?? '');
  const guard = usePendingEdit({ dirty, save, discard: onClose, label: '용기 제품' });

  return (
    <Dialog
      title={editing ? '용기 제품 수정' : '용기 제품 등록'}
      width={640}
      onClose={onClose}
      onRequestClose={guard}
      dismissible={!busy}
      footer={(close) => (
        <>
          {error && <p role="alert" className="min-w-0 flex-1 self-center break-words text-[12.5px] text-danger">{error}</p>}
          <button className={btnCls} onClick={close}>
            취소
          </button>
          <button className={primaryBtnCls} disabled={busy} onClick={() => void save()}>
            저장
          </button>
        </>
      )}
    >
      <fieldset onChangeCapture={() => { validation.clear(); setError(null); }} disabled={busy} className="grid min-w-0 gap-x-4 sm:grid-cols-2">
        <Field label="이름">
          <input {...validation.field('label')} className={inputCls} aria-label="이름" maxLength={120} value={label} onChange={(e) => setLabel(e.target.value)} />
          {validation.message('label')}
        </Field>
        <Field label="형식" hint="예: 12-well, 6-well, 60 mm dish, 100 mm dish 또는 직접 입력">
          <input {...validation.field('format')} className={inputCls} aria-label="형식" list="vessel-format-options" maxLength={80} value={format} onChange={(e) => setFormat(e.target.value)} />
          <datalist id="vessel-format-options">
            {Object.keys(VESSEL_AREA_CM2).map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
          {validation.message('format')}
        </Field>
        <Field label="제조사">
          <input {...validation.field('manufacturer')} className={inputCls} aria-label="제조사" maxLength={120} value={manufacturer} onChange={(e) => setManufacturer(e.target.value)} />
          {validation.message('manufacturer')}
        </Field>
        <Field label="카탈로그 번호">
          <input {...validation.field('catalogNo')} className={inputCls} aria-label="카탈로그 번호" maxLength={120} value={catalogNo} onChange={(e) => setCatalogNo(e.target.value)} />
          {validation.message('catalogNo')}
        </Field>
        <Field label="표면 처리" hint="제품 사양에서 확인한 값만 선택하세요. 모르면 미확인으로 두세요.">
          <select {...validation.field('surfaceTreatment')} className={inputCls} aria-label="표면 처리" value={surface} onChange={(e) => setSurface(e.target.value as SurfaceTreatment)}>
            {(Object.keys(SURFACE_LABELS) as SurfaceTreatment[]).map((s) => (
              <option key={s} value={s}>
                {SURFACE_LABELS[s]}
              </option>
            ))}
          </select>
          {validation.message('surfaceTreatment')}
        </Field>
        <Field label="용기당 well 수" hint="플라스크·dish는 1">
          <input {...validation.field('wellsPerUnit')} className={inputCls} aria-label="용기당 well 수" type="number" min={1} step={1} value={wells} onChange={(e) => setWells(e.target.value)} />
          {validation.message('wellsPerUnit')}
        </Field>
        <Field label="well당 배양 면적 (cm²)">
          <input {...validation.field('areaCm2PerWell')} className={inputCls} aria-label="well당 면적" type="number" min={0} step="any" value={area} onChange={(e) => setArea(e.target.value)} />
          {validation.message('areaCm2PerWell')}
        </Field>
        <Field label="사양 상태" hint="제품 사양 확인은 면적과 출처가 있어야 저장됩니다.">
          <select {...validation.field('specStatus')} className={inputCls} aria-label="사양 상태" value={specStatus} onChange={(e) => setSpecStatus(e.target.value as VesselSpecStatus)}>
            {(Object.keys(SPEC_STATUS_LABELS) as VesselSpecStatus[]).map((s) => (
              <option key={s} value={s}>
                {SPEC_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
          {validation.message('specStatus')}
        </Field>
        <Field label="권장 배지 최소 (mL/well)" hint="제품 사양에 있을 때만 입력. 비워 두면 미등록입니다.">
          <input {...validation.field('mediumMinMlPerWell')} className={inputCls} aria-label="권장 배지 최소" type="number" min={0} step="any" value={mediumMin} onChange={(e) => setMediumMin(e.target.value)} />
          {validation.message('mediumMinMlPerWell')}
        </Field>
        <Field label="권장 배지 최대 (mL/well)">
          <input {...validation.field('mediumMaxMlPerWell')} className={inputCls} aria-label="권장 배지 최대" type="number" min={0} step="any" value={mediumMax} onChange={(e) => setMediumMax(e.target.value)} />
          {validation.message('mediumMaxMlPerWell')}
        </Field>
        <Field label="출처" hint="면적·권장 부피를 확인한 자료 (제품 페이지, 데이터시트 등)">
          <input {...validation.field('sourceLabel')} className={inputCls} aria-label="출처" maxLength={300} value={sourceLabel} onChange={(e) => setSourceLabel(e.target.value)} />
          {validation.message('sourceLabel')}
        </Field>
        <Field label="출처 URL">
          <input {...validation.field('url')} className={inputCls} aria-label="출처 URL" maxLength={2000} placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} />
          {validation.message('url')}
        </Field>
      </fieldset>
    </Dialog>
  );
}
