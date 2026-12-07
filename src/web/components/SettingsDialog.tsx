import { Monitor, Moon, Sun } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { OS_NAME } from '../labels';
import { usePendingEdit } from '../state/edit-transition';
import { setThemePref, useThemePref, type ThemePref } from '../state/theme';
import type { Settings, SystemInfo } from '../types';
import { btnCls, Dialog, inputCls, primaryBtnCls } from './Dialog';
import { PathRow, SettingsRow, SettingsSection } from './SettingsRows';
import { ProviderConnections, type ProviderFocus } from './ProviderConnections';
import { useToast } from './Toast';

const THEMES: { id: ThemePref; label: string; Icon: typeof Sun }[] = [
  { id: 'system', label: '시스템', Icon: Monitor },
  { id: 'light', label: '밝게', Icon: Sun },
  { id: 'dark', label: '어둡게', Icon: Moon },
];

function ThemeSwitch() {
  const pref = useThemePref();
  return (
    <div role="radiogroup" aria-label="화면 모드" className="inline-flex rounded-lg bg-sunken p-0.5">
      {THEMES.map(({ id, label, Icon }) => (
        <button
          key={id}
          type="button"
          role="radio"
          aria-checked={pref === id}
          onClick={() => setThemePref(id)}
          className={`inline-flex h-7 items-center gap-1.5 rounded-md px-3 text-[12.5px] ${
            pref === id ? 'bg-surface text-fg shadow-sm' : 'text-fg-muted hover:text-fg'
          }`}
        >
          <Icon size={13} aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

export function SettingsDialog({ onClose, providerFocus }: { onClose(): void; providerFocus?: ProviderFocus }) {
  const [savedEmail, setSavedEmail] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const emailForm = useRef<HTMLFormElement>(null);
  const pending = useRef<Promise<boolean> | null>(null);
  const toast = useToast();

  const load = async () => {
    setLoadError(null);
    try {
      const [settings] = await Promise.all([api<Settings>('/api/settings'), api<SystemInfo>('/api/system').then(setSystem)]);
      setSavedEmail(settings.contactEmail);
      setEmail(settings.contactEmail);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '설정을 불러오지 못했습니다');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const dirty = savedEmail !== null && email.trim() !== savedEmail;
  const save = () => {
    if (pending.current) return pending.current;
    if (!dirty || !emailForm.current?.reportValidity()) return false;
    setSaving(true);
    setSaveError(null);
    const request = api<Settings>('/api/settings', {
      method: 'PUT',
      json: { contactEmail: email.trim() },
    }).then((settings) => {
      setSavedEmail(settings.contactEmail);
      setEmail(settings.contactEmail);
      toast('이메일을 저장했습니다');
      return true;
    }, (e: Error) => {
      setSaveError(e.message);
      return false;
    }).finally(() => {
      pending.current = null;
      setSaving(false);
    });
    pending.current = request;
    return request;
  };
  const guard = usePendingEdit({
    dirty,
    save,
    discard: () => {
      setEmail(savedEmail ?? '');
      setSaveError(null);
    },
    label: '연락처 이메일',
  });

  return (
    <Dialog
      title="설정"
      width={600}
      onClose={onClose}
      onRequestClose={guard}
      dismissible={!saving}
      footer={(close) => <button className={btnCls} disabled={saving} onClick={close}>닫기</button>}
    >
      <SettingsSection title="화면">
        <SettingsRow label="화면 모드" description={`선택 즉시 적용됩니다. 시스템은 ${OS_NAME} 설정을 따릅니다.`}>
          <ThemeSwitch />
        </SettingsRow>
      </SettingsSection>
      {loadError && (
        <div role="alert" className="my-3 text-[13px] text-danger">
          <p>{loadError}</p>
          <button className={`${btnCls} mt-2`} onClick={() => void load()}>
            다시 불러오기
          </button>
        </div>
      )}
      {savedEmail === null || !system ? (
        !loadError && <p role="status" className="mt-3 text-[13px] text-fg-muted">불러오는 중…</p>
      ) : (
        <>
          <SettingsSection title="외부 데이터 조회">
            <SettingsRow
              label="연락처 이메일"
              labelFor="settings-email"
              aside={<span className="rounded-full bg-sunken px-2 py-0.5 text-[11px] text-fg-dim">선택</span>}
              description="Cellosaurus·Europe PMC·분양처 페이지를 조회할 때 요청 헤더의 연락처로만 전달됩니다. 변경은 이메일 저장을 눌러야 적용됩니다."
            >
              <form ref={emailForm} onSubmit={(e) => { e.preventDefault(); void save(); }}>
                <div className="flex items-center gap-2">
                  <input
                    id="settings-email"
                    type="email"
                    className={inputCls}
                    placeholder="name@example.com"
                    value={email}
                    disabled={saving}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setSaveError(null);
                    }}
                  />
                  <button className={`${primaryBtnCls} shrink-0`} type="submit" disabled={!dirty || saving}>
                    {saving ? '저장 중…' : '이메일 저장'}
                  </button>
                </div>
                {saveError && <p className="mt-2 text-[12px] text-danger" role="alert">이메일을 저장하지 못했습니다. {saveError}</p>}
              </form>
            </SettingsRow>
          </SettingsSection>
        </>
      )}
      {(system || window.cellLabDesktop || providerFocus) && (
        <div className="mt-6"><ProviderConnections desktop={system?.desktop ?? !!window.cellLabDesktop} focus={providerFocus} /></div>
      )}
      {system && (
        <SettingsSection title="저장 위치">
          <PathRow label="실험 데이터" path={system.dataDir} home={system.home} target="data" />
          <PathRow label="첨부 파일" path={system.filesPath} home={system.home} target="files" />
        </SettingsSection>
      )}
    </Dialog>
  );
}
