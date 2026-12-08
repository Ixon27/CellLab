import { useId, useState } from 'react';
import type { CellLineDto, CultureDto, LogDto, LotDto, ProfileDto } from '../../../shared/cell-line';
import type { CultureVesselUse } from '../../../shared/lab-products';
import { api } from '../../api';
import { Dialog, Field, ghostBtnCls, inputCls, primaryBtnCls, smallBtnCls } from '../../components/Dialog';
import { OptionCombobox } from '../../components/OptionCombobox';
import { VesselUsePicker } from '../../components/VesselUsePicker';
import { useToast } from '../../components/Toast';
import { executionProfile } from '../culture-plan-state';
import { ObservationForm } from '../operations/ObservationForm';
import { FeedForm } from '../operations/OperationForms';
import { FreezeForm, PassageForm } from '../operations/HarvestForms';
import { composeOperationNote, FormError, isoFromInput, localInput, PlanRecordSection, RecordGuide, RecordIssue, RecordTarget, useRecordDraft, useRecordError } from '../operations/common';
import { requestEditTransition } from '../../state/edit-transition';
import { RESERVED_EXTRA_KEYS } from '../../../shared/culture-operations';
import { ProtocolRunSection, useProtocolRunDraft } from '../ProtocolRun';

import { stockIdentity } from '../stock-identity';

interface Props {
  line: CellLineDto;
  culture?: CultureDto;
  lot?: LotDto;
  profiles: ProfileDto[];
  initialLog?: LogDto;
  initialAt?: string;
  initialPlate?: number;
  logType?: 'observation' | 'medium_change';
  /** Cells per vial on the stock the culture descends from (prefills freezing). */
  defaultCellsPerVial?: number | null;
  onClose(): void;
  onSaved(): void;
}
type BasicAction = 'lot' | 'culture' | 'thaw' | 'end' | 'log';
const titles: Record<BasicAction, string> = {
  lot: 'stock 입고(바이알)',
  culture: '배양 상태로 입고',
  thaw: '해동',
  end: '배양 종료',
  log: '기타 기록',
};
const otherLogs = { harvest: '수확', treatment: '처리', mycoplasma: '마이코플라스마', note: '메모' };
interface ThawTarget {
  vessel: string;
  use: CultureVesselUse | null;
  useValid: boolean;
  label: string;
}
const newThawTarget = (): ThawTarget => ({ vessel: '', use: null, useValid: true, label: '' });

function CultureDialog({ action, ...p }: Props & { action: BasicAction }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const formId = useId();
  const { root, error, clearError, showError, validate } = useRecordError();
  const [label, setLabel] = useState('');
  const [at, setAt] = useState(() => localInput(p.initialLog?.at ?? p.initialAt ?? Date.now()));
  const [passage, setPassage] = useState(String(p.lot?.passage ?? p.culture?.passage ?? 0));
  const [vials, setVials] = useState('1');
  const [vessel, setVessel] = useState('');
  const [use, setUse] = useState<CultureVesselUse | null>(null);
  const [useValid, setUseValid] = useState(true);
  const [thawTargets, setThawTargets] = useState<ThawTarget[]>([newThawTarget()]);
  const [profile, setProfile] = useState(executionProfile(p.profiles, p.culture).profile?.id ?? '');
  const [location, setLocation] = useState('');
  const [supplierLot, setSupplierLot] = useState('');
  const [cellsPerVial, setCellsPerVial] = useState('');
  const [status, setStatus] = useState('harvested');
  const [type, setType] = useState(p.initialLog?.type ?? 'note');
  const [note, setNote] = useState(p.initialLog?.note ?? '');
  const [mycoplasma, setMycoplasma] = useState(p.initialLog?.mycoplasma ?? 'pending');
  // App-written keys (seeding, thaw links) are kept by the server and never shown as free items.
  const [extra, setExtra] = useState<[string, string][]>(Object.entries(p.initialLog?.extra ?? {}).filter(([k]) => !RESERVED_EXTRA_KEYS.includes(k)));
  const [metrics, setMetrics] = useState({
    confluencyPct: String(p.initialLog?.confluencyPct ?? ''),
    cellsPerMl: String(p.initialLog?.cellsPerMl ?? ''),
    viabilityPct: String(p.initialLog?.viabilityPct ?? ''),
    totalCells: String(p.initialLog?.totalCells ?? ''),
  });
  const [records, setRecords] = useState<Record<string, string>>({});
  const protocol = useProtocolRunDraft(p.initialLog?.protocolRun);
  const target = p.lot ? stockIdentity(p.lot) : p.culture?.label ?? p.line.name;
  const draft = useRecordDraft({ label, at, passage, vials, vessel, use, useValid, thawTargets, profile, location, supplierLot, cellsPerVial, status, type, note, mycoplasma, extra, metrics, records }, save, `${target} · ${titles[action]}`, undefined, protocol.dirty);
  const stage = action === 'lot' || action === 'culture' ? 'stock' : action === 'thaw' ? 'thaw' : 'feed';
  const linked = executionProfile(p.profiles, p.culture);
  const usedProfile =
    action === 'culture' || action === 'thaw'
      ? (p.profiles.find((v) => v.id === profile) ?? null)
      : linked.profile;
  // Only thaw and other logs create a record a protocol can attach to; its variables fill like the server's (linked, else active set).
  const runFolder = action === 'thaw' ? 'thaw' : action === 'log' ? 'treatment' : null;
  const runProfile = usedProfile ?? p.profiles.find((v) => v.isActive) ?? null;
  const patchTarget = (i: number, change: Partial<ThawTarget>) => setThawTargets((old) => old.map((t, j) => (j === i ? { ...t, ...change } : t)));
  async function save() {
    if (busy) return false;
    clearError();
    try {
      validate();
      setBusy(true);
      if (action === 'culture' && !useValid)
        throw new RecordIssue('선택한 배양 용기의 개수와 부피를 확인하세요.', '[data-testid="vessel-use-picker"] input');
      if (action === 'culture' && !use && !vessel.trim())
        throw new RecordIssue('배양 용기를 선택하거나 직접 입력하세요.', '[data-vessel-text] input');
      if (action === 'thaw') {
        const invalid = thawTargets.findIndex((t) => !t.useValid);
        if (invalid !== -1)
          throw new RecordIssue(`용기 ${invalid + 1}의 개수와 부피를 확인하세요.`, `[data-thaw-target="${invalid}"] [data-testid="vessel-use-picker"] input`);
        const missing = thawTargets.findIndex((t) => !t.use && !t.vessel.trim());
        if (missing !== -1)
          throw new RecordIssue(`용기 ${missing + 1}을(를) 선택하거나 직접 입력하세요.`, `[data-thaw-target="${missing}"] [data-vessel-text] input`);
      }
      if (p.culture && p.culture.status !== 'active' && !p.initialLog) throw new Error('종료된 배양에는 새 작업을 기록할 수 없습니다');
      const time = isoFromInput(at);
      const savedNote = p.initialLog ? note : composeOperationNote(note, usedProfile, stage, records);
      let path: string;
      let body: Record<string, unknown>;
      if (action === 'lot') {
        path = `/api/cell-lines/${p.line.id}/lots`;
        body = {
          label,
          passage: passage === '' ? null : Number(passage),
          vials: Number(vials),
          cellsPerVial: cellsPerVial === '' ? null : Number(cellsPerVial),
          location,
          supplierLot,
          receivedAt: time,
          notes: savedNote,
        };
      } else if (action === 'culture' || action === 'thaw') {
        path = action === 'culture' ? `/api/cell-lines/${p.line.id}/cultures` : `/api/lots/${p.lot!.id}/thaw`;
        body = {
          passage: Number(passage),
          profileId: profile || null,
          at: time,
          startedAt: time,
          note: savedNote,
          notes: savedNote,
          ...(action === 'culture'
            ? { label, vessel, vesselUse: use }
            : {
                vials: Number(vials),
                cultures: thawTargets.map((t) => ({ label: t.label, vessel: t.vessel, vesselUse: t.use })),
                protocolRun: protocol.value,
              }),
        };
      } else if (action === 'end') {
        path = `/api/cultures/${p.culture!.id}/end`;
        body = { status, at: time, note: savedNote };
      } else {
        path = p.initialLog ? `/api/logs/${p.initialLog.id}` : `/api/cultures/${p.culture!.id}/logs`;
        const seen = new Set<string>();
        for (const [i, [key]] of extra.entries()) {
          if (!key.trim() || seen.has(key.trim()))
            throw new RecordIssue('자유 항목 이름은 비어 있거나 중복될 수 없습니다.', `[data-extra-key="${i}"]`);
          seen.add(key.trim());
        }
        body = {
          at: time,
          type,
          ...Object.fromEntries(Object.entries(metrics).map(([k, v]) => [k, v === '' ? null : Number(v)])),
          note: savedNote,
          mycoplasma: type === 'mycoplasma' ? mycoplasma : null,
          extra: Object.fromEntries(extra.map(([k, v]) => [k.trim(), v])),
          protocolRun: protocol.value,
        };
      }
      const response = await api<{ warnings?: string[] }>(path, { method: p.initialLog ? 'PUT' : 'POST', json: body });
      for (const warning of response.warnings ?? []) toast(warning);
      draft.markSaved();
      protocol.markSaved();
      p.onSaved();
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const protocolSection = runFolder && (
    <ProtocolRunSection
      line={p.line}
      profile={runProfile}
      profileSource={action === 'thaw' && usedProfile ? '선택한' : p.culture && !linked.fallback ? '대상 배양에 연결된' : '활성'}
      folder={runFolder}
      value={protocol.value}
      onChange={protocol.onChange}
      onDefault={protocol.onDefault}
      saved={p.initialLog ? p.initialLog.protocolRun : undefined}
    />
  );
  return (
    <Dialog
      title={p.initialLog ? '기록 수정' : titles[action]}
      onClose={p.onClose}
      onRequestClose={draft.guard}
      dismissible={!busy}
      width={680}
      footer={(close) => (
        <>
          <button type="button" className={ghostBtnCls} disabled={busy} onClick={close}>취소</button>
          <button type="submit" form={formId} className={primaryBtnCls} disabled={busy}>
            {busy ? '저장 중…' : '저장'}
          </button>
        </>
      )}
    >
      <form id={formId} ref={root} noValidate onSubmit={(e) => {
        e.preventDefault();
        void save().then((saved) => { if (saved) p.onClose(); });
      }}>
      <RecordTarget name={target} />
      <fieldset disabled={busy} className="contents">
      <Field label="일시">
        <input required className={inputCls} type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} />
      </Field>
      {(action === 'lot' || action === 'culture') && (
        <Field label="라벨 (비우면 자동 생성)">
          <input className={inputCls} value={label} onChange={(e) => setLabel(e.target.value)} />
        </Field>
      )}
      {['lot', 'culture', 'thaw'].includes(action) && (
        <Field label="Passage (해동 시 기본 유지)">
          <input required={action !== 'lot'} className={inputCls} type="number" min="0" value={passage} onChange={(e) => setPassage(e.target.value)} />
        </Field>
      )}
      {['lot', 'thaw'].includes(action) && (
        <Field label={`바이알 수${p.lot ? ` (남은 ${p.lot.vialsRemaining})` : ''}`}>
          <input
            required
            type="number"
            min="1"
            max={p.lot?.vialsRemaining}
            className={inputCls}
            value={vials}
            onChange={(e) => setVials(e.target.value)}
          />
        </Field>
      )}
      {action === 'thaw' && (
        <fieldset className="mb-4 rounded-lg border border-line p-3">
          <legend className="px-1 text-sm font-medium">해동 후 나눠 담을 용기</legend>
          <p className="mb-3 text-sm text-fg-muted">
            바이알 {Number(vials) || 0}개 해동 → 용기 {thawTargets.length}개
          </p>
          {thawTargets.map((t, i) => (
            <div key={i} data-thaw-target={i} className="mb-3 rounded-md border border-line p-3">
              <div className="mb-2 text-sm font-medium">용기 {i + 1}</div>
              <VesselUsePicker value={t.use} onChange={(use, _product, useValid) => patchTarget(i, useValid ? { use, useValid } : { useValid })} />
              {!t.use && t.useValid && (
                <div data-vessel-text>
                  <Field label={`용기 ${i + 1} (직접 입력)`}>
                    <OptionCombobox category="vessel" value={t.vessel} onChange={(v) => patchTarget(i, { vessel: v })} />
                  </Field>
                </div>
              )}
              <Field label="라벨 (비우면 자동 생성)">
                <input className={inputCls} value={t.label} onChange={(e) => patchTarget(i, { label: e.target.value })} />
              </Field>
              {thawTargets.length > 1 && (
                <button type="button" className={smallBtnCls} onClick={() => setThawTargets((old) => old.filter((_, j) => j !== i))}>
                  용기 {i + 1} 삭제
                </button>
              )}
            </div>
          ))}
          <button type="button" className={smallBtnCls} disabled={thawTargets.length >= 24} onClick={() => setThawTargets((old) => [...old, newThawTarget()])}>
            용기 추가
          </button>
        </fieldset>
      )}
      {action === 'culture' && (
        <>
          <VesselUsePicker value={use} onChange={(value, _product, valid) => {
            setUseValid(valid);
            if (valid) setUse(value);
          }} />
          {!use && useValid && (
            <div data-vessel-text>
              <Field label="배양 용기 (직접 입력)">
                <OptionCombobox category="vessel" value={vessel} onChange={setVessel} />
              </Field>
            </div>
          )}
        </>
      )}
      {(action === 'culture' || action === 'thaw') && (
        <>
          <Field label="배양 조건">
            <select className={inputCls} value={profile} onChange={(e) => setProfile(e.target.value)}>
              <option value="">연결하지 않음</option>
              {p.profiles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                  {v.isActive ? ' (활성)' : ''}
                </option>
              ))}
            </select>
          </Field>
        </>
      )}
      {action === 'lot' && (
        <>
          <Field label="바이알당 세포 수">
            <input type="number" min="0" step="any" className={inputCls} value={cellsPerVial} onChange={(e) => setCellsPerVial(e.target.value)} />
          </Field>
          <Field label="보관 위치">
            <input className={inputCls} value={location} onChange={(e) => setLocation(e.target.value)} />
          </Field>
          <Field label="공급자 로트">
            <input className={inputCls} value={supplierLot} onChange={(e) => setSupplierLot(e.target.value)} />
          </Field>
        </>
      )}
      {action === 'end' && (
        <Field label="종료 상태">
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="harvested">수확</option>
            <option value="discarded">폐기</option>
            <option value="contaminated">오염</option>
          </select>
        </Field>
      )}
      {action === 'log' && (
        <>
          <Field label="기록 종류">
            <select className={inputCls} value={type} onChange={(e) => setType(e.target.value as LogDto['type'])}>
              {Object.entries(otherLogs).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            {Object.entries({
              confluencyPct: '덮임률 (%)',
              cellsPerMl: '세포 농도 (cells/mL)',
              viabilityPct: '생존율 (%)',
              totalCells: '총 세포 수',
            }).map(([key, label]) => (
              <Field key={key} label={label}>
                <input
                  type="number"
                  min="0"
                  max={key === 'confluencyPct' || key === 'viabilityPct' ? 100 : undefined}
                  step="any"
                  className={inputCls}
                  value={metrics[key as keyof typeof metrics]}
                  onChange={(e) => setMetrics((v) => ({ ...v, [key]: e.target.value }))}
                />
              </Field>
            ))}
          </div>
          {type === 'mycoplasma' && (
            <Field label="검사 결과">
              <select className={inputCls} value={mycoplasma} onChange={(e) => setMycoplasma(e.target.value as typeof mycoplasma)}>
                <option value="negative">음성</option>
                <option value="positive">양성</option>
                <option value="pending">검사 중</option>
              </select>
            </Field>
          )}
          {extra.map(([k, v], i) => (
            <div key={i} className="mb-2 flex gap-2">
              <input
                aria-label="항목 이름"
                data-extra-key={i}
                className={inputCls}
                value={k}
                onChange={(e) => setExtra((a) => a.map((r, j) => (j === i ? [e.target.value, r[1]] : r)))}
              />
              <input
                aria-label="항목 값"
                className={inputCls}
                value={v}
                onChange={(e) => setExtra((a) => a.map((r, j) => (j === i ? [r[0], e.target.value] : r)))}
              />
              <button type="button" className={smallBtnCls} onClick={() => setExtra((a) => a.filter((_, j) => j !== i))}>
                삭제
              </button>
            </div>
          ))}
          <button type="button" className={smallBtnCls} onClick={() => setExtra((a) => [...a, ['', '']])}>
            자유 항목 추가
          </button>
        </>
      )}
      <Field label="메모">
        <textarea className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      {p.initialLog ? (
        protocolSection && <RecordGuide changes={protocol.changes}>{protocolSection}</RecordGuide>
      ) : (
        <PlanRecordSection
          profiles={p.profiles}
          culture={p.culture}
          profile={usedProfile}
          stage={stage}
          lineId={p.line.id}
          records={records}
          onRecords={setRecords}
          changes={runFolder ? protocol.changes : undefined}
        >
          {protocolSection}
        </PlanRecordSection>
      )}
      </fieldset>
      <FormError>{error}</FormError>
      </form>
    </Dialog>
  );
}

export function ReceiveLotDialog(p: Props) {
  return <CultureDialog {...p} action="lot" />;
}
export function ReceiveCultureDialog(p: Props) {
  return <CultureDialog {...p} action="culture" />;
}
export function ThawDialog(p: Props) {
  return <CultureDialog {...p} action="thaw" />;
}
export function EndCultureDialog(p: Props) {
  return <CultureDialog {...p} action="end" />;
}
export function PassageDialog(p: Props) {
  return p.culture ? (
    <Dialog title="계대 · 새 용기에 접종" width={760} onClose={p.onClose} onRequestClose={requestEditTransition}>
      <PassageForm {...p} culture={p.culture} onComplete={p.onClose} onCancel={p.onClose} />
    </Dialog>
  ) : null;
}
export function FreezeDialog(p: Props) {
  return p.culture ? (
    <Dialog title="동결 · stock 만들기" width={760} onClose={p.onClose} onRequestClose={requestEditTransition}>
      <FreezeForm {...p} culture={p.culture} onComplete={p.onClose} onCancel={p.onClose} />
    </Dialog>
  ) : null;
}
export function LogDialog(p: Props) {
  const type = p.initialLog?.type ?? p.logType ?? 'observation';
  if (!p.culture) return null;
  if (type !== 'observation' && type !== 'medium_change') return <CultureDialog {...p} action="log" />;
  return (
    <Dialog title={type === 'observation' ? '관찰 · 형태·사진' : '배지 교체 · 추가'} width={680} onClose={p.onClose} onRequestClose={requestEditTransition}>
      {type === 'observation' ? (
        <ObservationForm key={p.initialLog?.id ?? p.culture.id} {...p} culture={p.culture} onComplete={p.onClose} onCancel={p.onClose} />
      ) : (
        <FeedForm key={p.initialLog?.id ?? p.culture.id} {...p} culture={p.culture} onComplete={p.onClose} onCancel={p.onClose} />
      )}
    </Dialog>
  );
}
