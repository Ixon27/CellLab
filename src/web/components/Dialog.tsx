import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { reducedMotion } from './motion';

const EXIT_MS = 150;
const dialogStack: HTMLDivElement[] = [];
const TAB_STOPS = 'a[href], button, input, select, textarea, summary, [tabindex], [contenteditable]';

/**
 * Modal shell. Esc, a backdrop press and ✕ play the exit animation, then call `onClose`.
 * `footer` may be a function receiving that animated close (for 취소-style buttons).
 */
export function Dialog({
  title,
  onClose,
  onRequestClose,
  children,
  footer,
  width = 520,
  dismissible = true,
}: {
  title: string;
  onClose(): void;
  onRequestClose?(close: () => void): void;
  children: ReactNode;
  footer?: ReactNode | ((close: () => void) => ReactNode);
  width?: number;
  dismissible?: boolean;
}) {
  const [closing, setClosing] = useState(false);
  const closingRef = useRef(false);
  const panelRef = useRef<HTMLDivElement>(null);
  // React autofocus runs before layout effects, so remember the trigger before the portal commits.
  const [previousFocus] = useState(() => document.activeElement);
  const dismissibleRef = useRef(dismissible);
  dismissibleRef.current = dismissible;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const intercept = useRef(onRequestClose);
  intercept.current = onRequestClose;
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const finishClose = useCallback(() => {
    if (closingRef.current || dialogStack.at(-1) !== panelRef.current) return;
    closingRef.current = true;
    if (reducedMotion()) {
      onCloseRef.current();
      return;
    }
    setClosing(true);
    timer.current = setTimeout(() => onCloseRef.current(), EXIT_MS);
  }, []);
  const requestClose = useCallback(() => {
    if (!dismissibleRef.current || closingRef.current || dialogStack.at(-1) !== panelRef.current) return;
    if (intercept.current) intercept.current(finishClose);
    else finishClose();
  }, [finishClose]);

  useLayoutEffect(() => {
    const panel = panelRef.current!;
    const isTop = () => dialogStack.at(-1) === panel;
    const focus = (element: HTMLElement) => element.focus({ preventScroll: true });
    dialogStack.push(panel);
    if (!panel.contains(document.activeElement)) focus(panel);

    const onKeyDown = (event: KeyboardEvent) => {
      if (!isTop() || (event.key !== 'Escape' && event.key !== 'Tab')) return;
      // Let controls inside the modal use the key, but don't pass it to window shortcuts.
      event.stopPropagation();
      if (event.defaultPrevented) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        if (!event.repeat) requestClose();
        return;
      }
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      let first: HTMLElement | undefined;
      let last: HTMLElement | undefined;
      for (const element of panel.querySelectorAll<HTMLElement>(TAB_STOPS)) {
        if (element.tabIndex < 0 && !(element.isContentEditable && !element.hasAttribute('tabindex'))) continue;
        if (element.matches(':disabled') || element.closest('[inert]') || !element.checkVisibility({ visibilityProperty: true })) continue;
        // Positive tab indices come before the regular DOM-ordered stops.
        const order = element.tabIndex > 0 ? element.tabIndex : Infinity;
        if (!first || order < (first.tabIndex > 0 ? first.tabIndex : Infinity)) first = element;
        if (!last || order >= (last.tabIndex > 0 ? last.tabIndex : Infinity)) last = element;
      }

      const active = document.activeElement;
      if (!first || active === panel || !panel.contains(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        focus((event.shiftKey ? last : first) ?? panel);
      }
    };
    const onFocusIn = (event: FocusEvent) => {
      if (!isTop() || panel.contains(event.target as Node)) return;
      // A nested modal can autofocus before its own layout effect puts it on the stack.
      queueMicrotask(() => {
        if (isTop() && !panel.contains(document.activeElement)) focus(panel);
      });
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      clearTimeout(timer.current);
      dialogStack.splice(dialogStack.indexOf(panel), 1);
      queueMicrotask(() => {
        // Ignore StrictMode's simulated unmount, where the portal is still in the DOM.
        if (panel.isConnected) return;
        const top = dialogStack.at(-1);
        if (previousFocus instanceof HTMLElement && previousFocus.isConnected && (!top || top.contains(previousFocus))) {
          focus(previousFocus);
        }
        if (top && !top.contains(document.activeElement)) focus(top);
      });
    };
  }, [previousFocus, requestClose]);

  const stopWhileClosing = (event: SyntheticEvent) => {
    // Cancellation has already won; an action clicked during the exit must not start a write.
    if (!closingRef.current) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const footerNode = typeof footer === 'function' ? footer(requestClose) : footer;
  return createPortal(
    <div
      className="pr-scrim fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto overscroll-y-contain bg-scrim p-6 pt-[10vh]"
      data-closing={closing || undefined}
      onMouseDown={requestClose}
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="pr-dialog flex max-h-[80vh] w-full flex-col rounded-2xl border border-line bg-raised shadow-pop"
        data-closing={closing || undefined}
        style={{ maxWidth: width }}
        onMouseDown={(e) => e.stopPropagation()}
        onClickCapture={stopWhileClosing}
        onSubmitCapture={stopWhileClosing}
      >
        <div className="flex items-center gap-2 px-5 pt-4 pb-3">
          <h2 className="flex-1 text-[15px] font-semibold text-fg">{title}</h2>
          <button className={`${iconBtnCls} -mr-2`} onClick={requestClose} disabled={!dismissible} aria-label="닫기">
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">{children}</div>
        {footerNode && <div className="flex justify-end gap-2 border-t border-line px-5 py-3">{footerNode}</div>}
      </div>
    </div>,
    document.body,
  );
}

const BTN_CORE =
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-[background-color,color,border-color,opacity,transform] duration-150 ease-out disabled:opacity-50 disabled:pointer-events-none';
const BTN_BASE = `${BTN_CORE} active:scale-[.97]`;

export const btnCls = `${BTN_BASE} h-7 rounded-lg border border-line bg-surface px-2.5 text-[13px] font-medium text-fg shadow-[0_1px_2px_#1828600d] hover:bg-raised`;
export const primaryBtnCls = `${BTN_BASE} h-7 rounded-lg border border-transparent bg-accent px-2.5 text-[13px] font-medium text-accent-fg shadow-[inset_0_1px_0_#ffffff40,0_4px_12px_-4px_#2862e099] hover:opacity-90`;
export const ghostBtnCls = `${BTN_BASE} h-7 rounded-lg px-2.5 text-[13px] text-fg-muted hover:bg-hover hover:text-fg`;
/** Destructive action in context (row remove, page delete): danger text on a quiet button. */
export const dangerBtnCls = `${BTN_BASE} h-7 rounded-lg border border-danger/25 bg-surface px-2.5 text-[13px] font-medium text-danger hover:bg-danger-soft`;
/** Final step of a confirmed deletion. */
export const solidDangerBtnCls = `${BTN_BASE} h-7 rounded-lg bg-danger px-3 text-[13px] font-medium text-danger-fg hover:opacity-90`;
export const smallDangerBtnCls = `${BTN_BASE} h-[26px] rounded-[7px] border border-danger/25 bg-surface px-2 text-[12px] font-medium text-danger hover:bg-danger-soft`;
export const smallBtnCls = `${BTN_BASE} h-[26px] rounded-[7px] border border-line bg-surface px-2 text-[12px] text-fg hover:bg-raised`;
export const smallPrimaryBtnCls = `${BTN_BASE} h-6 rounded-[7px] bg-accent px-2 text-[12px] font-medium text-accent-fg hover:opacity-90`;
export const smallGhostBtnCls = `${BTN_BASE} h-[26px] rounded-[7px] px-2 text-[12px] text-fg-muted hover:bg-hover hover:text-fg`;
export const iconBtnCls = `${BTN_CORE} h-7 w-7 rounded-lg text-fg-muted hover:bg-hover hover:text-fg active:scale-90`;
export const smallIconBtnCls = `${BTN_CORE} h-[26px] w-[26px] shrink-0 rounded-[7px] text-fg-muted hover:bg-hover hover:text-fg active:scale-90`;

const CHIP = 'inline-flex items-center gap-1 h-7 whitespace-nowrap rounded-md border px-2.5 text-[12px] transition-colors duration-150';

/** Compact outlined toggle; pair with `aria-pressed`. */
export function chipCls(on: boolean): string {
  return on ? `${CHIP} border-line-strong bg-surface text-fg` : `${CHIP} border-transparent text-fg-muted hover:bg-hover hover:text-fg`;
}

/** Field recipe lives in controls.css (components layer), so a width or height utility beside it wins. */
export const inputCls = 'pr-input';

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="mb-3 block">
      <span className="mb-1 block text-[12px] font-medium text-fg">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-[12px] leading-relaxed text-fg-muted">{hint}</span>}
    </label>
  );
}
