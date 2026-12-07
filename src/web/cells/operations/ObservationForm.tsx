import { useEffect, useState, useSyncExternalStore } from 'react';
import type { CellLineDto, CultureDto, LogDto, ProfileDto } from '../../../shared/cell-line';
import { PHOTO_MAX_BYTES, PHOTO_MAX_PER_LOG, RESERVED_EXTRA_KEYS } from '../../../shared/culture-operations';
import type { PhotoDto } from '../../../shared/culture-operations';
import { api } from '../../api';
import { Field, inputCls, primaryBtnCls } from '../../components/Dialog';
import { useToast } from '../../components/Toast';
import { composeOperationNote, FieldRow, FormError, isoFromInput, localInput, PlanRecordSection, RecordFooter, RecordTarget, useRecordDraft, useRecordError } from './common';
import { executionProfile } from '../culture-plan-state';
import { failedObservationPhotos, rememberObservationPhotos, submitObservation, subscribeObservationPhotos, type ObservationPhotoDraft } from './record-drafts';

const ACCEPT = 'image/png,image/jpeg';
const MB = 1024 * 1024;

function DraftThumbnail({ file }: { file: File }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    const url = URL.createObjectURL(file);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  return <img src={src || undefined} alt={file.name} className="h-20 w-20 rounded-md border border-dashed border-line-strong object-cover" />;
}

/** Client-side pre-check; the server re-validates size, declared type and file signature. */
export function photoProblem(file: File, taken: number): string | null {
  if (file.type !== 'image/png' && file.type !== 'image/jpeg') return `${file.name}: PNG 또는 JPEG 사진만 첨부할 수 있습니다`;
  if (file.size === 0) return `${file.name}: 빈 파일입니다`;
  if (file.size > PHOTO_MAX_BYTES) return `${file.name}: ${PHOTO_MAX_BYTES / MB} MB 이하여야 합니다`;
  if (taken >= PHOTO_MAX_PER_LOG) return `기록당 사진은 최대 ${PHOTO_MAX_PER_LOG}장입니다`;
  return null;
}

/** Thumbnails of stored photos (click opens the original in a new view) with a remove button. */
export function PhotoStrip({ photos, onRemove }: { photos: PhotoDto[]; onRemove?(photo: PhotoDto): void }) {
  if (!photos.length) return null;
  return (
    <ul className="my-2 flex flex-wrap gap-2" aria-label="첨부 사진">
      {photos.map((p) => (
        <li key={p.id} className="relative">
          <a href={p.url} target="_blank" rel="noreferrer" title={`${p.originalName} · ${(p.bytes / 1024).toFixed(0)} KB`}>
            <img src={p.url} alt={p.originalName} loading="lazy" className="h-20 w-20 rounded-md border border-line object-cover" />
          </a>
          {onRemove && (
            <button
              type="button"
              className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full border border-line-strong bg-surface text-[11px] leading-none text-fg hover:bg-hover"
              aria-label={`${p.originalName} 사진 삭제`}
              onClick={() => onRemove(p)}
            >
              ✕
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Observation record: confluency, morphology, optional real photo files and a note.
 * Creating one never changes the passage or the medium history.
 */
export function ObservationForm({
  line,
  culture,
  profiles,
  initialAt,
  initialLog,
  onSaved,
  onComplete,
  onCancel,
  onDiscard,
}: {
  line: CellLineDto;
  culture: CultureDto;
  profiles: ProfileDto[];
  initialAt?: string;
  initialLog?: LogDto;
  onSaved(): void;
  onComplete?(): void;
  onCancel?(): void;
  onDiscard?(): void;
}) {
  const toast = useToast();
  const [at, setAt] = useState(() => localInput(initialLog?.at ?? initialAt ?? Date.now()));
  const [confluency, setConfluency] = useState(initialLog?.confluencyPct == null ? '' : String(initialLog.confluencyPct));
  const [morphology, setMorphology] = useState(initialLog?.morphology ?? '');
  const [performer, setPerformer] = useState(initialLog?.extra['수행자'] ?? '');
  const [note, setNote] = useState(initialLog?.note ?? '');
  const [records, setRecords] = useState<Record<string, string>>({});
  const [stored, setStored] = useState<PhotoDto[]>(initialLog?.photos ?? []);
  const [added, setAdded] = useState<ObservationPhotoDraft[]>([]);
  const [busy, setBusy] = useState(false);
  const [savedLogId, setSavedLogId] = useState(initialLog?.id ?? null);
  const [savedProfile, setSavedProfile] = useState<ProfileDto | null>(null);
  const failed = useSyncExternalStore(subscribeObservationPhotos, () => failedObservationPhotos(savedLogId ?? ''));
  const pending = failed.length ? [...failed, ...added] : added;
  const { root, error, clearError, showError, focusError, validate } = useRecordError();
  const fields = { at, confluency, morphology, performer, note, records };
  const draft = useRecordDraft(fields, save, `${culture.label} · 관찰`, onDiscard, added.length > 0);
  const profile = savedLogId && !initialLog ? savedProfile : executionProfile(profiles, culture).profile;
  const totalPhotos = stored.length + pending.length;
  const failedCount = failed.length;

  function addFiles(files: FileList | null) {
    if (!files) return;
    const next: ObservationPhotoDraft[] = [];
    const problems: string[] = [];
    for (const file of Array.from(files)) {
      const problem = photoProblem(file, totalPhotos + next.length);
      if (problem) {
        problems.push(problem);
        continue;
      }
      next.push({ key: crypto.randomUUID(), file });
    }
    if (problems.length) showError(new Error(problems.join('\n')));
    else clearError();
    if (next.length) setAdded((list) => [...list, ...next]);
  }
  function removePending(key: string) {
    clearError();
    if (savedLogId && failed.some((photo) => photo.key === key)) {
      rememberObservationPhotos(savedLogId, failed.filter((photo) => photo.key !== key));
    } else {
      setAdded((list) => list.filter((photo) => photo.key !== key));
    }
  }
  async function removeStored(photo: PhotoDto) {
    if (!confirm('이 사진을 삭제할까요? 원본 파일도 앱 저장소에서 삭제됩니다.')) return;
    try {
      await api(`/api/photos/${photo.id}`, { method: 'DELETE' });
      setStored((list) => list.filter((p) => p.id !== photo.id));
      onSaved();
    } catch (e) {
      toast((e as Error).message, { tone: 'error' });
    }
  }
  async function save() {
    if (busy) return false;
    clearError();
    try {
      validate();
      setBusy(true);
      const result = await submitObservation({
        logId: savedLogId,
        bodyChanged: draft.changed,
        photos: pending,
        writeBody: async (id) => {
          const extra = Object.fromEntries(Object.entries(initialLog?.extra ?? {}).filter(([key]) => !RESERVED_EXTRA_KEYS.includes(key) && key !== '수행자'));
          if (performer.trim()) extra['수행자'] = performer.trim();
          const log = await api<LogDto>(id ? `/api/logs/${id}` : `/api/cultures/${culture.id}/logs`, {
            method: id ? 'PUT' : 'POST',
            json: {
              type: 'observation',
              at: isoFromInput(at),
              confluencyPct: confluency.trim() ? Number(confluency) : null,
              morphology: morphology.trim(),
              extra,
              note: initialLog ? note : composeOperationNote(note, profile, 'feed', records),
            },
          });
          return log.id;
        },
        bodySaved: (id) => {
          if (!savedLogId) setSavedProfile(profile);
          setSavedLogId(id);
          draft.markSaved();
        },
        upload: (id, file) => {
          const body = new FormData();
          body.set('file', file);
          return api<PhotoDto>(`/api/logs/${id}/photos`, { method: 'POST', body });
        },
      });
      rememberObservationPhotos(result.logId, result.failed);
      setAdded([]);
      if (result.uploaded.length) setStored((list) => [...list, ...result.uploaded]);
      if (!savedLogId || draft.changed || result.uploaded.length) onSaved();
      if (result.failed.length) {
        focusError();
        return false;
      }
      if (!initialLog) {
        const next = { at: localInput(), confluency: '', morphology: '', performer: '', note: '', records: {} };
        setConfluency(next.confluency);
        setMorphology(next.morphology);
        setPerformer(next.performer);
        setNote(next.note);
        setRecords(next.records);
        setStored([]);
        setAt(next.at);
        setSavedLogId(null);
        setSavedProfile(null);
        draft.markSaved(next);
        toast('관찰을 기록했습니다');
      }
      return true;
    } catch (e) {
      showError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }
  const saveLabel = failedCount
    ? (draft.changed ? '본문 변경 저장 · 사진 다시 올리기' : '사진 다시 올리기')
    : initialLog || draft.changed && savedLogId ? '수정 저장' : savedLogId && !added.length ? '완료' : '관찰 저장';
  return (
    <form
      ref={root}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void save().then((saved) => { if (saved) onComplete?.(); });
      }}
    >
      <RecordTarget name={`${culture.label}${savedLogId ? ` · ${(initialLog ? localInput(initialLog.at) : at).replace('T', ' ')}` : ''}`} />
      {(failedCount > 0 || savedLogId && !initialLog) && (
        <div data-observation-partial={failedCount || undefined} role="status" className={`mb-3 rounded-lg p-3 text-sm ${failedCount ? 'bg-warning-soft text-warning' : 'bg-sunken text-fg-muted'}`}>
          <strong>본문 저장됨{failedCount > 0 && ` · 사진 ${failedCount}장 실패`}</strong>
          {failedCount > 0 && <p className="mt-1 text-xs">실패한 사진만 다시 올립니다. 앱을 사용하는 동안 이 창을 닫아도 같은 기록에서 계속할 수 있습니다.</p>}
        </div>
      )}
      <fieldset disabled={busy} className="contents">
      <Field label="관찰 일시">
        <input required type="datetime-local" className={inputCls} value={at} onChange={(e) => setAt(e.target.value)} />
      </Field>
      <FieldRow>
        <Field label="덮임률 (%)">
          <input
            className={inputCls}
            type="number"
            min="0"
            max="100"
            step="any"
            value={confluency}
            onChange={(e) => setConfluency(e.target.value)}
          />
        </Field>
        <Field label="수행자 (선택)">
          <input className={inputCls} value={performer} onChange={(e) => setPerformer(e.target.value)} />
        </Field>
      </FieldRow>
      <Field label="세포 형태 (선택)" hint="예: 방추형, 둥글게 떠 있는 세포, 군집 형성 등 관찰한 그대로 적습니다.">
        <textarea className={inputCls} rows={2} maxLength={1000} value={morphology} onChange={(e) => setMorphology(e.target.value)} />
      </Field>
      <Field label={`사진 (선택 · PNG/JPEG · 파일당 ${PHOTO_MAX_BYTES / MB} MB 이하 · 최대 ${PHOTO_MAX_PER_LOG}장)`}>
        <input
          type="file"
          accept={ACCEPT}
          multiple
          className="block w-full text-[12.5px]"
          disabled={totalPhotos >= PHOTO_MAX_PER_LOG}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </Field>
      <PhotoStrip photos={stored} onRemove={(photo) => void removeStored(photo)} />
      {pending.length > 0 && (
        <ul className="mb-3 flex flex-wrap gap-2" aria-label="업로드 대기 사진">
          {pending.map((item) => (
            <li key={item.key} className="relative">
              <DraftThumbnail file={item.file} />
              <button
                type="button"
                className="absolute -right-1.5 -top-1.5 h-5 w-5 rounded-full border border-line-strong bg-surface text-[11px] leading-none hover:bg-hover"
                aria-label={`${item.file.name} 제외`}
                onClick={() => removePending(item.key)}
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
      <Field label="메모">
        <textarea name="observation-note" className={inputCls} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <p className="mb-3 text-xs text-fg-muted">관찰 기록은 passage 번호와 배지 교체일을 바꾸지 않습니다.</p>
      {!initialLog && (
        <PlanRecordSection profiles={profiles} culture={culture} profile={profile} stage="feed" lineId={line.id} records={records} onRecords={setRecords} />
      )}
      </fieldset>
      <FormError>{error ?? (failedCount ? failed.map((photo) => `${photo.file.name}: ${photo.error}`).join('\n') : null)}</FormError>
      <div className="record-form-actions">
        <RecordFooter busy={busy} onCancel={onCancel}>
          <button className={primaryBtnCls} disabled={busy}>{busy ? '저장 중…' : saveLabel}</button>
        </RecordFooter>
      </div>
    </form>
  );
}
