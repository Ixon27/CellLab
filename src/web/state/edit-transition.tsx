import { flushSync } from 'react-dom';
import { useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { btnCls, dangerBtnCls, Dialog, primaryBtnCls } from '../components/Dialog';
import { createEditTransitions, type PendingEdit } from './edit-transition-model';

type Transition = Parameters<Parameters<typeof createEditTransitions>[0]>[0];
let snapshot: Transition = null;
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };
const getSnapshot = () => snapshot;
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
const transitions = createEditTransitions(next => {
  const closing = !!snapshot && !next;
  snapshot = next;
  // Release the modal stack before calling a guarded Dialog.close continuation.
  if (closing) flushSync(notify);
  else notify();
});

function beforeUnload(event: BeforeUnloadEvent) {
  if (!transitions.hasDirty()) return;
  event.preventDefault();
  event.returnValue = '';
}

function syncBeforeUnload() {
  if (transitions.hasDirty()) window.addEventListener('beforeunload', beforeUnload);
  else window.removeEventListener('beforeunload', beforeUnload);
}

/** Guard actions that affect only this draft, such as closing a nested editor. */
export function usePendingEdit(edit: PendingEdit): (action: () => void) => void {
  const draft = useRef(edit);
  useLayoutEffect(() => {
    const unregister = transitions.register(draft);
    return () => { unregister(); syncBeforeUnload(); };
  }, []);
  useLayoutEffect(() => {
    draft.current = edit;
    syncBeforeUnload();
  });
  return useCallback((action: () => void) => transitions.request(action, draft), []);
}

/** Guard a route or document transition across all current drafts. */
export function requestEditTransition(action: () => void): void {
  transitions.request(action);
}

function sameView(left: Pick<URL, 'pathname' | 'search'>, right: Pick<URL, 'pathname' | 'search'>): boolean {
  return left.pathname === right.pathname && left.search === right.search;
}

function watchLinks() {
  let replaying: HTMLAnchorElement | null = null;
  const click = (event: MouseEvent) => {
    if (!transitions.hasDirty() || event.defaultPrevented || event.button !== 0 ||
      event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>('a[href]') : null;
    if (!link || link === replaying || link.hasAttribute('download') || link.closest('[contenteditable]:not([contenteditable="false"])')) return;
    const target = link.target || document.querySelector<HTMLBaseElement>('base[target]')?.target;
    if (target && target.toLowerCase() !== '_self') return;
    if (link.origin !== window.location.origin || sameView(link, window.location)) return;
    const destination = link.href;
    event.preventDefault();
    event.stopImmediatePropagation();
    requestEditTransition(() => {
      if (!link.isConnected || link.href !== destination) {
        window.history.pushState(null, '', destination);
        return;
      }
      // A connected link retains its own router options and click behavior.
      replaying = link;
      try { link.click(); } finally { replaying = null; }
    });
  };
  window.addEventListener('click', click, true);
  return () => window.removeEventListener('click', click, true);
}

interface HistoryEntry { key: string; url: string | null }
interface HistoryNavigation extends EventTarget {
  currentEntry: HistoryEntry | null;
  traverseTo(key: string): { committed: Promise<HistoryEntry>; finished: Promise<HistoryEntry> };
}

function watchHistory() {
  // The desktop Chromium keeps stable entry keys across pushes, replaces and fragment jumps.
  // Unlike a sentinel pushState, this preserves the forward stack and native gestures.
  const navigation = (window as Window & { navigation?: HistoryNavigation }).navigation;
  if (!navigation) return;
  let shown = navigation.currentEntry;
  let restoring: { from: HistoryEntry; to: HistoryEntry } | null = null;
  let replaying: string | null = null;
  const entryChanged = (event: Event) => {
    if ((event as Event & { navigationType: string }).navigationType !== 'traverse') shown = navigation.currentEntry;
  };
  const traverse = (key: string, interrupted: () => void) => {
    const { committed, finished } = navigation.traverseTo(key);
    void Promise.all([committed, finished]).catch(interrupted);
  };
  const pop = (event: PopStateEvent) => {
    const destination = navigation.currentEntry;
    if (!destination || !shown) return;
    if (restoring) {
      event.stopImmediatePropagation();
      if (destination.key !== restoring.from.key) return;
      const intended = restoring.to;
      restoring = null;
      requestEditTransition(() => {
        replaying = intended.key;
        traverse(intended.key, () => { replaying = null; });
      });
      return;
    }
    if (destination.key === replaying || !transitions.hasDirty() || !destination.url || !shown.url ||
      sameView(new URL(destination.url), new URL(shown.url))) {
      replaying = null;
      shown = destination;
      return;
    }
    const attempt = { from: shown, to: destination };
    restoring = attempt;
    // Keep the outgoing draft mounted. Wouter sees popstate only on the approved traversal.
    event.stopImmediatePropagation();
    traverse(attempt.from.key, () => {
      if (restoring === attempt) {
        restoring = null;
        shown = navigation.currentEntry;
      }
    });
  };
  navigation.addEventListener('currententrychange', entryChanged);
  window.addEventListener('popstate', pop, true);
  return () => {
    navigation.removeEventListener('currententrychange', entryChanged);
    window.removeEventListener('popstate', pop, true);
  };
}

export function EditTransitionGate() {
  const transition = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  useLayoutEffect(watchLinks, []);
  useLayoutEffect(watchHistory, []);
  if (!transition) return null;
  const labels = [...new Set(transition.drafts.map(draft => draft.current.label).filter(Boolean))];
  const saving = transition.status === 'saving';
  return (
    <Dialog
      title="저장하지 않은 변경 사항"
      onClose={transitions.stay}
      dismissible={!saving}
      footer={close => (
        <>
          <button type="button" className={btnCls} disabled={saving} onClick={close}>계속 편집</button>
          <button type="button" className={dangerBtnCls} disabled={saving} onClick={transitions.discard}>버리고 이동</button>
          <button type="button" className={primaryBtnCls} disabled={saving} onClick={() => void transitions.save()}>
            {saving ? '저장 중…' : '저장하고 이동'}
          </button>
        </>
      )}
    >
      <p className="text-sm">{labels.length ? `${labels.join(' · ')}에 저장하지 않은 변경 사항이 있습니다.` : '저장하지 않은 변경 사항이 있습니다.'}</p>
      {transition.status === 'failed' && (
        <p role="alert" className="mt-2 text-sm text-danger">저장하지 못했습니다. 계속 편집을 눌러 오류를 확인하거나 다시 시도하세요.</p>
      )}
    </Dialog>
  );
}
