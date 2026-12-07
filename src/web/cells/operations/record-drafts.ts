import type { ProtocolRun, ProtocolRunEdit } from '../../../shared/protocol-run';

export const RECORDED_PROTOCOL = '__saved';

export function runProtocolChoice(run: ProtocolRunEdit): string {
  return !run ? '' : 'protocolId' in run ? run.protocolId : RECORDED_PROTOCOL;
}

export function runProtocolSwitch(run: ProtocolRunEdit, next: string, saved: ProtocolRun | null | undefined, openStepChanged: boolean) {
  const current = runProtocolChoice(run);
  if (next === current) return 'stay';
  if (openStepChanged) return 'confirm';
  if (!run) return 'switch';
  if (current !== RECORDED_PROTOCOL) return run.deviations.length ? 'confirm' : 'switch';

  // The snapshot's original deviations are already saved; only changes relative to it can be lost here.
  let index = 0;
  for (const step of saved?.steps ?? []) {
    if (step.modified === null) continue;
    const deviation = run.deviations[index++];
    if (deviation?.index !== step.index || deviation.text !== step.modified) return 'confirm';
  }
  return index === run.deviations.length ? 'switch' : 'confirm';
}

export function changeRunStep(run: ProtocolRunEdit, index: number, text: string | null): ProtocolRunEdit {
  if (!run || (run.deviations.find((d) => d.index === index)?.text ?? null) === text) return run;
  const rest = run.deviations.filter((d) => d.index !== index);
  return { ...run, deviations: text === null ? rest : [...rest, { index, text }].sort((a, b) => a.index - b.index) };
}

/** Blank typing never silently skips a step. Skipping is a separate, explicit action. */
export function typedRunStep(text: string, original: string, before: string | null): string | null {
  const trimmed = text.trim();
  return trimmed ? (trimmed === original ? null : trimmed) : before;
}

export interface ObservationPhotoDraft {
  key: string;
  file: File;
  error?: string;
}

export async function submitObservation<T>(options: {
  logId: string | null;
  bodyChanged: boolean;
  photos: readonly ObservationPhotoDraft[];
  writeBody(id: string | null): Promise<string>;
  bodySaved(id: string): void;
  upload(id: string, file: File): Promise<T>;
}) {
  let logId = options.logId;
  if (!logId || options.bodyChanged) {
    logId = await options.writeBody(logId);
    options.bodySaved(logId);
  }
  const uploaded: T[] = [];
  const failed: ObservationPhotoDraft[] = [];
  for (const photo of options.photos) {
    try {
      uploaded.push(await options.upload(logId, photo.file));
    } catch (e) {
      failed.push({ ...photo, error: (e as Error).message });
    }
  }
  return { logId, failed, uploaded };
}

// Failed files belong to an already persisted record, not to the next draft opened on its culture.
// Keep them for this app session even if the originating record editor is closed.
const failedPhotos = new Map<string, readonly ObservationPhotoDraft[]>();
const noPhotos: readonly ObservationPhotoDraft[] = [];
const photoListeners = new Set<() => void>();
export function subscribeObservationPhotos(listener: () => void) {
  photoListeners.add(listener);
  return () => { photoListeners.delete(listener); };
}
export const failedObservationPhotos = (id: string) => failedPhotos.get(id) ?? noPhotos;
export function rememberObservationPhotos(id: string, photos: readonly ObservationPhotoDraft[]) {
  if (photos.length) failedPhotos.set(id, photos);
  else if (!failedPhotos.delete(id)) return;
  for (const listener of photoListeners) listener();
}
