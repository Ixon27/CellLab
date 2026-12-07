import { nativeTheme, type BrowserWindow } from 'electron';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { glassRouteForUrl, IPC } from './protocol';
import type { GlassRect, GlassSlot } from './protocol';

type NativeRect = [x: number, y: number, width: number, height: number, radius: number];
export interface GlassAddon {
  isSupported(): boolean;
  setBackdrop(handle: Buffer, dark: boolean): boolean;
  setShapes(handle: Buffer, sidebar: NativeRect | null, toolbar: NativeRect | null, sections: NativeRect | null): boolean;
}

export interface GlassWindow {
  getEpoch(route: unknown): number | null;
  update(route: unknown, epoch: unknown, frames: unknown): boolean;
  refreshAppearance(): void;
}

export function loadGlass(path: string, log: (message: string) => void): GlassAddon | null {
  if (process.platform !== 'darwin' || !existsSync(path)) return null;
  try {
    const addon = createRequire(import.meta.url)(path) as GlassAddon;
    return addon.isSupported() ? addon : null;
  } catch (error) {
    log(`Native glass unavailable: ${String(error)}`);
    return null;
  }
}

// null means absent or outside the viewport; undefined identifies a malformed request.
function clampRect(value: unknown, zoom: number, windowWidth: number, windowHeight: number): NativeRect | null | undefined {
  if (value === null) return null;
  if (typeof value !== 'object') return undefined;
  const { x, y, width, height, radius } = value as GlassRect;
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height)
    || !Number.isFinite(radius) || width <= 0 || height <= 0 || radius < 0) return undefined;

  const left = Math.max(0, x * zoom);
  const top = Math.max(0, y * zoom);
  const clippedWidth = Math.min(windowWidth, (x + width) * zoom) - left;
  const clippedHeight = Math.min(windowHeight, (y + height) * zoom) - top;
  if (clippedWidth <= 0 || clippedHeight <= 0) return null;
  return [left, top, clippedWidth, clippedHeight, Math.min(radius * zoom, clippedWidth / 2, clippedHeight / 2)];
}

export function attachGlass(browser: BrowserWindow, addon: GlassAddon, origin: string): GlassWindow | null {
  if (!addon.setBackdrop(browser.getNativeWindowHandle(), nativeTheme.shouldUseDarkColors)) return null;
  const contents = browser.webContents;
  let backdropReady = true;
  let htmlFullscreen = false;
  let pendingNavigation = false;
  let committedRoute: string | null = null;
  let epoch = 0;

  function clear() {
    if (!browser.isDestroyed()) addon.setShapes(browser.getNativeWindowHandle(), null, null, null);
  }

  function invalidate() {
    epoch++;
    clear();
    if (!contents.isDestroyed()) contents.send(IPC.glassInvalidated, epoch);
  }

  function getEpoch(route: unknown) {
    // A renderer IPC can race with Chromium's navigation notifications. Require both views of
    // the route to agree and distinguish different visits to the same pathname and query.
    if (pendingNavigation || typeof route !== 'string' || route !== committedRoute
      || route !== glassRouteForUrl(contents.mainFrame.url, origin)) return null;
    return epoch;
  }

  browser.on('hide', invalidate);
  browser.on('show', invalidate);
  browser.on('minimize', invalidate);
  browser.on('restore', invalidate);
  browser.on('enter-full-screen', invalidate);
  browser.on('leave-full-screen', invalidate);
  contents.on('enter-html-full-screen', () => { htmlFullscreen = true; invalidate(); });
  contents.on('leave-html-full-screen', () => { htmlFullscreen = false; invalidate(); });
  contents.on('did-start-navigation', details => {
    if (!details.isMainFrame || details.isSameDocument || URL.parse(details.url)?.origin !== origin) return;
    pendingNavigation = true;
    invalidate();
  });
  contents.on('did-navigate', (_event, url) => {
    pendingNavigation = false;
    htmlFullscreen = false;
    committedRoute = glassRouteForUrl(url, origin);
    invalidate();
  });
  contents.on('did-navigate-in-page', (_event, url, isMainFrame) => {
    if (!isMainFrame) return;
    const route = glassRouteForUrl(url, origin);
    if (route === committedRoute) return;
    committedRoute = route;
    invalidate();
  });
  contents.on('did-stop-loading', () => {
    if (!pendingNavigation) return;
    // If a provisional load was cancelled, the surviving document can take ownership again.
    pendingNavigation = false;
    committedRoute = glassRouteForUrl(contents.mainFrame.url, origin);
    invalidate();
  });
  contents.on('render-process-gone', () => {
    pendingNavigation = false;
    committedRoute = null;
    htmlFullscreen = false;
    epoch++;
    clear();
  });

  return {
    getEpoch,
    update(route, requestEpoch, frames) {
      if (typeof requestEpoch !== 'number' || requestEpoch !== getEpoch(route)) return false;
      if (frames === null || typeof frames !== 'object' || !backdropReady || !browser.isVisible()
        || browser.isMinimized() || browser.isFullScreen() || htmlFullscreen
        || nativeTheme.prefersReducedTransparency || nativeTheme.shouldUseHighContrastColors || nativeTheme.inForcedColorsMode) {
        clear();
        return false;
      }
      const { sidebar, toolbar, sections } = frames as Record<GlassSlot, unknown>;
      // Browser page zoom converts CSS pixels to AppKit points; Retina scale is not page zoom.
      const zoom = contents.getZoomFactor();
      const [width, height] = browser.getContentSize();
      const nav = clampRect(sidebar, zoom, width, height);
      const tools = clampRect(toolbar, zoom, width, height);
      const tabs = clampRect(sections, zoom, width, height);
      if (nav === undefined || tools === undefined || tabs === undefined) {
        clear();
        return false;
      }
      return addon.setShapes(browser.getNativeWindowHandle(), nav, tools, tabs);
    },
    refreshAppearance() {
      backdropReady = addon.setBackdrop(browser.getNativeWindowHandle(), nativeTheme.shouldUseDarkColors);
      invalidate();
    },
  };
}
