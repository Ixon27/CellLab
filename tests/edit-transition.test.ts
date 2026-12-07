import { describe, expect, it, vi } from 'vitest';
import { createEditTransitions } from '../src/web/state/edit-transition-model';

describe('edit transitions', () => {
  it('closes an unchanged nested editor without touching an unrelated dirty draft', () => {
    const showPrompt = vi.fn();
    const transitions = createEditTransitions(showPrompt);
    const parent = { current: { dirty: true, save: vi.fn(() => true), discard: vi.fn() } };
    const child = { current: { dirty: false, save: vi.fn(() => true), discard: vi.fn() } };
    transitions.register(parent);
    transitions.register(child);
    const close = vi.fn();

    transitions.request(close, child);

    expect(close).toHaveBeenCalledOnce();
    expect(showPrompt).not.toHaveBeenCalled();
    expect(parent.current.discard).not.toHaveBeenCalled();
    expect(transitions.hasDirty()).toBe(true);
  });

  it('keeps the same destination through a partial save and retries only the failed draft', async () => {
    const showPrompt = vi.fn();
    const transitions = createEditTransitions(showPrompt);
    const outerSave = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const innerSave = vi.fn(() => true);
    const outer = { current: { dirty: true, save: outerSave, discard: vi.fn() } };
    const inner = { current: { dirty: true, save: innerSave, discard: vi.fn() } };
    transitions.register(outer);
    transitions.register(inner);
    const wanted = vi.fn();
    const later = vi.fn();

    transitions.request(wanted);
    await transitions.save();
    expect(showPrompt).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed' }));
    expect(wanted).not.toHaveBeenCalled();
    transitions.request(later);
    await transitions.save();

    expect(outerSave).toHaveBeenCalledTimes(2);
    expect(innerSave).toHaveBeenCalledOnce();
    expect(wanted).toHaveBeenCalledOnce();
    expect(later).not.toHaveBeenCalled();
  });

  it('keeps edits on stay and closes the prompt before the scoped discard continuation', () => {
    const transitions = createEditTransitions(prompt => { visible = prompt !== null; });
    let visible = false;
    const outerDiscard = vi.fn();
    const childDiscard = vi.fn();
    transitions.register({ current: { dirty: true, save: () => true, discard: outerDiscard } });
    const child = { current: { dirty: true, save: () => true, discard: childDiscard } };
    transitions.register(child);
    const unwanted = vi.fn();
    transitions.request(unwanted, child);
    transitions.stay();
    expect(unwanted).not.toHaveBeenCalled();
    expect(childDiscard).not.toHaveBeenCalled();

    const close = vi.fn(() => expect(visible).toBe(false));
    transitions.request(close, child);
    transitions.discard();

    expect(close).toHaveBeenCalledOnce();
    expect(childDiscard).toHaveBeenCalledOnce();
    expect(outerDiscard).not.toHaveBeenCalled();
  });
});
