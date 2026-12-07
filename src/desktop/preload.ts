import { contextBridge, ipcRenderer } from 'electron';
import type { IpcRendererEvent } from 'electron';
import { GLASS_PRELOAD_FLAG, IPC } from './protocol';
import type { DesktopInfo, GlassBridge, GlassFrames } from './protocol';

contextBridge.exposeInMainWorld('cellLabDesktop', Object.freeze({
  platform: process.platform,
  getInfo: (): Promise<DesktopInfo> => ipcRenderer.invoke(IPC.getInfo),
  reveal: (target: 'data' | 'files'): Promise<void> => ipcRenderer.invoke(IPC.reveal, target),
  getTheme: (): Promise<'system' | 'light' | 'dark'> => ipcRenderer.invoke(IPC.getTheme),
  setTheme: (pref: 'system' | 'light' | 'dark'): Promise<void> => ipcRenderer.invoke(IPC.setTheme, pref),
  ...(process.isMainFrame && process.platform === 'darwin' && process.argv.includes(GLASS_PRELOAD_FLAG) ? {
    nativeGlass: Object.freeze({
      getEpoch: (route: string): Promise<number | null> => ipcRenderer.invoke(IPC.glassEpoch, route),
      setFrames: (route: string, epoch: number, frames: GlassFrames | null): Promise<boolean> =>
        ipcRenderer.invoke(IPC.glassFrames, route, epoch, frames),
      onInvalidated(handler: (epoch: number) => void) {
        if (typeof handler !== 'function') throw new TypeError('유리 효과 핸들러는 함수여야 합니다.');
        const listener = (_event: IpcRendererEvent, epoch: number) => handler(epoch);
        ipcRenderer.on(IPC.glassInvalidated, listener);
        return () => { ipcRenderer.removeListener(IPC.glassInvalidated, listener); };
      },
    } satisfies GlassBridge),
  } : {}),
  onOpenSettings(handler: () => void) {
    if (typeof handler !== 'function') throw new TypeError('설정 핸들러는 함수여야 합니다.');
    const listener = () => handler();
    ipcRenderer.on(IPC.openSettings, listener);
    return () => { ipcRenderer.removeListener(IPC.openSettings, listener); };
  },
}));
