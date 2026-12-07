import { formatCount } from '../../shared/cell-count';
import type { LogDto } from '../../shared/cell-line';
import { LEFTOVER_LABELS, plateList, RESERVED_EXTRA_KEYS } from '../../shared/culture-operations';
import { CONDITION_SNAPSHOT_HEADING, splitConditionSnapshot } from '../../shared/culture-plan';

/** Display values only: the other table columns already show the operation, culture, and confluency. */
function recordFacts(log: LogDto): string[] {
  const facts: string[] = [];
  const { feed, passage, extra } = log;
  if (feed) {
    if (feed.mediumLabel) facts.push(`배지: ${feed.mediumLabel}`);
    if (feed.removedMl !== null) facts.push(`제거 ${feed.removedMl} mL`);
    if (feed.addedMl !== null) facts.push(`추가 ${feed.addedMl} mL`);
    if (feed.mediumDetail) facts.push(`배지 제품: ${feed.mediumDetail}`);
  }
  if (log.morphology?.trim()) facts.push(`형태: ${log.morphology}`);
  if (log.cellsPerMl !== null) facts.push(`생세포 ${formatCount(log.cellsPerMl)} cells/mL`);
  if (log.viabilityPct !== null) facts.push(`생존율 ${log.viabilityPct}%`);
  if (log.totalCells !== null) facts.push(`${passage ? '회수 생세포' : '총 세포'} ${formatCount(log.totalCells)}개`);
  if (log.mycoplasma) facts.push(`마이코플라스마: ${{ negative: '음성', positive: '양성', pending: '검사 중' }[log.mycoplasma]}`);
  if (passage?.splitRatio) facts.push(`분주 ${passage.splitRatio}`);
  if (extra.sourcePlates) {
    const plates = plateList(extra.sourcePlates);
    if (plates.length) facts.push(`plate ${plates.join(', ')}`);
  }
  if (passage?.leftoverHandling) facts.push(`남은 세포 ${LEFTOVER_LABELS[passage.leftoverHandling]}`);
  if (passage?.seededCells != null) facts.push(`접종 ${formatCount(passage.seededCells)} cells`);
  if (passage?.dissociationReagent) facts.push(`해리 시약: ${passage.dissociationReagent}`);
  for (const [key, value] of Object.entries(extra)) {
    if (key !== '수행자' && !RESERVED_EXTRA_KEYS.includes(key) && value.trim()) facts.push(`${key}: ${value}`);
  }
  return facts;
}

function takePreview(facts: string[]): string | undefined {
  // Promote just one complete value; multiline or lengthy entries belong in the fold.
  let shortest = -1;
  for (let i = 0; i < facts.length; i++) {
    const fact = facts[i];
    if (fact.length > 48 || /[\r\n]/.test(fact)) continue;
    if (shortest === -1 || fact.length < facts[shortest].length) shortest = i;
  }
  return shortest === -1 ? undefined : facts.splice(shortest, 1)[0];
}

const snapshotPrefix = `${CONDITION_SNAPSHOT_HEADING}\n`;
// Match the ordered machine-written metadata, not a heading or a mention of feed in arbitrary memo text.
const legacyFeedHeader = /조건 세트: [\s\S]{1,120}? \([\w-]{12}\)\n조건 수정 시각: \d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z\n작업: 관찰·배지 교체\n등록 지침: /y;

export function recordNoteDisplay({ note, type, operation }: Pick<LogDto, 'note' | 'type' | 'operation'>) {
  if (!operation && (type === 'note' || type === 'treatment' || type === 'mycoplasma')) {
    for (let start = note.indexOf(snapshotPrefix); start >= 0; start = note.indexOf(snapshotPrefix, start + snapshotPrefix.length)) {
      if (start !== 0 && note[start - 1] !== '\n') continue;
      legacyFeedHeader.lastIndex = start + snapshotPrefix.length;
      if (!legacyFeedHeader.test(note)) continue;
      return {
        text: note.slice(0, start).trimEnd(),
        snapshot: note.slice(start),
        snapshotLabel: '이전 버전이 자동 첨부한 조건 · 배지 교체 기록 아님',
      };
    }
    return { text: note, snapshot: '', snapshotLabel: null };
  }
  // Storage trims the leading newline of snapshots without a memo.
  const parts = note.startsWith('[사용 조건 스냅샷') ? { text: '', snapshot: note } : splitConditionSnapshot(note);
  return { ...parts, snapshotLabel: null };
}

export function JournalNote({ log }: { log: LogDto }) {
  const { text, snapshot, snapshotLabel } = recordNoteDisplay(log);
  const facts = recordFacts(log);
  const primary = text || takePreview(facts);
  const author = log.extra['수행자']?.trim();
  const photoCount = log.photos.length;
  const run = log.protocolRun;
  const changed = run?.steps.reduce((n, step) => n + Number(step.modified !== null), 0) ?? 0;
  const hasDetails = facts.length > 0 || !!snapshot || !!run;

  if (!primary && !author && !photoCount && !hasDetails) return <span className="is-empty">—</span>;
  return (
    <>
      {primary && <div className="cell-log-note-text">{primary}</div>}
      {(author || photoCount > 0) && (
        <div className="cell-log-facts">
          {author && <span>수행자 {author}</span>}
          {photoCount > 0 && <span>사진 {photoCount}장</span>}
        </div>
      )}
      {changed > 0 && <div className="cell-log-sop">SOP 변경 {changed}단계</div>}
      {hasDetails && (
        <details className="cell-rec-fold" onClick={(event) => event.stopPropagation()}>
          <summary>기록 상세{snapshotLabel && ` · ${snapshotLabel}`}</summary>
          {facts.length > 0 && (
            <ul className="cell-log-facts">
              {facts.map((fact, i) => <li key={i}>{fact}</li>)}
            </ul>
          )}
          {snapshot && <p>{snapshotLabel ? snapshot : snapshot.replace(/^(조건 세트: [^\r\n]+) \([\w-]{12}\)$/m, '$1')}</p>}
          {run && (
            <>
              <p><strong>프로토콜 · {run.title}{run.version && ` (${run.version})`}</strong></p>
              {run.steps.length > 0 && (
                <ol className="ml-4 list-decimal cell-log-facts">
                  {run.steps.map((step, i) => (
                    <li key={step.index}>
                      {step.section && step.section !== run.steps[i - 1]?.section && <strong className="block">{step.section}</strong>}
                      {step.modified === null ? step.original : <><del>{step.original}</del>{` → ${step.modified || '이번에는 생략'}`}</>}
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </details>
      )}
    </>
  );
}
