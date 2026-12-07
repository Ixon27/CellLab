import { EventEmitter } from 'node:events';
import type { BrowserWindow } from 'electron';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { attachGlass, type GlassAddon } from '../src/desktop/cellGlass';
import { glassRouteForUrl, IPC, type GlassBridge, type GlassFrames } from '../src/desktop/protocol';
import { observeGlassRegions } from '../src/web/state/glass';

const theme = vi.hoisted(() => ({
  shouldUseDarkColors: false,
  prefersReducedTransparency: false,
  shouldUseHighContrastColors: false,
  inForcedColorsMode: false,
}));
vi.mock('electron', () => ({ nativeTheme: theme }));

const origin = 'http://127.0.0.1:8123';
const pathname = '/cells/line-id/';
const search = '?tab=overview&node=a%2Fb';
const route = pathname + search;
const sidebar = { x: -10, y: 4, width: 30, height: 24, radius: 18 };
const toolbar = { x: 60, y: 4, width: 65, height: 20, radius: 10 };
const sections = { x: 14, y: 44, width: 36, height: 30, radius: 15 };
const frames = { sidebar, toolbar, sections };

describe('AppKit glass ownership', () => {
  function setup() {
    const handle = Buffer.alloc(8);
    const contents = Object.assign(new EventEmitter(), {
      mainFrame: { url: origin + route },
      getZoomFactor: () => 2,
      isDestroyed: () => false,
      send: vi.fn(),
    });
    const browser = Object.assign(new EventEmitter(), {
      webContents: contents,
      getNativeWindowHandle: () => handle,
      getContentSize: () => [200, 100],
      isDestroyed: () => false,
      isVisible: vi.fn(() => true),
      isMinimized: vi.fn(() => false),
      isFullScreen: vi.fn(() => false),
    });
    const addon = {
      isSupported: () => true,
      setBackdrop: vi.fn(() => true),
      setShapes: vi.fn<GlassAddon['setShapes']>((_handle, nav, tools, tabs) => !!(nav || tools || tabs)),
    };
    const glass = attachGlass(browser as unknown as BrowserWindow, addon, origin)!;
    contents.emit('did-navigate', {}, contents.mainFrame.url);
    const epoch = glass.getEpoch(route);
    addon.setShapes.mockClear();
    return { glass, epoch, contents, browser, addon, handle };
  }

  it('admits only CellLab routes on the original origin', () => {
    for (const path of ['/', '/catalog/', '/lab-products', '/cells', route, '/BrAdFoRd/', '/bradford/id', '/protocols', '/protocols/example/', '/western', '/western/run_42/']) {
      expect(glassRouteForUrl(origin + path, origin)).toBe(path);
    }
    for (const url of [
      origin + '//', origin + '/arbitrary', origin + '/api/cell-lines', origin + '/assets/index.js',
      origin + '/cells/line/extra', origin + '/catalog/item', origin + '/lab-products/item',
      origin + '/cells/id%2Fextra', origin + '/cells/%', 'http://127.0.0.1:9421' + route,
      'https://127.0.0.1:8123' + route, 'http://127.0.0.1:8123@example.test' + route,
      'http://user@127.0.0.1:8123' + route,
    ]) {
      expect(glassRouteForUrl(url, origin)).toBeNull();
    }
  });

  it('clips all three positional slots in AppKit points and uses the native receipt', () => {
    const { glass, epoch, addon, handle } = setup();
    expect(glass.update(route, epoch, frames)).toBe(true);
    expect(addon.setShapes).toHaveBeenLastCalledWith(handle, [0, 8, 40, 48, 20], [120, 8, 80, 40, 20], [28, 88, 72, 12, 6]);
    expect(glass.update(route, epoch, { ...frames, sections: { ...sections, y: 70 } })).toBe(true);
    expect(addon.setShapes.mock.lastCall?.[3]).toBeNull();
    addon.setShapes.mockReturnValueOnce(false);
    expect(glass.update(route, epoch, frames)).toBe(false);
    expect(glass.update(route, epoch, { ...frames, sections: { ...sections, radius: NaN } })).toBe(false);
    expect(addon.setShapes).toHaveBeenLastCalledWith(handle, null, null, null);
  });

  it('refuses uncommitted geometry and stale requests after query navigation, even on return to the same URL', () => {
    const { glass, epoch, addon, contents, handle } = setup();
    expect(glass.update(route, epoch, frames)).toBe(true);
    const other = pathname + '?tab=protocols';
    contents.mainFrame.url = origin + other;
    expect(glass.update(route, epoch, frames)).toBe(false);
    expect(glass.getEpoch(other)).toBeNull();
    contents.emit('did-navigate-in-page', {}, contents.mainFrame.url, true);
    const otherEpoch = glass.getEpoch(other);
    expect(contents.send).toHaveBeenLastCalledWith(IPC.glassInvalidated, otherEpoch);
    expect(addon.setShapes).toHaveBeenLastCalledWith(handle, null, null, null);
    expect(glass.update(other, otherEpoch, frames)).toBe(true);
    contents.mainFrame.url += '#heading';
    contents.emit('did-navigate-in-page', {}, contents.mainFrame.url, true);
    expect(glass.getEpoch(other)).toBe(otherEpoch);

    contents.mainFrame.url = origin + route;
    contents.emit('did-navigate-in-page', {}, contents.mainFrame.url, true);
    const currentEpoch = glass.getEpoch(route);
    expect(currentEpoch).not.toBe(epoch);
    expect(glass.update(route, epoch, frames)).toBe(false);
    expect(glass.update(route, currentEpoch, frames)).toBe(true);
    expect(glass.update(route, epoch, null)).toBe(false);
    expect(addon.setShapes.mock.lastCall?.[3]).toEqual([28, 88, 72, 12, 6]);

    contents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false, url: origin + '/api/settings' });
    expect(glass.update(route, currentEpoch, frames)).toBe(false);
    expect(addon.setShapes).toHaveBeenLastCalledWith(handle, null, null, null);
    contents.mainFrame.url = origin + '/api/settings';
    contents.emit('did-navigate', {}, contents.mainFrame.url);
    expect(glass.getEpoch('/api/settings')).toBeNull();
  });

  it.each(['prefersReducedTransparency', 'shouldUseHighContrastColors', 'inForcedColorsMode'] as const)(
    'clears shapes and refuses geometry when %s is active', key => {
      const { glass, epoch, addon, handle } = setup();
      expect(glass.update(route, epoch, frames)).toBe(true);
      theme[key] = true;
      try {
        glass.refreshAppearance();
        expect(addon.setShapes).toHaveBeenLastCalledWith(handle, null, null, null);
        expect(glass.update(route, glass.getEpoch(route), frames)).toBe(false);
      } finally {
        theme[key] = false;
      }
    },
  );

  it('clears visible geometry on hide, minimize, and fullscreen and requires current geometry after restore', () => {
    const { glass, epoch, addon, browser, contents, handle } = setup();
    expect(glass.update(route, epoch, frames)).toBe(true);
    browser.isVisible.mockReturnValue(false);
    browser.emit('hide');
    expect(addon.setShapes).toHaveBeenLastCalledWith(handle, null, null, null);
    expect(glass.update(route, glass.getEpoch(route), frames)).toBe(false);
    browser.isVisible.mockReturnValue(true);
    browser.emit('show');
    expect(glass.update(route, epoch, frames)).toBe(false);
    expect(glass.update(route, glass.getEpoch(route), frames)).toBe(true);
    browser.isMinimized.mockReturnValue(true);
    browser.emit('minimize');
    expect(addon.setShapes).toHaveBeenLastCalledWith(handle, null, null, null);
    expect(glass.update(route, glass.getEpoch(route), frames)).toBe(false);
    browser.isMinimized.mockReturnValue(false);
    browser.emit('restore');
    expect(glass.update(route, glass.getEpoch(route), frames)).toBe(true);
    browser.isFullScreen.mockReturnValue(true);
    browser.emit('enter-full-screen');
    expect(addon.setShapes).toHaveBeenLastCalledWith(handle, null, null, null);
    expect(glass.update(route, glass.getEpoch(route), frames)).toBe(false);
    browser.isFullScreen.mockReturnValue(false);
    browser.emit('leave-full-screen');
    expect(glass.update(route, glass.getEpoch(route), frames)).toBe(true);
    contents.emit('enter-html-full-screen');
    expect(addon.setShapes).toHaveBeenLastCalledWith(handle, null, null, null);
    expect(glass.update(route, glass.getEpoch(route), frames)).toBe(false);
  });
});

describe('renderer glass owner', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  function setup() {
    const root = { dataset: {} as DOMStringMap, parentElement: null };
    const group = { parentElement: root };
    const document = Object.assign(new EventTarget(), { documentElement: root, hidden: false, fullscreenElement: null });
    const window = Object.assign(new EventTarget(), { location: { pathname, search }, devicePixelRatio: 1, innerWidth: 1000, innerHeight: 800 });
    const preference = Object.assign(new EventTarget(), { matches: true });
    const resolution = new EventTarget();
    const element = (rect: typeof sidebar) => ({
      parentElement: group,
      checkVisibility: vi.fn(() => true),
      getBoundingClientRect: vi.fn(() => rect),
    });
    const nav = element(sidebar);
    const tools = element(toolbar);
    const tabs = element(sections);
    const regions = {
      sidebar: nav as unknown as HTMLElement,
      toolbar: tools as unknown as HTMLElement,
      sections: null as HTMLElement | null,
    };
    let layout!: () => void;
    class Resize {
      observe() {}
      disconnect() {}
    }
    class Layout {
      constructor(callback: () => void) { layout = callback; }
      observe() {}
      disconnect() {}
    }
    const pending = new Map<number, () => void>();
    let frameId = 0;
    vi.stubGlobal('requestAnimationFrame', (cb: () => void) => {
      pending.set(++frameId, cb);
      return frameId;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => pending.delete(id));
    vi.stubGlobal('ResizeObserver', Resize);
    vi.stubGlobal('MutationObserver', Layout);
    vi.stubGlobal('window', window);
    vi.stubGlobal('document', document);
    vi.stubGlobal('matchMedia', (query: string) => query.startsWith('(resolution:') ? resolution : preference);
    vi.stubGlobal('getComputedStyle', (node: unknown) => ({ borderTopLeftRadius: node === tabs ? '50%' : `${node === nav ? sidebar.radius : toolbar.radius}px` }));
    const setFrames = vi.fn<GlassBridge['setFrames']>((_route, _epoch, shape) => Promise.resolve(!!shape));
    let invalidated: ((epoch: number) => void) | undefined;
    const owner = observeGlassRegions({
      setFrames,
      getEpoch: async () => 1,
      onInvalidated(handler) {
        invalidated = handler;
        return () => { invalidated = undefined; };
      },
    }, route, regions);
    return {
      owner, nav, tools, tabs, window, document, root, preference, resolution, regions, setFrames,
      layout: () => layout(),
      invalidate: (epoch: number) => invalidated?.(epoch),
      async paint() {
        await Promise.resolve();
        const callbacks = Array.from(pending.values());
        pending.clear();
        for (const callback of callbacks) callback();
        await Promise.resolve();
      },
    };
  }

  it('measures registration, movement and removal of the section row without following document scroll', async () => {
    const { owner, tabs, nav, tools, regions, window, document, resolution, setFrames, paint, layout } = setup();
    await paint();
    expect(setFrames).toHaveBeenLastCalledWith(route, 1, { sidebar, toolbar, sections: null });
    regions.sections = tabs as unknown as HTMLElement;
    owner.refreshRegions();
    await paint();
    expect(setFrames).toHaveBeenLastCalledWith(route, 1, frames);
    const movedToolbar = { ...toolbar, x: 70 };
    tools.getBoundingClientRect.mockReturnValue(movedToolbar);
    layout();
    await paint();
    expect(setFrames).toHaveBeenLastCalledWith(route, 1, { ...frames, toolbar: movedToolbar });
    tools.getBoundingClientRect.mockClear();
    document.dispatchEvent(new Event('scroll'));
    await paint();
    expect(tools.getBoundingClientRect).not.toHaveBeenCalled();
    nav.checkVisibility.mockReturnValue(false);
    regions.sections = null;
    owner.refreshRegions();
    await paint();
    const toolbarOnly: GlassFrames = { sidebar: null, toolbar: movedToolbar, sections: null };
    expect(setFrames).toHaveBeenLastCalledWith(route, 1, toolbarOnly);
    setFrames.mockClear();
    window.devicePixelRatio = 2;
    resolution.dispatchEvent(new Event('change'));
    await paint();
    expect(setFrames).toHaveBeenLastCalledWith(route, 1, toolbarOnly);
    owner.stop();
  });

  it('never opens the alpha path for a stale positive receipt after a newer rejection', async () => {
    const { owner, root, setFrames, tools, layout, paint, invalidate } = setup();
    const old = Promise.withResolvers<boolean>();
    setFrames.mockReturnValueOnce(old.promise);
    await paint();
    expect(root.dataset.nativeGlass).toBeUndefined();
    tools.getBoundingClientRect.mockReturnValue({ ...toolbar, x: 90 });
    setFrames.mockResolvedValueOnce(false);
    layout();
    await paint();
    old.resolve(true);
    await Promise.resolve();
    expect(root.dataset.nativeGlass).toBeUndefined();
    invalidate(2);
    await paint();
    expect(setFrames).toHaveBeenLastCalledWith(route, 2, { sidebar, toolbar: { ...toolbar, x: 90 }, sections: null });
    expect(root.dataset.nativeGlass).toBe('true');
    invalidate(3);
    expect(root.dataset.nativeGlass).toBeUndefined();
    owner.stop();
  });

  it('clears immediately when effects are disabled or occluded, ignoring pending success', async () => {
    const { owner, root, preference, document, setFrames, paint } = setup();
    const old = Promise.withResolvers<boolean>();
    setFrames.mockReturnValueOnce(old.promise);
    await paint();
    preference.matches = false;
    preference.dispatchEvent(new Event('change'));
    expect(setFrames).toHaveBeenLastCalledWith(route, 1, null);
    old.resolve(true);
    await Promise.resolve();
    expect(root.dataset.nativeGlass).toBeUndefined();
    preference.matches = true;
    preference.dispatchEvent(new Event('change'));
    await paint();
    expect(root.dataset.nativeGlass).toBe('true');
    document.hidden = true;
    document.dispatchEvent(new Event('visibilitychange'));
    expect(root.dataset.nativeGlass).toBeUndefined();
    expect(setFrames).toHaveBeenLastCalledWith(route, 1, null);
    owner.stop();
  });

  it('does not apply a geometry receipt after query-only navigation', async () => {
    const { owner, root, window, setFrames, paint } = setup();
    const old = Promise.withResolvers<boolean>();
    setFrames.mockReturnValueOnce(old.promise);
    await paint();
    window.location.search = '?tab=protocols';
    old.resolve(true);
    await Promise.resolve();
    expect(root.dataset.nativeGlass).toBeUndefined();
    owner.stop();
    expect(setFrames).toHaveBeenLastCalledWith(route, 1, null);
  });
});
