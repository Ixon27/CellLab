import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Dialog, Field, btnCls, inputCls, primaryBtnCls } from './Dialog';
import { useToast } from './Toast';

function localToday() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

export function ExperimentCreateDialog({
  title: dialogTitle,
  titlePrefix,
  onClose,
  onCreate,
  children,
}: {
  title: string;
  titlePrefix: string;
  onClose(): void;
  onCreate(metadata: { title: string; performedAt: string }): Promise<void>;
  children?: ReactNode;
}) {
  const [date, setDate] = useState(localToday);
  const [title, setTitle] = useState(() => `${titlePrefix} ${date}`);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const formId = useId();
  const toast = useToast();
  const trimmedTitle = title.trim();
  const valid = trimmedTitle.length > 0 && trimmedTitle.length <= 200 && date.length === 10;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current || !valid) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await onCreate({ title: trimmedTitle, performedAt: date });
    } catch (e) {
      toast(e instanceof Error ? e.message : '생성에 실패했습니다', { tone: 'error' });
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <Dialog
      title={dialogTitle}
      onClose={onClose}
      dismissible={!busy}
      footer={(close) => (
        <>
          <button type="button" className={btnCls} disabled={busy} onClick={close}>
            취소
          </button>
          <button type="submit" form={formId} className={primaryBtnCls} disabled={busy || !valid}>
            만들기
          </button>
        </>
      )}
    >
      <form id={formId} onSubmit={submit}>
        <fieldset className="min-w-0" disabled={busy}>
          <Field label="제목">
            <input autoFocus required maxLength={200} className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} />
          </Field>
          <Field label="실험일">
            <input
              type="date"
              required
              min="0001-01-01"
              max="9999-12-31"
              className={`${inputCls} w-40`}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </Field>
          {children}
        </fieldset>
      </form>
    </Dialog>
  );
}
