import { createContext, useCallback, useContext, useLayoutEffect, useRef, type ReactNode } from 'react';
import { useSearch } from 'wouter/use-browser-location';
import { GLASS_SLOTS, isGlassPath } from '../../desktop/protocol';
import type { GlassBridge, GlassFrames, GlassRect, GlassSlot } from '../../desktop/protocol';

type Regions = Record<GlassSlot, HTMLElement | null>;
type Register = (slot: GlassSlot, element: HTMLElement | null) => void;
interface GlassObserver {
  refreshRegions(): void;
  stop(): void;
}

const GlassRegions = createContext<Register | null>(null);

export function useGlassRegion(slot: GlassSlot) {
  const register = useContext(GlassRegions);
  return useCallback((element: HTMLElement | null) => { register?.(slot, element); }, [register, slot]);
}

function measure(element: HTMLElement | null): GlassRect | null {
  if (!element?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
  const { x, y, width, height } = element.getBoundingClientRect();
  if (width <= 0 || height <= 0 || x >= window.innerWidth || y >= window.innerHeight
    || x + width <= 0 || y + height <= 0) return null;
  const token = getComputedStyle(element).borderTopLeftRadius.split(' ', 1)[0];
  const radius = parseFloat(token) || 0;
  return { x, y, width, height, radius: token.endsWith('%') ? radius * Math.min(width, height) / 100 : radius };
}

function sameRect(a: GlassRect | null, b: GlassRect | null) {
  return a === b || (!!a && !!b && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height && a.radius === b.radius);
}

export function observeGlassRegions(glass: GlassBridge, route: string, regions: Regions): GlassObserver {
  const root = document.documentElement;
  const appearance = matchMedia('(prefers-reduced-transparency: no-preference) and (prefers-contrast: no-preference) and (forced-colors: none)');
  const resize = new ResizeObserver(schedule);
  const layout = new MutationObserver(schedule);
  let resolution: MediaQueryList | undefined;
  let frame = 0;
  let revision = 0;
  let epoch: number | null = null;
  let lastFrames: GlassFrames | null | undefined;
  let lastPixelRatio = 0;
  let running = true;
  let pageHidden = false;
  let registrationsChanged = true;

  function canShow() {
    // On macOS Chromium's Page Visibility also covers window occlusion.
    return appearance.matches && !pageHidden && !document.hidden && !document.fullscreenElement
      && window.location.pathname + window.location.search === route;
  }

  function send(frames: GlassFrames | null) {
    if (epoch === null) return;
    const last = lastFrames;
    const pixelRatio = window.devicePixelRatio;
    if (frames === null ? last === null : (last && pixelRatio === lastPixelRatio
      && GLASS_SLOTS.every(slot => sameRect(last[slot], frames[slot])))) return;
    lastFrames = frames;
    lastPixelRatio = pixelRatio;
    const request = ++revision;
    delete root.dataset.nativeGlass;
    void glass.setFrames(route, epoch, frames).then(installed => {
      if (running && request === revision && frames && installed && canShow()) root.dataset.nativeGlass = 'true';
    }, () => { /* Without a receipt the renderer remains opaque. */ });
  }

  function update() {
    frame = 0;
    if (!canShow()) { send(null); return; }
    if (registrationsChanged) {
      registrationsChanged = false;
      resize.disconnect();
      layout.disconnect();
      const targets = new Set<HTMLElement>();
      for (const slot of GLASS_SLOTS) {
        for (let element = regions[slot]; element && !targets.has(element); element = element.parentElement) targets.add(element);
      }
      // Only fixed regions and layout ancestors; never watch scrolling content or a DOM subtree.
      for (const element of targets) {
        resize.observe(element, { box: 'border-box' });
        layout.observe(element, { attributeFilter: ['class', 'style', 'hidden', 'data-sidebar', 'data-theme'] });
      }
    }
    const sidebar = measure(regions.sidebar);
    const toolbar = measure(regions.toolbar);
    const sections = measure(regions.sections);
    send(sidebar || toolbar || sections ? { sidebar, toolbar, sections } : null);
  }

  function schedule() {
    if (running && epoch !== null && !frame) frame = requestAnimationFrame(update);
  }

  function syncAvailability() {
    if (canShow()) schedule();
    else {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      delete root.dataset.nativeGlass;
      send(null);
    }
  }

  function onPageHide() {
    pageHidden = true;
    syncAvailability();
  }

  function onPageShow() {
    pageHidden = false;
    syncAvailability();
  }

  function watchResolution() {
    resolution?.removeEventListener('change', watchResolution);
    resolution = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    resolution.addEventListener('change', watchResolution);
    schedule();
  }

  function syncEpoch(next: number) {
    if (!running || (epoch !== null && next <= epoch)) return;
    epoch = next;
    revision++;
    lastFrames = undefined;
    delete root.dataset.nativeGlass;
    syncAvailability();
  }

  const unsubscribe = glass.onInvalidated(syncEpoch);
  void glass.getEpoch(route).then(next => { if (next !== null) syncEpoch(next); }, () => {});
  window.addEventListener('resize', schedule);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  document.addEventListener('visibilitychange', syncAvailability);
  document.addEventListener('fullscreenchange', syncAvailability);
  appearance.addEventListener('change', syncAvailability);
  watchResolution();

  return {
    refreshRegions() {
      registrationsChanged = true;
      revision++;
      lastFrames = undefined;
      delete root.dataset.nativeGlass;
      schedule();
    },
    stop() {
      running = false;
      if (frame) cancelAnimationFrame(frame);
      resize.disconnect();
      layout.disconnect();
      unsubscribe();
      window.removeEventListener('resize', schedule);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      document.removeEventListener('visibilitychange', syncAvailability);
      document.removeEventListener('fullscreenchange', syncAvailability);
      appearance.removeEventListener('change', syncAvailability);
      resolution?.removeEventListener('change', watchResolution);
      delete root.dataset.nativeGlass;
      if (epoch !== null && lastFrames !== null) void glass.setFrames(route, epoch, null).catch(() => {});
    },
  };
}

export function GlassProvider({ pathname, children }: { pathname: string; children: ReactNode }) {
  const regions = useRef<Regions>({ sidebar: null, toolbar: null, sections: null });
  const observer = useRef<GlassObserver | null>(null);
  const register = useCallback<Register>((slot, element) => {
    if (regions.current[slot] === element) return;
    regions.current[slot] = element;
    observer.current?.refreshRegions();
  }, []);
  const glass = window.cellLabDesktop?.nativeGlass;
  return (
    <GlassRegions.Provider value={register}>
      {children}
      {glass && isGlassPath(pathname) && <GlassOwner glass={glass} pathname={pathname} regions={regions} observer={observer} />}
    </GlassRegions.Provider>
  );
}

function GlassOwner({ glass, pathname, regions, observer }: {
  glass: GlassBridge;
  pathname: string;
  regions: { readonly current: Regions };
  observer: { current: GlassObserver | null };
}) {
  const search = useSearch();
  const route = pathname + search;
  useLayoutEffect(() => {
    const owner = observeGlassRegions(glass, route, regions.current);
    observer.current = owner;
    return () => {
      observer.current = null;
      owner.stop();
    };
  }, [glass, route, regions, observer]);
  return null;
}
