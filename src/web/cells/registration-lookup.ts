import type { CellosaurusHit, CellosaurusInfo } from '../../shared/cell-line';
import { createCellLineDraft, hasCellLineChanges, type CellLineDraft } from './cell-line-draft';

type SearchResults =
  | { status: 'idle' | 'loading' }
  | { status: 'ready'; hits: CellosaurusHit[] }
  | { status: 'error'; message: string };

type Lookup = null | { status: 'loading'; ac: string } | { status: 'error'; ac: string; message: string };

interface RegistrationLookup {
  query: string;
  request: number;
  results: SearchResults;
  lookup: Lookup;
  form: CellLineDraft | null;
  confirmBack: boolean;
}

type Action =
  | { type: 'query'; query: string }
  | { type: 'retry' }
  | { type: 'results'; request: number; hits: CellosaurusHit[] }
  | { type: 'searchError'; request: number; message: string }
  | { type: 'pick'; request: number; ac: string }
  | { type: 'loaded'; request: number; ac: string; info: CellosaurusInfo }
  | { type: 'lookupError'; request: number; ac: string; message: string }
  | { type: 'manual' }
  | { type: 'form'; form: CellLineDraft | null }
  | { type: 'back' }
  | { type: 'keepEditing' };

export const initialRegistrationLookup: RegistrationLookup = {
  query: '', request: 0, results: { status: 'idle' }, lookup: null, form: null, confirmBack: false,
};

function restart(state: RegistrationLookup, query: string): RegistrationLookup {
  return {
    ...state, query, request: state.request + 1,
    results: { status: query.trim().length < 2 ? 'idle' : 'loading' },
    lookup: null,
  };
}

export function registrationLookup(state: RegistrationLookup, action: Action): RegistrationLookup {
  if ('request' in action && action.request !== state.request) return state;
  switch (action.type) {
    case 'query':
      return action.query.trim() === state.query.trim() ? { ...state, query: action.query } : restart(state, action.query);
    case 'retry':
      return restart(state, state.query);
    case 'results':
      return { ...state, results: { status: 'ready', hits: action.hits } };
    case 'searchError':
      return { ...state, results: { status: 'error', message: action.message } };
    case 'pick':
      if (state.form || state.lookup?.status === 'loading' || state.results.status !== 'ready' ||
        !state.results.hits.some(hit => hit.ac === action.ac)) return state;
      return { ...state, lookup: { status: 'loading', ac: action.ac } };
    case 'loaded': {
      if (state.lookup?.status !== 'loading' || state.lookup.ac !== action.ac) return state;
      const { ac: cellosaurusAc, ...info } = action.info;
      return { ...state, lookup: null, form: createCellLineDraft({ ...info, cellosaurusAc }) };
    }
    case 'lookupError':
      if (state.lookup?.status !== 'loading' || state.lookup.ac !== action.ac) return state;
      return { ...state, lookup: { status: 'error', ac: action.ac, message: action.message } };
    case 'manual':
      return { ...state, lookup: null, form: createCellLineDraft() };
    case 'form':
      return { ...state, form: action.form, confirmBack: false };
    case 'back':
      return state.form && hasCellLineChanges(state.form)
        ? { ...state, confirmBack: true }
        : { ...state, form: null };
    case 'keepEditing':
      return { ...state, confirmBack: false };
  }
}
