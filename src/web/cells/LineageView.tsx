import dagre from '@dagrejs/dagre';
import { Controls, Handle, Position, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import type { Edge, Node, NodeProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { FlaskConical, Plus, TestTube, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CellLineDetailDto, CellLineLogDto, LogDto, LotDto } from '../../shared/cell-line';
import { splitConditionSnapshot } from '../../shared/culture-plan';
import type { LineageGraph, LineageNode } from '../../shared/lineage';
import { LEFTOVER_LABELS, PLATE_STATUS_LABELS, RECOVERY_LABELS, type PlateStatus } from '../../shared/culture-operations';
import { formatCount } from '../../shared/cell-count';
import { inputCls, smallBtnCls } from '../components/Dialog';
import { LoadError } from '../components/Workbench';
import { useApiResource } from '../state/useApiResource';
import { useResolvedTheme } from '../state/theme';
import { CULTURE_STATUS_LABELS, NodeDrawer } from './NodeDrawer';
import { ReceiveCultureDialog, ReceiveLotDialog, ThawDialog } from './dialogs/CultureDialogs';
import { changedSteps } from '../../shared/protocol-run';
import { QuickRecord } from './QuickRecord';
import { logLabels, OperationLogDialog, RecordActions, type LineageWorkspace } from './RecordActions';
import { recordDateParts, RecordBadge } from './record-display';
import './lineage-workspace.css';

type StockNode = Node<{ work: LineageNode; detail: string; plates: number; expanded: boolean; onToggle(): void }, 'lineage'>;
type PlateNode = Node<{ cultureId: string; no: number; status: PlateStatus }, 'plate'>;
type FlowNode = StockNode | PlateNode;
/** An edge carries the record of the operation that drew it, so clicking it opens that record. */
type FlowEdge = Edge<{ logId: string | null }>;
const NODE_SIZE = { lineage: { width: 180, height: 82 }, plate: { width: 128, height: 40 } } as const;
/** Fitting never shrinks nodes below this, so their text stays readable; a wider graph pans instead. */
const MIN_FIT_ZOOM = 0.8;
const emptyGraph: LineageGraph = { nodes: [], edges: [] };
const emptyLogs: CellLineLogDto[] = [];
const journalLogTypes = Object.entries({ thaw: '해동', ...logLabels });
function StockCard({ data, selected }: NodeProps<StockNode>) {
  const n = data.work;
  return (
    <div className={`cell-graph-node ${selected ? 'is-selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <div className="cell-node-meta">
        {n.kind === 'lot' ? <TestTube size={12} /> : <FlaskConical size={12} />}
        <span className={`cell-status-dot status-${n.status}`} />
        {n.kind === 'lot' ? '바이알' : CULTURE_STATUS_LABELS[n.status as keyof typeof CULTURE_STATUS_LABELS]} · P{n.passage ?? '미정'}
        {!!n.protocolChangedRecords && (
          <span className="cell-node-sop" title={`프로토콜 단계를 바꿔 수행한 기록 ${n.protocolChangedRecords}건`}>
            SOP 변경 {n.protocolChangedRecords}
          </span>
        )}
        {data.plates > 1 && (
          <button
            type="button"
            className="cell-node-toggle nodrag"
            aria-expanded={data.expanded}
            title={data.expanded ? 'plate 접기' : 'plate별로 펼치기'}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggle();
            }}
          >
            {data.expanded ? '▾ 접기' : `▸ ${data.plates}개`}
          </button>
        )}
      </div>
      <strong title={n.label}>{n.label}</strong>
      <p>{data.detail}</p>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
function PlateCard({ data, selected }: NodeProps<PlateNode>) {
  return (
    <div className={`cell-graph-plate status-${data.status} ${selected ? 'is-selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <strong>plate {data.no}</strong>
      <span>{PLATE_STATUS_LABELS[data.status]}</span>
      <Handle type="source" position={Position.Right} />
    </div>
  );
}
const nodeTypes = { lineage: StockCard, plate: PlateCard };
/**
 * 수행자/메모 cell: summary facts on one muted line, then the note as written (line breaks kept). The condition snapshot
 * the app appended stays in the selected culture's record list; here it is only flagged.
 */
function JournalNote({ log }: { log: LogDto }) {
  const { text, snapshot } = splitConditionSnapshot(log.note);
  const sopChanges = log.protocolRun ? changedSteps(log.protocolRun) : [];
  const facts = [
    log.extra['수행자'],
    log.feed && `${log.feed.mediumLabel ?? '배지 미기록'} · 제거 ${log.feed.removedMl ?? '?'} / 추가 ${log.feed.addedMl ?? '?'} mL`,
    log.morphology && `형태: ${log.morphology}`,
    log.photos.length > 0 && `사진 ${log.photos.length}장`,
    log.cellsPerMl !== null && `생세포 ${formatCount(log.cellsPerMl)} cells/mL`,
    log.viabilityPct !== null && `생존율 ${log.viabilityPct}%`,
    log.passage?.splitRatio && `분주 ${log.passage.splitRatio}`,
    log.extra.sourcePlates && `plate ${log.extra.sourcePlates.split(',').join(', ')}`,
    log.passage?.leftoverHandling && `남은 세포 ${LEFTOVER_LABELS[log.passage.leftoverHandling]}`,
    log.protocolRun?.title,
  ].filter(Boolean);
  return (
    <>
      {facts.length > 0 && (
        <div className="cell-log-facts">
          {facts.map((fact, i) => (
            <span key={i}>{fact}</span>
          ))}
        </div>
      )}
      {(text || !facts.length) && <div className="cell-log-note-text">{text || '—'}</div>}
      {snapshot && <div className="cell-log-facts">사용 조건 스냅샷 기록됨 · 선택한 배양의 기록 목록에서 보기</div>}
      {sopChanges.length > 0 && (
        <div className="cell-log-sop" title={sopChanges.map((s) => `${s.original}\n→ ${s.modified || '생략'}`).join('\n\n')}>
          SOP 변경 {sopChanges.length}단계
        </div>
      )}
    </>
  );
}
interface Props {
  detail: CellLineDetailDto;
  focusNodeId: string | null;
  focusPlateNo?: number;
  onSelectNode(id: string | null, plate?: number): void;
  onChanged(): void;
}
export function LineageView(props: Props) {
  return (
    <ReactFlowProvider>
      <LineageInner {...props} />
    </ReactFlowProvider>
  );
}
function LineageInner({ detail, focusNodeId, focusPlateNo, onSelectNode, onChanged }: Props) {
  const { line, lots, cultures, profiles } = detail;
  const path = `/api/cell-lines/${line.id}`;
  const { data: graphData, error: graphError, loading: graphLoading, reload: reloadGraph } = useApiResource<LineageGraph>(`${path}/lineage`);
  const { data: logsData, error: logsError, loading: logsLoading, reload: reloadLogs } = useApiResource<CellLineLogDto[]>(`${path}/logs`);
  const graph = graphData ?? emptyGraph;
  const logs = logsData ?? emptyLogs;
  const { fitView, getViewport, setViewport, getNodesBounds, getNodes } = useReactFlow();
  /** Fit the graph; when it is too wide to fit at a readable zoom, start from its left end (the stock it grew from). */
  const fitGraph = useCallback(async () => {
    await fitView({ padding: 0.18, maxZoom: 1, minZoom: MIN_FIT_ZOOM });
    const { zoom, y } = getViewport();
    if (zoom <= MIN_FIT_ZOOM + 1e-3) void setViewport({ x: 24 - getNodesBounds(getNodes()).x * zoom, y, zoom });
  }, [fitView, getViewport, setViewport, getNodesBounds, getNodes]);
  const theme = useResolvedTheme();
  const container = useRef<HTMLDivElement>(null);
  const selected =
    focusNodeId ?? cultures.find((c) => c.status === 'active')?.id ?? cultures[0]?.id ?? lots[0]?.id ?? null;
  const lot = lots.find((l) => l.id === selected);
  const culture = cultures.find((c) => c.id === selected);
  const selectedPlate = focusNodeId && culture?.status === 'active' && focusPlateNo !== undefined
    && culture.plates.some((p) => p.no === focusPlateNo && p.status === 'active')
    ? focusPlateNo : undefined;
  const initialFocus = useRef(focusNodeId);
  const selectedDetails = useRef<HTMLDivElement>(null);
  const [hideEnded, setHideEnded] = useState(false);
  const [expanded, setExpanded] = useState(() => new Set(selectedPlate !== undefined && selected ? [selected] : []));
  const [filterCulture, setFilterCulture] = useState('');
  const [filterType, setFilterType] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const filtersId = useId();
  const filterToggle = useRef<HTMLButtonElement>(null);
  const cultureChip = useRef<HTMLButtonElement>(null);
  const typeChip = useRef<HTMLButtonElement>(null);
  const filteredCulture = filterCulture ? cultures.find((c) => c.id === filterCulture) : undefined;
  // An undone operation can remove the selected culture from the available options.
  if (filterCulture && !filteredCulture) setFilterCulture('');
  const filterTypeLabel = filterType ? journalLogTypes.find(([key]) => key === filterType)?.[1] : undefined;
  const closeFilters = () => {
    filterToggle.current?.focus();
    setFiltersOpen(false);
  };
  const [dialog, setDialog] = useState<'lot' | 'culture' | null>(null);
  const [editingOperation, setEditingOperation] = useState<string | null>(null);
  const [thaw, setThaw] = useState<LotDto | null>(null);
  useEffect(() => {
    if (initialFocus.current !== null && initialFocus.current === selected) {
      selectedDetails.current?.scrollIntoView({ block: 'nearest' });
    }
    initialFocus.current = null;
  }, [selected]);
  const selectNode = (id: string | null) => onSelectNode(id || null);
  const visible = useMemo(() => graph.nodes.filter((n) => !hideEnded || n.kind === 'lot' || n.status === 'active'), [graph, hideEnded]);
  const multiPlate = useMemo(
    () => new Map(cultures.filter((c) => c.plates.length > 1).map((c) => [c.id, c.plates])),
    [cultures],
  );
  // Expanded cultures show each vessel; operation edges then leave from the vessels actually used.
  const { plateNodes, flowEdges, plateLinks } = useMemo(() => {
    const plateNodes = visible.flatMap((n) =>
      expanded.has(n.id) ? (multiPlate.get(n.id) ?? []).map((p) => ({ id: `${n.id}#${p.no}`, cultureId: n.id, plate: p })) : [],
    );
    const flowEdges = graph.edges.flatMap((e) => {
      if (!e.sourcePlates.length || !expanded.has(e.source) || !multiPlate.has(e.source)) return [{ edge: e, source: e.source, id: e.id }];
      return e.sourcePlates.map((no) => ({ edge: e, source: `${e.source}#${no}`, id: `${e.id}#${no}` }));
    });
    const plateLinks = plateNodes.map((p) => [p.cultureId, p.id] as [string, string]);
    return { plateNodes, flowEdges, plateLinks };
  }, [visible, multiPlate, expanded, graph.edges]);
  const topology = JSON.stringify([
    [...visible.map((n) => [n.id, 'lineage']), ...plateNodes.map((p) => [p.id, 'plate'])],
    [...flowEdges.map((f) => [f.source, f.edge.target]), ...plateLinks],
  ]);
  const positions = useMemo(() => {
    const g = new dagre.graphlib.Graph();
    g.setGraph({ rankdir: 'LR', nodesep: 24, ranksep: 80, edgesep: 16 });
    g.setDefaultEdgeLabel(() => ({}));
    const [ids, links] = JSON.parse(topology) as [[string, keyof typeof NODE_SIZE][], [string, string][]];
    const included = new Set(ids.map(([id]) => id));
    // dagre writes x/y into the label object, so each node needs its own copy.
    for (const [id, type] of ids) g.setNode(id, { ...NODE_SIZE[type] });
    for (const [source, target] of links) if (included.has(source) && included.has(target)) g.setEdge(source, target);
    dagre.layout(g);
    return new Map(
      ids.map(([id, type]) => {
        const p = g.node(id) as { x: number; y: number };
        return [id, { x: p.x - NODE_SIZE[type].width / 2, y: p.y - NODE_SIZE[type].height / 2 }];
      }),
    );
  }, [topology]);
  const toggle = useCallback(
    (id: string) =>
      setExpanded((old) => {
        const next = new Set(old);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );
  const nodes = useMemo<FlowNode[]>(
    () => [
      ...visible.map((work): StockNode => {
        const lot = lots.find((l) => l.id === work.id);
        const culture = cultures.find((c) => c.id === work.id);
        return {
          id: work.id,
          type: 'lineage',
          selected: selected === work.id && (selectedPlate === undefined || !multiPlate.has(work.id) || !expanded.has(work.id)),
          position: positions.get(work.id)!,
          data: {
            work,
            detail: lot
              ? `${lot.vialsRemaining}/${lot.vialsInitial} vial · ${lot.location || '위치 미정'}`
              : `${culture?.vessel ?? ''} · ${work.lastConfluency != null ? `${work.lastConfluency}%` : '관찰값 없음'}`,
            plates: multiPlate.get(work.id)?.length ?? 1,
            expanded: expanded.has(work.id),
            onToggle: () => toggle(work.id),
          },
        };
      }),
      ...plateNodes.map(
        (p): PlateNode => ({
          id: p.id,
          type: 'plate',
          selected: selected === p.cultureId && selectedPlate === p.plate.no,
          position: positions.get(p.id)!,
          data: { cultureId: p.cultureId, no: p.plate.no, status: p.plate.status },
        }),
      ),
    ],
    [visible, plateNodes, lots, cultures, selected, selectedPlate, positions, multiPlate, expanded, toggle],
  );
  const edges = useMemo<FlowEdge[]>(
    () => [
      ...flowEdges
        .filter((f) => positions.has(f.source) && positions.has(f.edge.target))
        .map(({ edge: e, source, id }) => {
          const name = { thaw: '해동', passage: '계대', freeze: '동결' }[e.kind];
          return {
            id,
            source,
            target: e.target,
            type: 'smoothstep',
            label: e.protocolChanges ? `${name} · 변경 ${e.protocolChanges}` : name,
            className: [e.logId ? 'is-editable' : '', e.protocolChanges ? 'has-protocol-change' : ''].join(' '),
            data: { logId: e.logId },
            interactionWidth: 18,
          };
        }),
      ...plateLinks.map(([source, target]) => ({ id: `plate:${target}`, source, target, type: 'smoothstep', className: 'is-plate-link', data: { logId: null } })),
    ],
    [flowEdges, plateLinks, positions],
  );
  useEffect(() => {
    if (!container.current) return;
    let timer: number | undefined;
    const fit = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void fitGraph(), 60);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(container.current);
    fit();
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [topology, fitGraph]);
  const changed = () => {
    reloadGraph();
    reloadLogs();
    onChanged();
  };
  // A deleted node (undone thaw/passage/freeze) falls back to the default selection.
  useEffect(() => {
    if (focusNodeId && !lot && !culture) onSelectNode(null);
  }, [focusNodeId, lot, culture, onSelectNode]);
  const dialogProps = { line, profiles, onClose: () => setDialog(null), onSaved: changed };
  const ws: LineageWorkspace = { line, profiles, cultures, lots, logs };
  const daily = logs.filter(
    (l) =>
      (!filteredCulture || l.cultureId === filteredCulture.id) &&
      (!filterType || (filterType === 'thaw' ? l.operation === 'thaw' : l.type === filterType && !(filterType === 'note' && l.operation))),
  );
  const operationLog = logs.find((l) => l.id === editingOperation);
  const operationCulture = cultures.find((c) => c.id === operationLog?.cultureId);
  return (
    <div className="cell-workspace">
      {graphError && <LoadError message={`계보: ${graphError}`} onRetry={reloadGraph} />}
      {logsError && <LoadError message={`기록: ${logsError}`} onRetry={reloadLogs} />}
      {((graphLoading && !graphData) || (logsLoading && !logsData)) && <p role="status" className="cell-empty">계보·기록을 불러오는 중…</p>}
      <div className="cell-workspace-columns">
        <div className="cell-workspace-side">
          <QuickRecord
            line={line}
            cultures={cultures}
            lots={lots}
            profiles={profiles}
            selected={selected}
            selectedPlate={selectedPlate}
            onSelect={selectNode}
            onSaved={changed}
            onReceive={() => setDialog('culture')}
          />
          {lot || culture ? (
            <div ref={selectedDetails}>
              <NodeDrawer
                key={selected}
                ws={ws}
                lot={lot}
                culture={culture}
                selectedPlate={selectedPlate}
                onSelect={selectNode}
                onClose={() => selectNode(null)}
                onChanged={changed}
              />
            </div>
          ) : (
            <section className="workbench-panel cell-selection">
              <h3>선택한 배양</h3>
              <p className="cell-empty">계보 또는 기록표에서 배양을 선택하세요.</p>
            </section>
          )}
        </div>
        <div className="cell-workspace-main">
          <section className="workbench-panel cell-ws-graph">
            <div className="cell-panel-heading">
              <h3>배양 계보</h3>
              <label>
                <input type="checkbox" checked={hideEnded} onChange={(e) => setHideEnded(e.target.checked)} /> 종료된 배양 숨기기
              </label>
              <button className={smallBtnCls} onClick={() => void fitGraph()}>
                전체 보기
              </button>
              {multiPlate.size > 0 && (
                <>
                  <button className={smallBtnCls} onClick={() => setExpanded(new Set(multiPlate.keys()))}>
                    plate 모두 펼치기
                  </button>
                  <button className={smallBtnCls} disabled={!expanded.size} onClick={() => setExpanded(new Set())}>
                    모두 접기
                  </button>
                </>
              )}
              <button className={smallBtnCls} onClick={() => setDialog('lot')}>
                <Plus size={13} aria-hidden /> stock 입고
              </button>
              <button className={smallBtnCls} onClick={() => setDialog('culture')}>
                <Plus size={13} aria-hidden /> 배양 상태로 입고
              </button>
            </div>
            <div ref={container} className="cell-graph">
              {graphData && !graph.nodes.length && <div className="cell-graph-empty">stock 또는 배양을 입고하여 계보를 시작하세요.</div>}
              <ReactFlow<FlowNode, FlowEdge>
                colorMode={theme}
                nodes={nodes}
                edges={edges}
                nodeTypes={nodeTypes}
                nodesDraggable={false}
                nodesConnectable={false}
                onNodeClick={(_, n) => {
                  if (n.type !== 'plate') return selectNode(n.id);
                  onSelectNode(n.data.cultureId, n.data.status === 'active' ? n.data.no : undefined);
                }}
                onEdgeClick={(_, e) => {
                  if (e.data?.logId) setEditingOperation(e.data.logId);
                }}
                minZoom={0.1}
                proOptions={{ hideAttribution: true }}
              >
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
          </section>
          <section className="workbench-panel cell-ws-journal">
            <div
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || !filtersOpen || e.defaultPrevented) return;
                e.preventDefault();
                e.stopPropagation();
                closeFilters();
              }}
            >
              <div className="cell-panel-heading">
                <h3>날짜별 기록</h3>
                <span>최신순 · {daily.length}건</span>
                <button
                  ref={filterToggle}
                  type="button"
                  className={`${smallBtnCls} cell-log-filter-toggle`}
                  aria-expanded={filtersOpen}
                  aria-controls={filtersId}
                  data-active={filteredCulture || filterTypeLabel ? '' : undefined}
                  onClick={() => (filtersOpen ? closeFilters() : setFiltersOpen(true))}
                >
                  필터
                </button>
              </div>
              <div className="cell-log-filters" id={filtersId} hidden={!filtersOpen}>
                <select aria-label="배양 필터" className={inputCls} value={filterCulture} onChange={(e) => setFilterCulture(e.target.value)}>
                  <option value="">모든 배양</option>
                  {cultures.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <select aria-label="기록 종류 필터" className={inputCls} value={filterType} onChange={(e) => setFilterType(e.target.value)}>
                  <option value="">모든 기록</option>
                  {journalLogTypes.map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
              {(filteredCulture || filterTypeLabel) && (
                <div className="cell-log-filter-chips">
                  {filteredCulture && (
                    <button
                      ref={cultureChip}
                      type="button"
                      className="cell-chip cell-log-filter-chip"
                      aria-label={`${filteredCulture.label} 해제`}
                      onClick={() => {
                        (typeChip.current ?? filterToggle.current)?.focus();
                        setFilterCulture('');
                      }}
                    >
                      <span>{filteredCulture.label}</span>
                      <X size={12} aria-hidden />
                    </button>
                  )}
                  {filterTypeLabel && (
                    <button
                      ref={typeChip}
                      type="button"
                      className="cell-chip cell-log-filter-chip"
                      aria-label={`${filterTypeLabel} 기록 해제`}
                      onClick={() => {
                        (cultureChip.current ?? filterToggle.current)?.focus();
                        setFilterType('');
                      }}
                    >
                      <span>{filterTypeLabel} 기록</span>
                      <X size={12} aria-hidden />
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="cell-table-scroll">
              <table className="cell-workspace-table cell-journal-table">
                <thead>
                  <tr>
                    <th>시각</th>
                    <th>배양 · P</th>
                    <th className="is-num">Confluency</th>
                    <th>기록</th>
                    <th>수행자 / 메모</th>
                    <th className="is-actions">작업</th>
                  </tr>
                </thead>
                <tbody>
                  {daily.map((l, i) => {
                    const { date, time } = recordDateParts(l.at);
                    const newDay = i === 0 || recordDateParts(daily[i - 1].at).date !== date;
                    return (
                      <Fragment key={l.id}>
                        {newDay && (
                          <tr className="cell-day-row">
                            <th colSpan={6} scope="colgroup">
                              <time dateTime={l.at.slice(0, 10)}>{date}</time>
                            </th>
                          </tr>
                        )}
                        <tr className={selected === l.cultureId ? 'is-selected' : ''} onClick={() => selectNode(l.cultureId)}>
                          <td className="cell-log-date" title={new Date(l.at).toLocaleString('ko-KR')}>
                            <time dateTime={l.at}>{time}</time>
                          </td>
                          <td className="cell-log-culture">
                            <button className="cell-text-button" onClick={() => selectNode(l.cultureId)}>
                              {l.cultureLabel}
                            </button>
                            {!l.cultureLabel.includes(`P${l.culturePassage}`) && <span className="cell-chip">P{l.culturePassage}</span>}
                          </td>
                          <td className="is-num">{l.confluencyPct == null ? <span className="is-empty">—</span> : <strong>{l.confluencyPct}%</strong>}</td>
                          <td>
                            <RecordBadge log={l} />
                          </td>
                          <td className="cell-log-note">
                            <JournalNote log={l} />
                          </td>
                          <td className="is-actions">
                            <RecordActions log={l} ws={ws} onChanged={changed} />
                          </td>
                        </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {logsData && !daily.length && (
              <p className="cell-empty">
                {logs.length ? '필터에 맞는 기록이 없습니다.' : '아직 기록이 없습니다. ‘오늘의 기록’에서 첫 기록을 남기세요.'}
              </p>
            )}
          </section>
        </div>
      </div>
      <section className="workbench-panel">
        <div className="cell-panel-heading">
          <h3>동결 · stock 재고</h3>
          <span>
            남은 {lots.reduce((sum, l) => sum + l.vialsRemaining, 0)} vial · stock {lots.length}개
          </span>
        </div>
        <div className="cell-table-scroll">
          <table className="cell-workspace-table cell-stock-table">
            <thead>
              <tr>
                <th>라벨</th>
                <th>P</th>
                <th className="is-num">남은 / 최초</th>
                <th>보관 위치</th>
                <th>입고 / 동결일</th>
                <th>회복 확인</th>
                <th className="is-actions">작업</th>
              </tr>
            </thead>
            <tbody>
              {lots.map((l) => (
                <tr key={l.id} className={selected === l.id ? 'is-selected' : ''} onClick={() => selectNode(l.id)}>
                  <td>
                    <button className="cell-text-button cell-stock-label" onClick={() => selectNode(l.id)}>
                      {l.label}
                    </button>
                  </td>
                  <td>{l.passage == null ? <span className="is-empty">미정</span> : <span className="cell-chip">P{l.passage}</span>}</td>
                  <td className="is-num">
                    <strong className={l.vialsRemaining ? '' : 'is-empty'}>{l.vialsRemaining}</strong>
                    <span className="is-empty"> / {l.vialsInitial}</span>
                  </td>
                  <td>{l.location ? l.location : <span className="is-empty">위치 미정</span>}</td>
                  <td className="cell-log-date" title={new Date(l.eventAt).toLocaleDateString('ko-KR')}>
                    <strong>{recordDateParts(l.eventAt).date}</strong>
                  </td>
                  <td>
                    {l.recovery ? (
                      <span className="cell-chip" data-tone={{ unverified: undefined, confirmed: 'success', poor: 'danger' }[l.recovery.status]}>
                        {RECOVERY_LABELS[l.recovery.status]}
                      </span>
                    ) : (
                      <span className="is-empty">미기록</span>
                    )}
                  </td>
                  <td className="is-actions">
                    <div className="cell-row-actions">
                      <button
                        className={smallBtnCls}
                        disabled={!l.vialsRemaining}
                        title={!l.vialsRemaining ? '남은 바이알이 없습니다' : '해동'}
                        onClick={() => setThaw(l)}
                      >
                        해동
                      </button>
                      <button className={smallBtnCls} onClick={() => selectNode(l.id)}>
                        정보 · 수정
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!lots.length && <p className="cell-empty">동결 재고가 없습니다. stock을 입고하거나 활성 배양을 동결하세요.</p>}
      </section>
      {dialog === 'lot' && <ReceiveLotDialog {...dialogProps} />}
      {dialog === 'culture' && <ReceiveCultureDialog {...dialogProps} />}
      {operationLog?.operation && operationCulture && (
        <OperationLogDialog log={operationLog} culture={operationCulture} ws={ws} onClose={() => setEditingOperation(null)} onSaved={changed} />
      )}
      {thaw && <ThawDialog line={line} profiles={profiles} lot={thaw} onClose={() => setThaw(null)} onSaved={changed} />}
    </div>
  );
}
