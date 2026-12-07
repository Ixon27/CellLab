import { useState } from 'react';
import type { CultureDto } from '../../shared/cell-line';
import { api } from '../api';
import { Field, inputCls, primaryBtnCls } from '../components/Dialog';
import { EndCultureDialog, FreezeDialog, PassageDialog } from './dialogs/CultureDialogs';
import { ObservationForm } from './operations/ObservationForm';
import { FeedForm } from './operations/OperationForms';
import { composeOperationNote, FormError, isoFromInput, localInput, PlanRecordSection, RecordFooter, RecordTarget, useRecordDraft, useRecordError } from './operations/common';
import { requestEditTransition } from '../state/edit-transition';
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
  const { root, error, clearError, showError, validate } = useRecordError();
  const [draftKey, resetDraft] = useState(0);
  const [action, setAction] = useState<DialogAction | null>(null);
  const isAction = type === 'passage' || type === 'freeze' || type === 'end';
  const ActionDialog = action === 'passage' ? PassageDialog : action === 'freeze' ? FreezeDialog : action === 'end' ? EndCultureDialog : null;
  const draft = useRecordDraft({ at, note, performer, mycoplasma, records }, save, `${culture.label} · ${RECORD_TYPES[type]}`, () => reset(type));
  function reset(next: RecordType) {
    const fields = { at: localInput(), note: '', performer: '', mycoplasma: 'pending', records: {} };
    setAt(fields.at);
    setNote(fields.note);
    setPerformer(fields.performer);
    setMycoplasma(fields.mycoplasma);
    setRecords(fields.records);
    draft.markSaved(fields);
    clearError();
    setType(next);
    resetDraft((key) => key + 1);
  }
  async function save() {
    if (busy || isAction) return false;
    clearError();
    try {
      validate();
      setBusy(true);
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
      reset(type);
      onSaved();
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Field label="기록 / 작업">
        <select
          aria-label="기록 / 작업"
          className={inputCls}
          disabled={busy}
          value={type}
          onChange={(e) => {
            const next = e.target.value as RecordType;
            requestEditTransition(() => reset(next));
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
        <ObservationForm key={draftKey} line={line} culture={culture} profiles={profiles} onSaved={onSaved} onCancel={() => reset('observation')} onDiscard={() => reset('observation')} />
      )}
      {type === 'medium_change' && (
        <FeedForm
          key={draftKey}
          line={line}
          culture={culture}
          profiles={profiles}
          onSaved={() => { onSaved(); reset('medium_change'); }}
          onComplete={() => reset('observation')}
          onCancel={() => reset('observation')}
          onDiscard={() => reset('medium_change')}
        />
      )}
      {isAction && (
        <>
          <RecordTarget name={`${culture.label}${selectedPlate !== undefined && type !== 'end' ? ` · plate ${selectedPlate}` : ''}`} />
          <p className="cell-help">
            {selectedPlate !== undefined && type === 'end' && 'plate 선택과 관계없이 배양 전체에 적용됩니다. '}
            작업 창에서 세부 정보를 확인합니다.
          </p>
          <div className="record-form-actions">
            <RecordFooter busy={false} onCancel={() => reset('observation')}>
              <button type="button" className={primaryBtnCls} onClick={() => setAction(type)}>작업 창 열기</button>
            </RecordFooter>
          </div>
        </>
      )}
      {!isAction && type !== 'observation' && type !== 'medium_change' && (
        <form
          ref={root}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <RecordTarget name={culture.label} />
          <fieldset disabled={busy} className="contents">
          <Field label="수행 일시">
            <input required type="datetime-local" className={inputCls} value={at} onChange={(e) => setAt(e.target.value)} />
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
              <Field label="수행자 (선택)">
                <input className={inputCls} value={performer} onChange={(e) => setPerformer(e.target.value)} />
              </Field>
              <Field label="메모">
                <textarea className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
              </Field>
            <PlanRecordSection profiles={profiles} culture={culture} stage="feed" lineId={line.id} records={records} onRecords={setRecords} />
          </fieldset>
          <FormError>{error}</FormError>
          <div className="record-form-actions">
            <RecordFooter busy={busy} onCancel={() => reset('observation')}>
              <button className={primaryBtnCls} disabled={busy}>{busy ? '저장 중…' : '기록 저장'}</button>
            </RecordFooter>
          </div>
        </form>
      )}
      {ActionDialog && (
        <ActionDialog
          line={line}
          culture={culture}
          profiles={profiles}
          initialPlate={selectedPlate}
          defaultCellsPerVial={action === 'freeze' ? sourceCellsPerVial(culture.id, cultures, lots) : null}
          onSaved={onSaved}
          onClose={() => setAction(null)}
        />
      )}
    </>
  );
}
