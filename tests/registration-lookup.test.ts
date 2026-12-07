import { describe, expect, it } from 'vitest';
import type { CellosaurusHit, CellosaurusInfo } from '../src/shared/cell-line';
import { initialRegistrationLookup, registrationLookup } from '../src/web/cells/registration-lookup';

const first: CellosaurusHit = { ac: 'CVCL_0001', name: 'First result', species: null, category: null };
const second: CellosaurusHit = { ac: 'CVCL_0002', name: 'Second result', species: null, category: null };
const hits = [first, second];

function details(hit: CellosaurusHit): CellosaurusInfo {
  return { ...hit, synonyms: ['Alias'], disease: null, tissue: null, sex: null, doublingTime: null, caution: null, providers: [] };
}

function registration() {
  let state = initialRegistrationLookup;
  return (action: Parameters<typeof registrationLookup>[1]) => (state = registrationLookup(state, action));
}

describe('Cellosaurus registration', () => {
  it('distinguishes loading, empty results, and an inline failure, and ignores answers from superseded searches', () => {
    const send = registration();
    expect(send({ type: 'query', query: ' a ' }).results.status).toBe('idle');
    const firstSearch = send({ type: 'query', query: 'first' });
    expect(firstSearch.results.status).toBe('loading');
    send({ type: 'query', query: 'second' });
    const current = send({ type: 'query', query: 'first' });
    expect(send({ type: 'results', request: firstSearch.request, hits }).results.status).toBe('loading');
    expect(send({ type: 'searchError', request: current.request, message: 'offline' }).results).toEqual({ status: 'error', message: 'offline' });
    const retry = send({ type: 'retry' });
    expect(send({ type: 'searchError', request: current.request, message: 'old failure' }).results.status).toBe('loading');
    expect(send({ type: 'results', request: retry.request, hits: [] }).results).toEqual({ status: 'ready', hits: [] });
  });

  it('ignores old clicks and detail replies after changing the query or choosing manual entry', () => {
    const send = registration();
    const { request } = send({ type: 'query', query: 'first' });
    send({ type: 'results', request, hits: [first] });
    send({ type: 'pick', request, ac: first.ac });
    const secondSearch = send({ type: 'query', query: 'second' });
    send({ type: 'results', request: secondSearch.request, hits: [second] });
    expect(send({ type: 'pick', request, ac: first.ac }).lookup).toBeNull();
    expect(send({ type: 'loaded', request, ac: first.ac, info: details(first) }).form).toBeNull();

    const pick = { type: 'pick' as const, request: secondSearch.request, ac: second.ac };
    expect(send(pick).lookup?.status).toBe('loading');
    expect(send({ ...pick, type: 'lookupError', message: 'lookup failed' }).lookup).toMatchObject({ status: 'error', message: 'lookup failed' });
    expect(send(pick).lookup?.status).toBe('loading');
    send({ type: 'manual' });
    expect(send({ ...pick, type: 'loaded', info: details(second) }).form?.value).toMatchObject({ name: '', cellosaurusAc: null });
  });

  it('returns straight to the retained results from a clean form, but keeps a dirty form until discard', () => {
    const send = registration();
    const { request } = send({ type: 'query', query: 'results' });
    send({ type: 'results', request, hits });
    function pick(hit: CellosaurusHit) {
      send({ type: 'pick', request, ac: hit.ac });
      return send({ type: 'loaded', request, ac: hit.ac, info: details(hit) }).form!;
    }

    pick(first);
    expect(send({ type: 'back' })).toMatchObject({ confirmBack: false, form: null, query: 'results', results: { status: 'ready', hits } });
    const form = pick(second);
    send({ type: 'form', form: { ...form, value: { ...form.value, name: 'Edited result' } } });
    expect(send({ type: 'back' })).toMatchObject({ confirmBack: true, form: { value: { name: 'Edited result' } } });
    expect(send({ type: 'keepEditing' })).toMatchObject({ confirmBack: false, form: { value: { name: 'Edited result' } } });
    send({ type: 'back' });
    expect(send({ type: 'form', form: null })).toMatchObject({ confirmBack: false, form: null, query: 'results' });
    expect(pick(first).value).toMatchObject({ name: first.name, cellosaurusAc: first.ac, synonyms: 'Alias' });
  });
});
