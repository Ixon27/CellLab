import { useState } from 'react';
import type { CultureDto } from '../../shared/cell-line';
import { api } from '../api';
import { Field, inputCls, primaryBtnCls } from '../components/Dialog';
import { EndCultureDialog, FreezeDialog, PassageDialog } from './dialogs/CultureDialogs';
import { ObservationForm } from './operations/ObservationForm';
import { FeedForm } from './operations/OperationForms';
import { composeOperationNote, isoFromInput, localInput, PlanRecordSection } from './operations/common';
import { executionProfile } from './culture-plan-state';
import { sourceCellsPerVial } from './lineage-source';
import type { LineageWorkspace } from './RecordActions';

const RECORD_TYPES = {
  observation: '관찰 · 형태·사진',
  medium_change: '배지 교체 · 추가',
  passage: '계대',
  freeze: '동결 · 스탁 배분',
  treatment: '처리',
  mycoplasma: '마이코플라스마',
  note: '메모',
  end: '배양 종료',
} as const;
const RECORD_OPTIONS = Object.entries(RECORD_TYPES);
type RecordType = keyof typeof RECORD_TYPES;
type DialogAction = 'passage' | 'freeze' | 'end';

export function QuickRecord({
  ws: { line, cultures, lots, profiles },
  culture,
  selectedPlate,
  onSaved,
}: {
  ws: LineageWorkspace;
  culture: CultureDto;
  selectedPlate?: number;
  onSaved(): void;
}) {
  const [type, setType] = useState<RecordType>('observation');
  const [at, setAt] = useState(localInput);
  const [note, setNote] = useState('');
  const [performer, setPerformer] = useState('');
  const [mycoplasma, setMycoplasma] = useState('pending');
  const [records, setRecords] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<DialogAction | null>(null);
  const isAction = type === 'passage' || type === 'freeze' || type === 'end';
  const ActionDialog = action === 'passage' ? PassageDialog : action === 'freeze' ? FreezeDialog : action === 'end' ? EndCultureDialog : null;
  async function save() {
    if (busy) return;
    if (isAction) {
      setAction(type);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/api/cultures/${culture.id}/logs`, {
        method: 'POST',
        json: {
          type,
          at: isoFromInput(at),
          note: composeOperationNote(note, executionProfile(profiles, culture).profile, 'feed', records),
          extra: performer.trim() ? { 수행자: performer.trim() } : {},
          mycoplasma: type === 'mycoplasma' ? mycoplasma : null,
        },
      });
      setNote('');
      setPerformer('');
      setRecords({});
      setAt(localInput());
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Field label="기록 / 작업">
        <select
          className={inputCls}
          value={type}
          onChange={(e) => {
            setType(e.target.value as RecordType);
            setError(null);
            setRecords({});
          }}
        >
          {RECORD_OPTIONS.map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </Field>
      {type === 'observation' && (
        <ObservationForm line={line} culture={culture} profiles={profiles} onSaved={onSaved} />
      )}
      {type === 'medium_change' && (
        <FeedForm
          line={line}
          culture={culture}
          profiles={profiles}
          onSaved={() => {
            onSaved();
            setType('observation');
          }}
        />
      )}
      {type !== 'observation' && type !== 'medium_change' && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field label="수행 일시">
            <input required type="datetime-local" className={inputCls} value={at} onChange={(e) => setAt(e.target.value)} />
          </Field>
          {!isAction && (
            <>
              <PlanRecordSection
                profiles={profiles}
                culture={culture}
                stage="feed"
                lineId={line.id}
                records={records}
                onRecords={setRecords}
              />
              <Field label="수행자 (선택)">
                <input className={inputCls} value={performer} onChange={(e) => setPerformer(e.target.value)} />
              </Field>
              {type === 'mycoplasma' && (
                <Field label="검사 결과">
                  <select className={inputCls} value={mycoplasma} onChange={(e) => setMycoplasma(e.target.value)}>
                    <option value="pending">검사 중</option>
                    <option value="negative">음성</option>
                    <option value="positive">양성</option>
                  </select>
                </Field>
              )}
              <Field label="메모">
                <textarea className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            </>
          )}
          {isAction && (
            <p className="cell-help">
              {selectedPlate !== undefined && (type === 'end'
                ? 'plate 선택과 관계없이 배양 전체에 적용됩니다. '
                : `plate ${selectedPlate} 선택 · `)}
              작업 창에서 세부 정보를 확인합니다.
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs text-danger">
              {error}
            </p>
          )}
          <button className={`${primaryBtnCls} cell-save`} disabled={busy}>
            {busy ? '저장 중…' : isAction ? '작업 창 열기' : '기록 저장'}
          </button>
        </form>
      )}
      {ActionDialog && (
        <ActionDialog
          line={line}
          culture={culture}
          profiles={profiles}
          initialAt={at}
          initialPlate={selectedPlate}
          defaultCellsPerVial={action === 'freeze' ? sourceCellsPerVial(culture.id, cultures, lots) : null}
          onSaved={onSaved}
          onClose={() => setAction(null)}
        />
      )}
    </>
  );
}
