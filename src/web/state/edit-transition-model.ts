export interface PendingEdit {
  dirty: boolean;
  save: () => boolean | Promise<boolean>;
  discard: () => void;
  label?: string;
}

type Draft = { current: PendingEdit };

interface Transition {
  drafts: Draft[];
  action: () => void;
  status: 'asking' | 'saving' | 'failed';
}

export function createEditTransitions(publish: (transition: Transition | null) => void) {
  const drafts = new Set<Draft>();
  let pending: Transition | null = null;
  const setPending = (next: Transition | null) => {
    pending = next;
    publish(next);
  };

  function request(action: () => void, only?: Draft) {
    if (pending) return;
    let dirty: Draft[] | undefined;
    if (only) {
      if (only.current.dirty) dirty = [only];
    } else {
      for (const draft of drafts) if (draft.current.dirty) (dirty ??= []).push(draft);
      dirty?.reverse();
    }
    if (dirty) setPending({ drafts: dirty, action, status: 'asking' });
    else action();
  }

  function finish(action: () => void) {
    setPending(null);
    action();
  }

  return {
    register(draft: Draft) {
      drafts.add(draft);
      return () => { drafts.delete(draft); };
    },
    hasDirty() {
      for (const draft of drafts) if (draft.current.dirty) return true;
      return false;
    },
    request,
    stay() {
      if (pending?.status !== 'saving') setPending(null);
    },
    discard() {
      if (!pending || pending.status === 'saving') return;
      const { action, drafts: leaving } = pending;
      for (const draft of leaving) {
        if (!drafts.has(draft) || !draft.current.dirty) continue;
        draft.current.discard();
        draft.current = { ...draft.current, dirty: false };
      }
      finish(action);
    },
    async save() {
      if (!pending || pending.status === 'saving') return;
      const { action, drafts: leaving } = pending;
      setPending({ drafts: leaving, action, status: 'saving' });
      for (let index = 0; index < leaving.length; index++) {
        const draft = leaving[index];
        if (!drafts.has(draft) || !draft.current.dirty) continue;
        let saved = false;
        try {
          saved = await draft.current.save();
        } catch {
          // The editor can show its specific error; the transition still stays blocked.
        }
        if (!saved) {
          setPending({ drafts: leaving.slice(index), action, status: 'failed' });
          return;
        }
        draft.current = { ...draft.current, dirty: false };
      }
      finish(action);
    },
  };
}
