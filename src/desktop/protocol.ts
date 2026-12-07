export interface DesktopInfo {
  version: string;
  dataDir: string;
  filesDir: string;
  logDir: string;
}

/** Top-left coordinates and a uniform corner radius in renderer CSS pixels. */
export interface GlassRect {
  x: number;
  y: number;
  width: number;
  height: number;
  radius: number;
}

export const GLASS_SLOTS = ['sidebar', 'toolbar', 'sections'] as const;
export type GlassSlot = typeof GLASS_SLOTS[number];
export type GlassFrames = Record<GlassSlot, GlassRect | null>;

export interface GlassBridge {
  getEpoch(route: string): Promise<number | null>;
  /** True only when AppKit reports that at least one native shape is installed. */
  setFrames(route: string, epoch: number, frames: GlassFrames | null): Promise<boolean>;
  onInvalidated(handler: (epoch: number) => void): () => void;
}

export function isGlassPath(pathname: string): boolean {
  return pathname === '/' || /^\/(?:catalog|lab-products|(?:cells|bradford|protocols|western)(?:\/[\w-]+)?)\/?$/i.test(pathname);
}

/** Query-only navigation can replace a slot; hash changes cannot change the app route. */
export function glassRouteForUrl(value: string, origin: string): string | null {
  const url = URL.parse(value);
  return url && url.origin === origin && !url.username && !url.password && isGlassPath(url.pathname)
    ? url.pathname + url.search : null;
}

export const GLASS_PRELOAD_FLAG = '--cell-lab-native-glass';

export const IPC = {
  getInfo: 'cell-lab:get-info',
  getTheme: 'cell-lab:get-theme',
  glassEpoch: 'cell-lab:glass-epoch',
  glassFrames: 'cell-lab:glass-frames',
  glassInvalidated: 'cell-lab:glass-invalidated',
  openSettings: 'cell-lab:open-settings',
  reveal: 'cell-lab:reveal',
  setTheme: 'cell-lab:set-theme',
} as const;

/** What the backend may ask the Electron main process to do; main owns the system browser. */
export type BridgeOp = { op: 'openExternal'; url: string };
export type BridgeRequest = { type: 'bridge'; id: number } & BridgeOp;
export type BridgeResult = { type: 'bridgeResult'; id: number; ok: boolean; value?: string | null; error?: string };

export type ParentMessage = { type: 'shutdown' } | { type: 'start'; token: string } | BridgeResult;
export type BackendMessage = { type: 'ready'; port: number } | { type: 'fatal'; message: string } | BridgeRequest;

const isBridgeId = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

export type ParsedBridgeRequest = { ok: true; request: BridgeRequest } | { ok: false; id: number | null; error: string };

/** Validates an untrusted `bridge` message; `id` is kept when present so the caller can still answer. */
export function parseBridgeRequest(message: unknown): ParsedBridgeRequest {
  const m = (typeof message === 'object' && message !== null ? message : {}) as Record<string, unknown>;
  const id = isBridgeId(m.id) ? m.id : null;
  if (m.type !== 'bridge' || id === null) return { ok: false, id, error: '잘못된 데스크톱 요청입니다' };
  switch (m.op) {
    case 'openExternal':
      if (typeof m.url === 'string') return { ok: true, request: { type: 'bridge', id, op: 'openExternal', url: m.url } };
      break;
    default:
      return { ok: false, id, error: '알 수 없는 데스크톱 요청입니다' };
  }
  return { ok: false, id, error: '잘못된 데스크톱 요청입니다' };
}
