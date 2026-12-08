import * as Plot from '@observablehq/plot';
import { ArrowDown, Info } from 'lucide-react';
import { useId, useMemo, useRef, useState, type ReactNode, type Ref } from 'react';
import { formatCount } from '../../shared/cell-count';
import type { CultureDto, LogDto, LotDto } from '../../shared/cell-line';
import type { CultureVesselUse } from '../../shared/lab-products';
import { FEED_MODE_LABELS, LEFTOVER_LABELS, PLATE_STATUS_LABELS, RESERVED_EXTRA_KEYS, type PlateStatus } from '../../shared/culture-operations';
import { recordNoteDisplay } from './JournalNote';
import { countText } from '../components/CellCounterFields';
import { VesselUsePicker } from '../components/VesselUsePicker';
import { PhotoStrip } from './operations/ObservationForm';
import { LotRecoveryPanel } from './operations/LotRecoveryPanel';
import { FormError, isoFromInput, localInput, optionalNumber } from './operations/common';
import { ProtocolRunView } from './ProtocolRun';
import { api } from '../api';
import { Dialog, Field, inputCls, primaryBtnCls, smallBtnCls, smallDangerBtnCls, solidDangerBtnCls } from '../components/Dialog';
import { OptionCombobox } from '../components/OptionCombobox';
import { PlotFrame } from '../components/PlotFrame';
import { useToast } from '../components/Toast';
import { requestEditTransition, usePendingEdit } from '../state/edit-transition';
import { ThawDialog } from './dialogs/CultureDialogs';
import { DeleteCultureDialog, RecordActions, recordTitle, type LineageWorkspace } from './RecordActions';
import { formatRecordDate, recordKind, RecordBadge } from './record-display';
import { QuickRecord } from './QuickRecord';

import { stockIdentity } from './stock-identity';

export const CULTURE_STATUS_LABELS: Record<CultureDto['status'], string> = {
  active: '활성',
  split: '계대 완료',
  frozen: '동결 완료',
  harvested: '수확',
  discarded: '폐기',
  contaminated: '오염',
};
/** The record that ended a culture in each status; editing or undoing that record changes the end. */
const END_RECORD: Record<Exclude<CultureDto['status'], 'active'>, string> = {
  split: '계대',
  frozen: '동결',
  harvested: '수확',
  discarded: '폐기',
  contaminated: '오염',
};

function SelectionDetails({ title, children, keepMounted = false, detailsRef }: {
  title: string;
  children: () => ReactNode;
  keepMounted?: boolean;
  detailsRef?: Ref<HTMLDetailsElement>;
}) {
  const [showContent, setShowContent] = useState(false);
  return (
    <details ref={detailsRef} className="cell-info-details" onToggle={event => {
      if (event.currentTarget.open || !keepMounted) setShowContent(event.currentTarget.open);
    }}>
      <summary>{title}</summary>
      {showContent && children()}
    </details>
  );
}

type LogsState = 'ready' | 'error' | 'loading';

interface DrawerFields {
  label: string;
  at: string;
  passage: string;
  notes: string;
  location: string;
  vials: string;
  vialsInitial: string;
  cellsPerVial: string;
  freezingMedium: string;
  supplierLot: string;
  vessel: string;
  vesselUse: CultureVesselUse | null;
  profile: string;
}

function drawerFields(node: LotDto | CultureDto): DrawerFields {
  const lot = 'eventAt' in node ? node : undefined;
  const culture = 'startedAt' in node ? node : undefined;
  return {
    label: node.label,
    at: localInput('eventAt' in node ? node.eventAt : node.startedAt),
    passage: String(node.passage ?? ''),
    notes: node.notes,
    location: lot?.location ?? '',
    vials: String(lot?.vialsRemaining ?? ''),
    vialsInitial: String(lot?.vialsInitial ?? ''),
    cellsPerVial: String(lot?.cellsPerVial ?? ''),
    freezingMedium: lot?.freezingMedium ?? '',
    supplierLot: lot?.supplierLot ?? '',
    vessel: culture?.vessel ?? '',
    vesselUse: culture?.vesselUse ?? null,
    profile: culture?.profileId ?? '',
  };
}

function sameField(left: DrawerFields[keyof DrawerFields], right: DrawerFields[keyof DrawerFields]): boolean {
  return left === right || (
    left !== null && right !== null && typeof left === 'object' && typeof right === 'object'
    && left.vesselProductId === right.vesselProductId && left.usedWells === right.usedWells && left.mediumMl === right.mediumMl
  );
}

function requiredNumber(value: string, label: string): number {
  const number = optionalNumber(value, label);
  if (number === null) throw new Error(`${label}을(를) 입력하세요`);
  return number;
}

export function NodeDrawer({
  ws,
  logsState,
  lot,
  culture,
  selectedPlate,
  onSelect,
  onReturnToJournal,
  journalRowAvailable,
  onRevealInGraph,
  onClose,
  onChanged,
}: {
  ws: LineageWorkspace;
  logsState: LogsState;
  lot?: LotDto;
  culture?: CultureDto;
  selectedPlate?: number;
  onSelect(id: string): void;
  onReturnToJournal(): void;
  journalRowAvailable: boolean;
  onRevealInGraph?(): void;
  onClose(): void;
  onChanged(): void;
}) {
  const { line, profiles } = ws;
  const toast = useToast();
  const node = lot ?? culture!;
  const thawedFrom = lot ? ws.cultures.filter((c) => c.parentLotId === lot.id) : [];
  const [draft, setDraft] = useState<Partial<DrawerFields>>({});
  const [saved, setSaved] = useState<{ previous: LotDto | CultureDto; fields: DrawerFields } | null>(null);
  const [invalidVessel, setInvalidVessel] = useState<{ previous: CultureVesselUse | null } | null>(null);
  const [vesselRevision, setVesselRevision] = useState(0);
  const details = useRef<HTMLDetailsElement>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // A background reload can update untouched fields without replacing what the user typed.
  const stored = useMemo(() => saved?.previous === node ? saved.fields : drawerFields(node), [node, saved]);
  const fields = { ...stored, ...draft };
  const changed = (key: keyof DrawerFields) => !sameField(fields[key], stored[key]);
  const dirty = invalidVessel !== null || (Object.keys(draft) as (keyof DrawerFields)[]).some(changed);
  const setField = <K extends keyof DrawerFields>(key: K, value: DrawerFields[K]) => {
    setSaveError(null);
    setDraft((old) => {
      const next = { ...old };
      if (sameField(value, stored[key])) delete next[key];
      else next[key] = value;
      return next;
    });
  };
  const [busy, setBusy] = useState(false);
  const pendingSave = useRef<Promise<boolean> | null>(null);
  const [dialog, setDialog] = useState<'thaw' | 'delete' | 'plates' | null>(null);
  const [switching, setSwitching] = useState(false);
  const [nextTarget, setNextTarget] = useState('');
  const [recordOpen, setRecordOpen] = useState<boolean | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const cultureId = culture?.id;
  const historyLogs = useMemo(
    () => historyOpen && cultureId && logsState === 'ready' ? ws.logs.filter((log) => log.cultureId === cultureId) : null,
    [historyOpen, cultureId, logsState, ws.logs],
  );
  // An ending record can carry the same memo as the culture summary.
  const endNote = culture?.endNote;
  const endNoteInHistory = endNote && historyLogs?.some((log) => log.at === culture?.endedAt && log.note === endNote);
  const id = useId();
  const targetToggle = useRef<HTMLButtonElement>(null);
  const active = culture?.status === 'active';
  const otherCultures = switching ? ws.cultures.filter((c) => c.id !== node.id) : null;
  const otherLots = switching ? ws.lots.filter((l) => l.id !== node.id) : null;
  const startedAt = lot?.eventAt ?? culture!.startedAt;
  const save = () => {
    if (pendingSave.current) return pendingSave.current;
    if (!dirty) return true;
    setBusy(true);
    const persist = async () => {
      try {
        if (invalidVessel) throw new Error('선택한 용기의 개수와 배지 부피를 확인하세요.');
        const shared = {
          label: changed('label') ? fields.label : undefined,
          notes: changed('notes') ? fields.notes : undefined,
        };
        const json = lot
          ? {
              ...shared,
              location: changed('location') ? fields.location : undefined,
              eventAt: changed('at') ? isoFromInput(fields.at) : undefined,
              passage: changed('passage') ? optionalNumber(fields.passage, 'Passage') : undefined,
              vialsInitial: changed('vialsInitial') ? requiredNumber(fields.vialsInitial, '최초 바이알 수') : undefined,
              vialsRemaining: changed('vials') ? requiredNumber(fields.vials, '남은 바이알 수') : undefined,
              cellsPerVial: changed('cellsPerVial') ? optionalNumber(fields.cellsPerVial, '바이알당 세포 수') : undefined,
              freezingMedium: changed('freezingMedium') ? fields.freezingMedium : undefined,
              supplierLot: changed('supplierLot') ? fields.supplierLot : undefined,
            }
          : {
              ...shared,
              vessel: changed('vessel') ? fields.vessel : undefined,
              vesselUse: changed('vesselUse') ? fields.vesselUse : undefined,
              profileId: changed('profile') ? fields.profile || null : undefined,
              startedAt: changed('at') ? isoFromInput(fields.at) : undefined,
              passage: changed('passage') ? requiredNumber(fields.passage, 'Passage') : undefined,
            };
        const updated = await api<LotDto | CultureDto>(`/api/${lot ? 'lots' : 'cultures'}/${node.id}`, { method: 'PUT', json });
        setSaved({ previous: node, fields: drawerFields(updated) });
        setDraft({});
        setSaveError(null);
        onChanged();
        toast('저장했습니다');
        return true;
      } catch (e) {
        setSaveError(`정보를 저장하지 못했습니다: ${(e as Error).message}`);
        if (details.current) details.current.open = true;
        return false;
      }
    };
    const result = persist().finally(() => {
      pendingSave.current = null;
      setBusy(false);
    });
    pendingSave.current = result;
    return result;
  };
  usePendingEdit({
    dirty,
    save,
    discard: () => {
      setDraft({});
      setSaveError(null);
      if (invalidVessel || changed('vesselUse')) {
        setInvalidVessel(null);
        setVesselRevision((revision) => revision + 1);
      }
    },
    label: '선택 상세 정보',
  });
  async function removeLot() {
    if (!lot) return;
    const message =
      lot.origin === 'frozen'
        ? `동결을 취소합니다.\n\n${stockIdentity(lot)}이 삭제되고, 동결로 종료된 배양은 다시 활성 배양이 됩니다.`
        : `${stockIdentity(lot)}을(를) 삭제할까요?`;
    if (!confirm(message)) return;
    try {
      await api(`/api/lots/${lot.id}`, { method: 'DELETE' });
      onClose();
      onChanged();
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
    }
  }
  return (
    <aside aria-labelledby={`${id}-heading`} className="workbench-panel cell-selection">
      <div className="cell-inspector-chrome cell-control-glass" onKeyDown={(e) => {
        if (e.key !== 'Escape' || !switching || e.defaultPrevented) return;
        e.preventDefault();
        targetToggle.current?.focus();
        setSwitching(false);
        setNextTarget('');
      }}>
        <header className="cell-sel-head">
          <div className="min-w-0">
            <p className="workbench-eyebrow">{lot ? '선택한 바이알' : '선택한 배양'}</p>
            <h3 id={`${id}-heading`} tabIndex={-1} data-selection-heading={node.id} className="cell-sel-title">
              {node.label}
            </h3>
            {lot && <p className="cell-stock-ref">재고 ID <bdi>{lot.id}</bdi></p>}
          </div>
          <button
            type="button"
            ref={targetToggle}
            className={smallBtnCls}
            aria-expanded={switching}
            aria-controls={`${id}-target`}
            onClick={() => {
              setNextTarget('');
              setSwitching(!switching);
            }}
          >
            대상 변경
          </button>
        </header>
        {onRevealInGraph && (
          <div className="cell-hidden-selection">
            <button type="button" className={smallBtnCls} onClick={onRevealInGraph}>필터로 숨겨짐 · 계보에서 보기</button>
          </div>
        )}
        <button
          type="button"
          className={`${smallBtnCls} cell-journal-return`}
          data-return-to-row={journalRowAvailable || undefined}
          onClick={onReturnToJournal}
        >
          <ArrowDown size={13} aria-hidden /> {journalRowAvailable ? '기록표로 돌아가기' : '날짜별 기록으로 이동'}
        </button>
        <div id={`${id}-target`} hidden={!switching} className="mt-3 border-t border-line pt-3">
          {otherCultures && otherLots && (otherCultures.length + otherLots.length > 0 ? (
            <form onSubmit={(e) => {
              e.preventDefault();
              if (nextTarget) onSelect(nextTarget);
            }}>
              <Field label="다른 배양 / 바이알">
                <select className={`${inputCls} min-w-0`} required value={nextTarget} onChange={(e) => setNextTarget(e.target.value)}>
                  <option value="">대상을 선택하세요</option>
                  {otherCultures.length > 0 && (
                    <optgroup label="배양">
                      {otherCultures.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label} · P{c.passage}{c.status !== 'active' ? ' (종료)' : ''}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {otherLots.length > 0 && (
                    <optgroup label="바이알">
                      {otherLots.map((l) => (
                        <option key={l.id} value={l.id}>{stockIdentity(l)} · {l.vialsRemaining} 바이알</option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </Field>
              <button type="submit" className={smallBtnCls} disabled={!nextTarget}>선택 적용</button>
            </form>
          ) : <p className="cell-sel-empty">변경할 다른 대상이 없습니다.</p>)}
        </div>
      </div>
      <ul className="cell-sel-chips" aria-label="배양 요약">
        {culture && (
          <li className="cell-chip" data-tone={CULTURE_TONES[culture.status]}>
            {CULTURE_STATUS_LABELS[culture.status]}
          </li>
        )}
        <li className="cell-chip">P{node.passage ?? '미정'}</li>
        {culture?.vessel && <li className="cell-chip">{culture.vessel}</li>}
        {selectedPlate !== undefined && <li className="cell-chip" data-tone="accent">plate {selectedPlate} 선택</li>}
      </ul>
      {culture && (
        <div className="cell-sel-actions" role="group" aria-label="배양 기록 작업">
          {active && (
            <button type="button" className={primaryBtnCls} aria-expanded={recordOpen === true} aria-controls={`${id}-record`} onClick={() => {
              if (recordOpen) requestEditTransition(() => setRecordOpen(false));
              else setRecordOpen(true);
            }}>
              기록 추가
            </button>
          )}
          <button type="button" className={active ? smallBtnCls : primaryBtnCls} aria-expanded={historyOpen} aria-controls={`${id}-history`} onClick={() => setHistoryOpen(!historyOpen)}>
            {historyOpen ? '접기' : active ? '기록 보기' : '기존 기록 보기'}
          </button>
        </div>
      )}
      {lot && lot.vialsRemaining > 0 && (
        <div className="cell-sel-actions">
          <button type="button" className={primaryBtnCls} onClick={() => setDialog('thaw')}>해동</button>
        </div>
      )}
      <dl className="cell-sel-meta">
        <div>
          <dt>{lot ? (lot.origin === 'received' ? '입고' : '동결') : '시작'}</dt>
          <dd title={new Date(startedAt).toLocaleString('ko-KR')}>{formatRecordDate(startedAt)}</dd>
        </div>
        {lot && <div><dt>재고</dt><dd>{lot.vialsRemaining} / {lot.vialsInitial} 바이알</dd></div>}
        {lot?.location && <div><dt>보관 위치</dt><dd>{lot.location}</dd></div>}
        {endNote && !endNoteInHistory && (
          <div>
            <dt>종료 메모</dt>
            <dd>{endNote}</dd>
          </div>
        )}
      </dl>
      {culture && active && (
        <div id={`${id}-record`} hidden={!recordOpen} className="mt-3 border-t border-line pt-3">
          {recordOpen !== null && <QuickRecord key={selectedPlate ?? 'culture'} ws={ws} culture={culture} selectedPlate={selectedPlate} onSaved={onChanged} />}
        </div>
      )}
      {culture && (
        <div id={`${id}-history`} hidden={!historyOpen} className="mt-3 border-t border-line pt-3">
          {historyOpen && <CultureHistory logs={historyLogs} ws={ws} logsState={logsState} onChanged={onChanged} />}
        </div>
      )}
      {lot?.vialsRemaining === 0 && (
        <div className="cell-sel-notice" role="note">
          <Info aria-hidden size={14} />
          <p>
            <strong>남은 바이알 없음</strong>
            새로 해동할 수 없습니다. 해동한 배양과 해동 기록은 아래에서 수정·취소합니다.
          </p>
        </div>
      )}
      <SelectionDetails keepMounted detailsRef={details} title="정보 수정 · 배양 조건 연결">{() => <>
        <fieldset disabled={busy} className="min-w-0">
        <Field label="라벨">
          <input name="selection-label" className={inputCls} value={fields.label} onChange={(e) => setField('label', e.target.value)} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={lot ? (lot.origin === 'received' ? '입고 일시' : '동결 일시') : '시작 일시 (해동·계대·입고)'}>
            <input type="datetime-local" className={inputCls} value={fields.at} onChange={(e) => setField('at', e.target.value)} />
          </Field>
          <Field label="Passage">
            <input type="number" min="0" className={inputCls} value={fields.passage} onChange={(e) => setField('passage', e.target.value)} />
          </Field>
        </div>
        {lot ? (
          <>
            <div className="grid grid-cols-2 gap-3">
              <Field label="최초 바이알 수">
                <input className={inputCls} type="number" min="1" value={fields.vialsInitial} onChange={(e) => setField('vialsInitial', e.target.value)} />
              </Field>
              <Field label="남은 바이알 수">
                <input className={inputCls} type="number" min="0" max={fields.vialsInitial} value={fields.vials} onChange={(e) => setField('vials', e.target.value)} />
              </Field>
            </div>
            <Field label="바이알당 세포 수">
              <input className={inputCls} type="number" min="0" step="any" value={fields.cellsPerVial} onChange={(e) => setField('cellsPerVial', e.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="동결 배지">
                <input className={inputCls} value={fields.freezingMedium} onChange={(e) => setField('freezingMedium', e.target.value)} />
              </Field>
              <Field label="공급자 로트">
                <input className={inputCls} value={fields.supplierLot} onChange={(e) => setField('supplierLot', e.target.value)} />
              </Field>
            </div>
            <Field label="보관 위치">
              <input className={inputCls} value={fields.location} onChange={(e) => setField('location', e.target.value)} />
            </Field>
          </>
        ) : (
          <>
            <VesselUsePicker
              key={vesselRevision}
              value={invalidVessel ? invalidVessel.previous : fields.vesselUse}
              legacyVessel={culture?.vessel}
              onChange={(value, _product, valid) => {
                if (valid) {
                  setInvalidVessel(null);
                  setField('vesselUse', value);
                } else {
                  setSaveError(null);
                  setInvalidVessel((current) => current ?? { previous: fields.vesselUse });
                }
              }}
            />
            {!invalidVessel && !fields.vesselUse && (
              <Field label="배양 용기 (직접 입력)">
                <OptionCombobox category="vessel" value={fields.vessel} onChange={(value) => setField('vessel', value)} />
              </Field>
            )}
            <Field label="연결 배양 조건">
              <select className={inputCls} value={fields.profile} onChange={(e) => setField('profile', e.target.value)}>
                <option value="">연결하지 않음</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </Field>
            {culture && culture.status !== 'active' && (
              <p className="mb-3 text-xs text-fg-muted">
                ‘기존 기록 보기’에서 {END_RECORD[culture.status]} 기록의 일시·메모를 수정하거나, 그 기록을 취소해 다시 활성으로 되돌릴 수 있습니다.
              </p>
            )}
          </>
        )}
        <Field label="메모">
          <textarea className={inputCls} value={fields.notes} onChange={(e) => setField('notes', e.target.value)} />
        </Field>
        </fieldset>
        <FormError>{saveError}</FormError>
        <div className="cell-info-actions">
          <button
            type="button"
            className={`${primaryBtnCls} aria-disabled:opacity-50`}
            aria-disabled={!dirty || busy}
            onClick={() => { if (dirty && !busy) void save(); }}
          >
            {busy ? '저장 중…' : saveError ? '다시 시도' : '정보 저장'}
          </button>
          <button type="button" className={smallDangerBtnCls} disabled={busy} onClick={() => requestEditTransition(() => {
            if (lot) void removeLot();
            else setDialog('delete');
          })}>
            {lot ? (lot.origin === 'frozen' ? '동결 취소 · stock 삭제' : 'stock 삭제') : culture?.parentLotId ? '해동 취소 · 배양 삭제' : '배양 삭제'}
          </button>
        </div>
      </>}</SelectionDetails>
      {lot && <LotRecoveryPanel key={lot.id} lot={lot} onSaved={onChanged} />}
      {culture && culture.plates.length > 1 && (
        <section className="cell-sel-plates" aria-label="plate 상태">
          <div className="cell-sel-plates-head">
            <span>plate {culture.plates.length}개</span>
            <button
              className={smallDangerBtnCls}
              disabled={culture.status !== 'active' || !culture.plates.some((p) => p.status === 'active')}
              onClick={() => requestEditTransition(() => setDialog('plates'))}
            >
              plate 폐기
            </button>
          </div>
          <ul className="cell-sel-chips">
            {culture.plates.map((p) => (
              <li key={p.no} className="cell-chip" data-tone={PLATE_TONES[p.status]}>
                {p.no} {PLATE_STATUS_LABELS[p.status]}
              </li>
            ))}
          </ul>
        </section>
      )}
      {lot && (
        <SelectionDetails title={`이 stock에서 해동한 배양 · ${thawedFrom.length}개`}>{() => <>
          {thawedFrom.length === 0 && <p className="cell-sel-empty">아직 해동한 배양이 없습니다.</p>}
          <ol className="cell-rec-list">
            {thawedFrom.map((c) => {
              const thawLog = ws.logs.find((l) => l.cultureId === c.id && l.operation === 'thaw');
              return (
                <li key={c.id}>
                  <article className="cell-rec" data-kind="thaw">
                    <header className="cell-rec-head">
                      <button className="cell-text-button cell-rec-title" onClick={() => onSelect(c.id)}>
                        {c.label} · P{c.passage}
                      </button>
                      <span className="cell-chip" data-tone={CULTURE_TONES[c.status]}>
                        {CULTURE_STATUS_LABELS[c.status]}
                      </span>
                    </header>
                    <p className="cell-rec-line is-muted" title={new Date(c.startedAt).toLocaleString('ko-KR')}>
                      {formatRecordDate(c.startedAt)} · {c.vessel}
                      {thawLog?.thaw?.vials != null && ` · 바이알 ${thawLog.thaw.vials}개`}
                    </p>
                    {thawLog && (
                      <div className="cell-rec-foot">
                        <RecordActions log={thawLog} ws={ws} onChanged={onChanged} />
                      </div>
                    )}
                  </article>
                </li>
              );
            })}
          </ol>
        </>}</SelectionDetails>
      )}
      {dialog === 'thaw' && lot && lot.vialsRemaining > 0 && (
        <ThawDialog line={line} lot={lot} profiles={profiles} onClose={() => setDialog(null)} onSaved={onChanged} />
      )}
      {dialog === 'plates' && culture && active && <DiscardPlatesDialog culture={culture} onClose={() => setDialog(null)} onSaved={onChanged} />}
      {dialog === 'delete' && culture && (
        <DeleteCultureDialog
          culture={culture}
          ws={ws}
          onClose={() => setDialog(null)}
          onDeleted={() => {
            onClose();
            onChanged();
          }}
        />
      )}
    </aside>
  );
}

function CultureHistory({ logs, ws, logsState, onChanged }: {
  logs: LogDto[] | null;
  ws: LineageWorkspace;
  logsState: LogsState;
  onChanged(): void;
}) {
  return (
    <section aria-label="배양 기록">
      <div className="cell-sel-heading">
        <h4>배양 기록</h4>
        {logs && <span>{logs.length}건</span>}
      </div>
      {logsState === 'loading' && <p role="status" className="cell-sel-empty">기록을 불러오는 중입니다.</p>}
      {logsState === 'error' && <p role="alert" className="cell-sel-empty">기록을 불러오지 못했습니다.</p>}
      {!!logs?.length && (
        <>
          <ol className="cell-rec-list is-timeline" role="list" aria-label="기록 타임라인">
            {logs.map((log) => (
              <li key={log.id}>
                <RecordCard log={log} ws={ws} onChanged={onChanged} />
              </li>
            ))}
          </ol>
          <ConfluencyTrend logs={logs} />
        </>
      )}
      {logs?.length === 0 && <p className="cell-sel-empty">아직 기록이 없습니다.</p>}
    </section>
  );
}

/** Chip colors follow the lineage graph: green = growing, blue = handed on to a new culture or stock, red = lost. */
const CULTURE_TONES: Record<CultureDto['status'], 'success' | 'accent' | 'danger'> = {
  active: 'success',
  split: 'accent',
  frozen: 'accent',
  harvested: 'success',
  discarded: 'danger',
  contaminated: 'danger',
};
const PLATE_TONES: Record<PlateStatus, 'success' | 'accent' | 'danger'> = { active: 'success', passaged: 'accent', discarded: 'danger', frozen: 'accent' };
const DAY = 86_400_000;
const monthDay = (d: Date) => `${d.getMonth() + 1}.${d.getDate()}`;
const pad2 = (n: number) => String(n).padStart(2, '0');

/** Date ticks (M.D): one per day (thinned to ~5) over several days; the observation times themselves within one or two days. */
function trendOptions(points: { at: Date; value: number }[]): Plot.PlotOptions {
  const first = +points[0].at;
  const last = +points[points.length - 1].at;
  let x: Plot.ScaleOptions;
  if (last - first >= 2 * DAY) {
    const start = new Date(first);
    start.setHours(0, 0, 0, 0);
    const end = new Date(last);
    end.setHours(0, 0, 0, 0);
    end.setDate(end.getDate() + 1);
    const days: Date[] = [];
    for (const d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) days.push(new Date(d));
    const step = Math.ceil(days.length / 5);
    x = { type: 'utc', domain: [start, end], ticks: days.filter((_, i) => i % step === 0), tickFormat: monthDay };
  } else {
    const pad = Math.max((last - first) * 0.25, 3 * 3_600_000);
    const times = [...new Set(points.map((p) => +p.at))];
    const ticks = times.length > 3 ? [times[0], times[Math.floor(times.length / 2)], times[times.length - 1]] : times;
    x = {
      type: 'utc',
      domain: [new Date(first - pad), new Date(last + pad)],
      ticks: ticks.map((t) => new Date(t)),
      tickFormat: (d: Date) => `${monthDay(d)} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
    };
  }
  return {
    ariaLabel: '관찰일별 덮임률',
    height: 132,
    marginTop: 12,
    marginRight: 18,
    x: { ...x, label: null },
    y: { domain: [0, 100], ticks: [0, 50, 100], tickFormat: (v: number) => `${v}%`, label: null, grid: true },
    marks: [
      Plot.line(points, { x: 'at', y: 'value', stroke: 'var(--pr-accent)', strokeWidth: 1.75 }),
      Plot.dot(points, {
        x: 'at',
        y: 'value',
        r: 3.5,
        fill: 'var(--pr-accent)',
        title: (p) => `${formatRecordDate(p.at.toISOString())}\n덮임률 ${p.value}%`,
        tip: true,
      }),
    ],
  };
}

function ConfluencyTrend({ logs }: { logs: LogDto[] }) {
  const points = useMemo(() => {
    const observations: { at: Date; value: number }[] = [];
    for (const log of logs) {
      if (log.confluencyPct !== null) observations.push({ at: new Date(log.at), value: log.confluencyPct });
    }
    return observations.sort((a, b) => +a.at - +b.at);
  }, [logs]);
  const options = useMemo(() => (points.length > 1 ? trendOptions(points) : null), [points]);
  if (!options) return null;
  return (
    <section className="cell-history-coverage" data-history-coverage="trend" aria-label="덮임률 변화">
      <div className="cell-sel-heading">
        <h4>덮임률 변화</h4>
        <span>최근 {points[points.length - 1].value}%</span>
      </div>
      <PlotFrame options={options} />
      <p className="cell-sel-hint">관찰 당시 값 · {points.length}회 관찰</p>
    </section>
  );
}

/** One label/value pair of a record; a missing value reads as muted 미기록. */
function Metric({ label, value, unit }: { label: string; value: string | null; unit?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      {value === null ? (
        <dd className="is-empty">미기록</dd>
      ) : (
        <dd>
          {value}
          {unit && <small>{unit}</small>}
        </dd>
      )}
    </div>
  );
}

/** A record keeps its memo above its measurements and supplemental details. */
function RecordCard({ log: l, ws, onChanged }: { log: LogDto; ws: LineageWorkspace; onChanged(): void }) {
  const { text: note, snapshot, snapshotLabel } = recordNoteDisplay(l);
  const p = l.passage;
  const title = recordTitle(l);
  const extras = Object.entries(l.extra).filter(([key]) => !RESERVED_EXTRA_KEYS.includes(key));
  const recordedAt = (
    <time dateTime={l.at} title={new Date(l.at).toLocaleString('ko-KR')}>{formatRecordDate(l.at)}</time>
  );
  return (
    <article className="cell-rec" data-kind={recordKind(l)}>
      <header className="cell-rec-head">
        <RecordBadge log={l} />
        {l.confluencyPct === null && recordedAt}
        <RecordActions log={l} ws={ws} onChanged={onChanged} />
      </header>
      {note && <p className="cell-rec-note">{note}</p>}
      {l.confluencyPct !== null && (
        <p className="cell-rec-line cell-history-observation" data-history-coverage="reading">
          덮임률 <strong>{l.confluencyPct}%</strong> · {recordedAt}
        </p>
      )}
      <dl className="cell-rec-metrics">
        {l.cellsPerMl !== null && <Metric label="생세포 농도" value={formatCount(l.cellsPerMl)} unit="cells/mL" />}
        {l.viabilityPct !== null && <Metric label="생존율" value={`${l.viabilityPct}%`} />}
        {l.totalCells !== null && <Metric label="총 세포" value={formatCount(l.totalCells)} unit="개" />}
        {l.mycoplasma && <Metric label="마이코플라스마" value={{ negative: '음성', positive: '양성', pending: '검사 중' }[l.mycoplasma]} />}
        {p && (
          <>
            <Metric label="분주" value={p.splitRatio || null} />
            <Metric label="회수 생세포" value={p.recoveredLiveCells === null ? null : formatCount(p.recoveredLiveCells)} />
            <Metric label="접종" value={p.seededCells === null ? null : formatCount(p.seededCells)} unit={p.seededCells === null ? undefined : 'cells'} />
            {p.leftoverHandling && (
              <Metric
                label="남은 세포"
                value={`${p.leftoverCells === null ? '' : `${formatCount(p.leftoverCells)} `}${LEFTOVER_LABELS[p.leftoverHandling]}`}
              />
            )}
            <Metric label="해리 시약" value={p.dissociationReagent ?? null} />
          </>
        )}
      </dl>
      {l.feed && (
        <p className="cell-rec-line">
          {title !== FEED_MODE_LABELS[l.feed.mode] && <>{FEED_MODE_LABELS[l.feed.mode]} · </>}
          {l.feed.mediumLabel ?? '배지 미기록'}
          <span className="is-muted">
            {' '}
            · 제거 {l.feed.removedMl ?? '미기록'} mL / 추가 {l.feed.addedMl ?? '미기록'} mL{l.feed.mediumDetail && ` · ${l.feed.mediumDetail}`}
          </span>
        </p>
      )}
      {l.morphology && (
        <p className="cell-rec-line">
          <span className="is-muted">형태</span> {l.morphology}
        </p>
      )}
      <PhotoStrip photos={l.photos ?? []} />
      {extras.length > 0 && (
        <dl className="cell-rec-extras">
          {extras.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {l.count && (
        <details className="cell-rec-fold">
          <summary>계수기 상세</summary>
          <ul>
            {countText(l.count)
              .split(' · ')
              .map((item) => (
                <li key={item}>{item}</li>
              ))}
          </ul>
        </details>
      )}
      {snapshot && (
        <details className="cell-rec-fold">
          <summary>{snapshotLabel ?? '사용 조건 스냅샷'}</summary>
          <p>{snapshot}</p>
        </details>
      )}
      {l.protocolRun && <ProtocolRunView run={l.protocolRun} />}
    </article>
  );
}

/** Discard some vessels of a culture (the rest keep growing); discarding the last one ends the culture. */
function DiscardPlatesDialog({ culture, onClose, onSaved }: { culture: CultureDto; onClose(): void; onSaved(): void }) {
  const active = culture.plates.filter((p) => p.status === 'active').map((p) => p.no);
  const [chosen, setChosen] = useState<number[]>([]);
  const [at, setAt] = useState(() => localInput());
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/cultures/${culture.id}/discard-plates`, { method: 'POST', json: { plates: chosen, at: isoFromInput(at), note } });
      onSaved();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={`${culture.label} · plate 폐기`}
      onClose={onClose}
      footer={
        <button className={solidDangerBtnCls} disabled={busy || !chosen.length} onClick={() => void save()}>
          {busy ? '저장 중…' : `plate ${chosen.join(', ') || '—'} 폐기`}
        </button>
      }
    >
      {error && <p className="mb-3 text-sm text-danger">{error}</p>}
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {active.map((no) => (
          <label key={no} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              checked={chosen.includes(no)}
              onChange={(e) => setChosen((old) => (e.target.checked ? [...old, no].sort((a, b) => a - b) : old.filter((n) => n !== no)))}
            />
            plate {no}
          </label>
        ))}
      </div>
      <p className="mb-3 text-xs text-fg-muted">
        {chosen.length && chosen.length === active.length
          ? `남은 plate를 모두 폐기하면 ${culture.label}은(는) 폐기로 종료됩니다.`
          : '고르지 않은 plate는 계속 배양합니다. 날짜별 기록의 plate 폐기 취소로 되돌릴 수 있습니다.'}
      </p>
      <Field label="폐기 일시">
        <input type="datetime-local" className={inputCls} value={at} onChange={(e) => setAt(e.target.value)} />
      </Field>
      <Field label="사유·메모">
        <textarea className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
    </Dialog>
  );
}
