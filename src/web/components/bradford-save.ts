import type { BradfordData } from '../../shared/bradford';

interface AssayFields {
  title: string;
  performed_at: string;
  protocol_id: string | null;
}

export function bradfordFieldErrors(assay: AssayFields) {
  const length = assay.title.trim().length;
  return {
    title: !length ? '실험 제목을 입력하세요.' : length > 200 ? '실험 제목을 200자 이내로 줄이세요.' : undefined,
    date: !assay.performed_at ? '실험일을 선택하세요.'
      : !Number.isFinite(Date.parse(assay.performed_at)) ? '올바른 실험일을 입력하세요.' : undefined,
  };
}

type SaveFields = { title?: string; performedAt?: string; protocolId?: string | null; data?: BradfordData };

export function bradfordSaveFields(
  draft: { assay: AssayFields; data: BradfordData },
  saved: { assay: AssayFields; data: BradfordData },
): SaveFields | null {
  const errors = bradfordFieldErrors(draft.assay);
  const fields: SaveFields = {};
  const title = draft.assay.title.trim();
  if (!errors.title && title !== saved.assay.title) fields.title = title;
  if (!errors.date && draft.assay.performed_at !== saved.assay.performed_at) fields.performedAt = draft.assay.performed_at;
  if (draft.assay.protocol_id !== saved.assay.protocol_id) fields.protocolId = draft.assay.protocol_id;
  if (draft.data !== saved.data) fields.data = draft.data;
  return Object.keys(fields).length ? fields : null;
}
