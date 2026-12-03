import { useCallback, useEffect, useReducer, useState } from 'react';
import { api } from '../api';

interface Snapshot<T> {
  path: string;
  data: T | null;
  error: string | null;
  loading: boolean;
}

/** A retry may keep this record on screen, but must never expose a previous record's data. */
export function useApiResource<T>(path: string) {
  const [state, setState] = useState<Snapshot<T>>(() => ({ path, data: null, error: null, loading: true }));
  const [generation, retry] = useReducer((n: number) => n + 1, 0);
  const reload = useCallback(() => retry(), []);
  useEffect(() => {
    const controller = new AbortController();
    setState(prev => prev.path === path && prev.loading ? prev : {
      path, data: prev.path === path ? prev.data : null, error: null, loading: true,
    });
    void api<T>(path, { signal: controller.signal }).then(data => {
      if (controller.signal.aborted) return;
      setState({ path, data, error: null, loading: false });
    }, (reason: unknown) => {
      if (controller.signal.aborted) return;
      const error = reason instanceof Error ? reason.message : String(reason);
      setState(prev => ({ path, data: prev.path === path ? prev.data : null, error, loading: false }));
    });
    return () => controller.abort();
  }, [path, generation]);

  const current = state.path === path;
  return { data: current ? state.data : null, error: current ? state.error : null, loading: !current || state.loading, reload };
}
