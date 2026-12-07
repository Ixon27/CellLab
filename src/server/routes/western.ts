import { Hono } from 'hono';
import { nanoid } from 'nanoid';
import { computeBradford, validateBradfordData } from '../../shared/bradford';
import {
  WESTERN_UNKNOWN_BRADFORD_CONCENTRATION,
  WESTERN_MAX_SAMPLES,
  createWesternData,
  hasManualWesternLanes,
  setDefaultWesternLanes,
  validateWesternData,
  validateWesternLoading,
  westernAutoRecord,
  westernImportedConcentration,
  westernLocalCalendarDate,
} from '../../shared/western';
import type { WesternData, WesternRunMeta } from '../../shared/western';
import { db, now, parseJsonColumn } from '../db';
import { HttpError } from '../http-error';

export const western = new Hono();
interface RunRow extends WesternRunMeta {
  data: string;
}
function getRun(id: string): RunRow {
  const row = db.prepare('SELECT * FROM western_runs WHERE id=?').get(id) as unknown as RunRow | undefined;
  if (!row) throw new HttpError(404, 'Western 실험을 찾을 수 없습니다');
  return row;
}
function view(row: RunRow) {
  const { data, ...run } = row;
  return { run, data: validateWesternData(parseJsonColumn(data, null)) };
}
const TITLE_LIMIT = 200;
function cleanTitle(v: unknown): string {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > TITLE_LIMIT) throw new HttpError(400, '제목은 1–200자여야 합니다');
  return v.trim();
}
function handoffTitle(assayTitle: string, day: string): string {
  const suffix = ` · Western ${day}`;
  const source = assayTitle.slice(0, TITLE_LIMIT - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd();
  return source + suffix;
}
function creationDate(value: unknown): string {
  const message = '실험일이 올바르지 않습니다';
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < '0001-01-01') throw new HttpError(400, message);
  const timestamp = `${value}T00:00:00.000Z`;
  const ms = Date.parse(timestamp);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== timestamp) throw new HttpError(400, message);
  return timestamp;
}
function protocolId(v: unknown): string | null {
  if (v === null) return null;
  if (typeof v !== 'string' || !db.prepare('SELECT id FROM protocols WHERE id=?').get(v))
    throw new HttpError(400, '프로토콜을 찾을 수 없습니다');
  return v;
}
function importBradford(data: WesternData, input: unknown) {
  if (!input || typeof input !== 'object') throw new HttpError(400, 'Bradford 선택 정보가 올바르지 않습니다');
  const { id, sampleIndexes } = input as { id: unknown; sampleIndexes: unknown };
  if (
    typeof id !== 'string' ||
    !Array.isArray(sampleIndexes) ||
    !sampleIndexes.length ||
    new Set(sampleIndexes).size !== sampleIndexes.length
  )
    throw new HttpError(400, '가져올 시료를 선택하세요');
  if (data.samples.length + sampleIndexes.length > WESTERN_MAX_SAMPLES)
    throw new HttpError(400, `시료는 최대 ${WESTERN_MAX_SAMPLES}개까지 기록할 수 있습니다`);
  const assay = db.prepare('SELECT title,data FROM bradford_assays WHERE id=?').get(id) as { title: string; data: string } | undefined;
  if (!assay) throw new HttpError(404, 'Bradford 정량을 찾을 수 없습니다');
  const source = validateBradfordData(parseJsonColumn(assay.data, null)),
    result = computeBradford(source);
  const keepPlacement = hasManualWesternLanes(data);
  const notes: string[] = [];
  for (const index of sampleIndexes) {
    if (typeof index !== 'number' || !Number.isInteger(index) || index < 0 || index >= source.samples.length)
      throw new HttpError(400, '시료 선택이 올바르지 않습니다');
    const sample = source.samples[index];
    const { stockUgPerUl, flags } = result.samples[index];
    const conc = westernImportedConcentration(stockUgPerUl);
    data.samples.push({
      id: nanoid(12),
      name: sample.name,
      concUgPerUl: conc,
      source: {
        bradfordId: id,
        sampleIndex: index,
        assayTitle: assay.title,
        sampleName: sample.name,
        importedConcUgPerUl: conc,
        flags,
        warnings: conc === stockUgPerUl ? result.warnings : [...result.warnings, WESTERN_UNKNOWN_BRADFORD_CONCENTRATION],
      },
    });
    notes.push(`${sample.name}: ${conc === null ? '농도 미정' : `${conc} µg/µL`} (희석배수 ${sample.dilution})`);
  }
  if (!keepPlacement) setDefaultWesternLanes(data);
  data.record.r07 = [data.record.r07, `${assay.title}: ${notes.join(', ')}`].filter(Boolean).join('\n');
  return { data: validateWesternData(data), assayTitle: assay.title };
}
western.get('/western', (c) =>
  c.json(
    db
      .prepare(
        'SELECT id,title,performed_at,status,protocol_id,created_at,updated_at FROM western_runs ORDER BY performed_at DESC,created_at DESC',
      )
      .all(),
  ),
);
western.post('/western', async (c) => {
  const body = await c.req.json();
  const timestamp = now();
  const id = nanoid(12);
  const day = body.performedAt === undefined && body.fromBradford !== undefined
    ? westernLocalCalendarDate(new Date(timestamp))
    : body.performedAt;
  const performedAt = day === undefined ? timestamp : creationDate(day);
  let title = body.title === undefined ? `Western ${performedAt.slice(0, 10)}` : cleanTitle(body.title);
  let data = createWesternData();
  try {
    if (body.loading !== undefined) data.loading = validateWesternLoading(body.loading);
    if (body.fromBradford !== undefined) {
      const imported = importBradford(data, body.fromBradford);
      data = imported.data;
      if (body.title === undefined) title = handoffTitle(imported.assayTitle, performedAt.slice(0, 10));
    }
    const auto = westernAutoRecord(data);
    data.record.r08 = auto.r08;
    data.record.r09 = auto.r09;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, (e as Error).message);
  }
  const protocol = db.prepare("SELECT id FROM protocols WHERE id='western-blot-v1-1'").get() ? 'western-blot-v1-1' : null;
  db.prepare(
    "INSERT INTO western_runs(id,title,performed_at,status,protocol_id,data,created_at,updated_at) VALUES(?,?,?,'planned',?,?,?,?)",
  ).run(id, title, performedAt, protocol, JSON.stringify(data), timestamp, timestamp);
  return c.json(view(getRun(id)), 201);
});
western.get('/western/:id', (c) => c.json(view(getRun(c.req.param('id')))));
western.put('/western/:id', async (c) => {
  const body = await c.req.json();
  const row = getRun(c.req.param('id'));
  const title = body.title === undefined ? row.title : cleanTitle(body.title);
  const performedAt = body.performedAt ?? row.performed_at;
  if (typeof performedAt !== 'string' || !Number.isFinite(Date.parse(performedAt))) throw new HttpError(400, '실험일이 올바르지 않습니다');
  const status = body.status ?? row.status;
  if (!['planned', 'in_progress', 'done'].includes(status)) throw new HttpError(400, '진행 상태가 올바르지 않습니다');
  let data;
  try {
    data = body.data === undefined ? view(row).data : validateWesternData(body.data);
    if (body.data !== undefined && data.lanes.length !== data.wells) {
      const previous = view(row).data;
      const mismatch = data.lanes.length - data.wells;
      const priorMismatch = previous.lanes.length - previous.wells;
      if (Math.sign(mismatch) !== Math.sign(priorMismatch) || Math.abs(mismatch) > Math.abs(priorMismatch))
        throw new Error('레인 수는 선택한 웰 수와 일치해야 합니다');
    }
  } catch (e) {
    throw new HttpError(400, (e as Error).message);
  }
  const protocol = body.protocolId === undefined ? row.protocol_id : protocolId(body.protocolId);
  db.prepare('UPDATE western_runs SET title=?,performed_at=?,status=?,protocol_id=?,data=?,updated_at=? WHERE id=?').run(
    title,
    performedAt,
    status,
    protocol,
    JSON.stringify(data),
    now(),
    row.id,
  );
  return c.json(view(getRun(row.id)));
});
western.delete('/western/:id', (c) => {
  const row = getRun(c.req.param('id'));
  db.prepare('DELETE FROM western_runs WHERE id=?').run(row.id);
  return c.json({ ok: true });
});
western.post('/western/:id/import-bradford', async (c) => {
  const input = await c.req.json();
  const row = getRun(c.req.param('id'));
  let data;
  try {
    ({ data } = importBradford(view(row).data, input));
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(400, (e as Error).message);
  }
  db.prepare('UPDATE western_runs SET data=?,updated_at=? WHERE id=?').run(JSON.stringify(data), now(), row.id);
  return c.json(view(getRun(row.id)));
});
