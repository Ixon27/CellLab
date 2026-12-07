import type { ProtocolRunEdit } from '../../../shared/protocol-run';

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
