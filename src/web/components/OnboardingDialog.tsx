import { useEffect, useState } from 'react';
import { api } from '../api';
import { THIS_COMPUTER } from '../labels';
import type { Settings, SystemInfo } from '../types';
import { btnCls, Dialog, primaryBtnCls } from './Dialog';
import { PathRow, SettingsSection } from './SettingsRows';
import { useToast } from './Toast';

export function OnboardingDialog({ onDone }: { onDone(): void }) {
  const [system, setSystem] = useState<SystemInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const toast = useToast();

  const load = async () => {
    setLoading(true);
    setLoadError(false);
    try {
      setSystem(await api<SystemInfo>('/api/system'));
    } catch {
      setLoadError(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const finish = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError(null);
    try {
      await api<Settings>('/api/settings', {
        method: 'PUT',
        json: { onboardingDone: true },
      });
      toast('준비가 끝났습니다');
      onDone();
    } catch (e) {
      setSaveError(e instanceof Error ? e.message : '초기 설정을 저장하지 못했습니다');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      title="CellLab 시작하기"
      width={560}
      dismissible={!saving}
      onClose={onDone}
      footer={
        <button className={primaryBtnCls} disabled={saving} onClick={() => void finish()}>
          {saving ? '저장 중…' : '시작하기'}
        </button>
      }
    >
      <p className="mb-5 text-[13.5px] leading-relaxed text-fg">
        실험 기록은 {THIS_COMPUTER}에만 저장됩니다. AI를 연결하지 않고 바로 시작할 수 있습니다.
      </p>
      {saveError && <p role="alert" className="mb-3 text-[13px] text-danger">{saveError}</p>}
      {loading && <p role="status" className="mb-3 text-[13px] text-fg-muted">저장 위치를 확인하는 중…</p>}
      {loadError && (
        <div role="alert" className="mb-3 text-[13px] text-danger">
          <p>저장 위치를 확인하지 못했습니다. 지금 시작하고 설정에서 다시 확인할 수 있습니다.</p>
          <button className={`${btnCls} mt-2`} onClick={() => void load()}>다시 확인</button>
        </div>
      )}
      {system && (
        <SettingsSection title="저장 위치">
          <PathRow label="실험 데이터" path={system.dataDir} home={system.home} target="data" />
        </SettingsSection>
      )}
      <details className="mt-5 rounded-xl border border-line bg-surface px-4 py-3">
        <summary className="cursor-pointer text-[13px] font-medium text-fg">AI 연결 (선택)</summary>
        <p className="mt-2 text-[12px] leading-relaxed text-fg-muted">AI 없이 기록할 수 있습니다. 문헌·분양처 조건 추출이 필요하면 시작한 뒤 설정에서 AI를 연결하세요.</p>
      </details>
    </Dialog>
  );
}
