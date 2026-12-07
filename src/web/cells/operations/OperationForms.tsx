import { useState } from 'react';
import type { CellLineDto, CultureDto, LogDto, ProfileDto } from '../../../shared/cell-line';
import { FEED_MODES, FEED_MODE_LABELS, FEED_MODE_HELP, validateFeedInput } from '../../../shared/culture-operations';
import type { FeedMode } from '../../../shared/culture-operations';
import { api } from '../../api';
import { Field, inputCls, primaryBtnCls } from '../../components/Dialog';
import { MediumProductPicker } from '../../components/MediumProductPicker';
import { executionProfile } from '../culture-plan-state';
import { composeOperationNote, FieldRow, FormError, isoFromInput, localInput, PlanRecordSection, RecordFooter, RecordGuide, RecordIssue, RecordTarget, useRecordDraft, useRecordError } from './common';
import { ProtocolRunSection, useProtocolRunDraft } from '../ProtocolRun';

export interface OperationProps {
  line: CellLineDto;
  culture: CultureDto;
  profiles: ProfileDto[];
  initialAt?: string;
  initialLog?: LogDto;
  /** Cells per vial recorded on the stock this culture descends from; prefills freezing. */
  defaultCellsPerVial?: number | null;
  onSaved(): void;
  onComplete?(): void;
  onCancel?(): void;
  onDiscard?(): void;
}

export function FeedForm({ line, culture, profiles, initialAt, initialLog, onSaved, onComplete, onCancel, onDiscard }: OperationProps) {
  const old = initialLog?.feed;
  const [at, setAt] = useState(() => localInput(initialLog?.at ?? initialAt ?? Date.now()));
  const [mode, setMode] = useState<FeedMode | ''>(old && old.mode !== 'unspecified' ? old.mode : '');
  const [removed, setRemoved] = useState(String(old?.removedMl ?? ''));
  const [added, setAdded] = useState(String(old?.addedMl ?? ''));
  const [medium, setMedium] = useState(old?.mediumLabel ?? '');
  const [productId, setProductId] = useState<string | null>(old?.mediumProductId ?? null);
  const [productLabel, setProductLabel] = useState('');
  const [note, setNote] = useState(initialLog?.note ?? '');
  const [records, setRecords] = useState<Record<string, string>>({});
  const protocol = useProtocolRunDraft(initialLog?.protocolRun);
  const [busy, setBusy] = useState(false);
  const { root, error, clearError, showError, validate } = useRecordError();
  const draft = useRecordDraft({ at, mode, removed, added, medium, productId, note, records }, save, `${culture.label} · 배지 작업`, onDiscard, protocol.dirty);
  const profile = executionProfile(profiles, culture).profile;
  async function save() {
    if (busy) return false;
    clearError();
    try {
      validate();
      if (!medium.trim()) throw new RecordIssue('사용한 배지 이름을 입력하세요.', '[name="medium"]');
      setBusy(true);
      const feed = (() => {
        try {
          return validateFeedInput(
            { mode, removedMl: mode === 'addition' ? 0 : removed, addedMl: added, mediumLabel: medium, mediumProductId: productId },
            initialLog ? null : (culture.vesselUse?.mediumMl ?? null),
          );
        } catch (e) {
          throw new RecordIssue((e as Error).message, mode === 'addition' ? '[name="added"]' : '[name="removed"]');
        }
      })();
      await api(initialLog ? `/api/logs/${initialLog.id}` : `/api/cultures/${culture.id}/logs`, {
        method: initialLog ? 'PUT' : 'POST',
        json: {
          type: 'medium_change',
          at: isoFromInput(at),
          feed,
          note: initialLog ? note : composeOperationNote(note, profile, 'feed', records),
          protocolRun: protocol.value,
        },
      });
      draft.markSaved();
      protocol.markSaved();
      onSaved();
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const protocolSection = (
    <ProtocolRunSection
      line={line}
      profile={profile}
      folder="feed"
      value={protocol.value}
      onChange={protocol.onChange}
      onDefault={protocol.onDefault}
      saved={initialLog ? initialLog.protocolRun : undefined}
    />
  );
  return (
    <form
      ref={root}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save().then((saved) => { if (saved) onComplete?.(); });
      }}
    >
      <RecordTarget name={culture.label} />
      <fieldset disabled={busy} className="contents">
      {old?.mode === 'unspecified' && (
        <p className="mb-3 text-xs text-warning">이전 기록에는 교체 방식·부피가 없습니다. 실제 수행 내용을 아는 경우에만 보완하세요.</p>
      )}
      <Field label="배지 작업 일시">
        <input required type="datetime-local" className={inputCls} value={at} onChange={(e) => setAt(e.target.value)} />
      </Field>
      <Field label="배지 작업 방식">
        <select required className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as FeedMode)}>
          <option value="">선택하세요</option>
          {FEED_MODES.map((m) => (
            <option key={m} value={m}>
              {FEED_MODE_LABELS[m]}
            </option>
          ))}
        </select>
      </Field>
      {mode && <p className="mb-3 text-xs text-fg-muted">{FEED_MODE_HELP[mode]}</p>}
      <Field label="사용한 완전배지 이름·조성">
        <input name="medium" required className={inputCls} maxLength={200} value={medium} onChange={(e) => setMedium(e.target.value)} />
      </Field>
      <FieldRow>
        <Field label="제거한 배지 (mL)">
          <input
            name="removed"
            required
            type="number"
            step="any"
            min={mode === 'addition' ? 0 : 0.000001}
            disabled={mode === 'addition'}
            className={inputCls}
            value={mode === 'addition' ? '0' : removed}
            onChange={(e) => setRemoved(e.target.value)}
          />
        </Field>
        <Field label="추가한 새 배지 (mL)">
          <input
            name="added"
            required
            type="number"
            min="0.000001"
            step="any"
            className={inputCls}
            value={added}
            onChange={(e) => setAdded(e.target.value)}
          />
        </Field>
      </FieldRow>
      <Field label="기본 배지 제품 연결 (선택)">
        <MediumProductPicker
          label={productLabel}
          ariaLabel="배지 제품"
          value={productId}
          kind="base_medium"
          onChange={(v) => {
            setProductId(v.productId);
            setProductLabel(v.label);
            if (v.product && !medium) setMedium(v.label);
          }}
        />
      </Field>
      <Field label="메모">
        <textarea className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {initialLog ? (
        <RecordGuide changes={protocol.changes}>{protocolSection}</RecordGuide>
      ) : (
        <PlanRecordSection profiles={profiles} culture={culture} stage="feed" lineId={line.id} records={records} onRecords={setRecords} changes={protocol.changes}>
          {protocolSection}
        </PlanRecordSection>
      )}
      </fieldset>
      <FormError>{error}</FormError>
      <div className="record-form-actions">
        <RecordFooter busy={busy} onCancel={onCancel}>
          <button className={primaryBtnCls} disabled={busy}>{busy ? '저장 중…' : '배지 작업 저장'}</button>
        </RecordFooter>
      </div>
    </form>
  );
}
