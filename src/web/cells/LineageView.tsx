import dagre from '@dagrejs/dagre';
import { Handle, Position, ReactFlowProvider } from '@xyflow/react';
import type { Edge, Node, NodeProps } from '@xyflow/react';
import { FlaskConical, TestTube, X } from 'lucide-react';
import { Fragment, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { CellLineDetailDto, CellLineLogDto, LotDto } from '../../shared/cell-line';
import type { LineageGraph, LineageNode } from '../../shared/lineage';
import { PLATE_STATUS_LABELS, RECOVERY_LABELS, type PlateStatus } from '../../shared/culture-operations';
import { inputCls, primaryBtnCls, smallBtnCls } from '../components/Dialog';
import { LoadError } from '../components/Workbench';
import { useApiResource } from '../state/useApiResource';
import { LineageGraphPanel } from './LineageGraphPanel';
import { CULTURE_STATUS_LABELS, NodeDrawer } from './NodeDrawer';
import { ReceiveCultureDialog, ReceiveLotDialog, ThawDialog } from './dialogs/CultureDialogs';
import { JournalNote } from './JournalNote';
import { logLabels, OperationLogDialog, RecordActions, type LineageWorkspace } from './RecordActions';
import { recordDateParts, RecordBadge } from './record-display';
import './lineage-workspace.css';

type StockNode = Node<{ work: LineageNode; status: string; detail: string | null; plates: number; expanded: boolean; onToggle(): void }, 'lineage'>;
type PlateNode = Node<{ cultureId: string; no: number; status: PlateStatus }, 'plate'>;
type FlowNode = StockNode | PlateNode;
/** An edge carries the record of the operation that drew it, so clicking it opens that record. */
type FlowEdge = Edge<{ logId: string | null }>;
const NODE_SIZE = { lineage: { width: 232, height: 104 }, plate: { width: 144, height: 44 } } as const;
const emptyGraph: LineageGraph = { nodes: [], edges: [] };
const emptyLogs: CellLineLogDto[] = [];
const journalLogTypes = Object.entries({ thaw: '해동', ...logLabels });
function StockCard({ data, selected }: NodeProps<StockNode>) {
  const n = data.work;
  return (
    <div className={`cell-graph-node ${selected ? 'is-selected' : ''}`}>
      <Handle type="target" position={Position.Left} />
      <strong title={n.label}>{n.label}</strong>
      <div className="cell-node-meta">
        {n.kind === 'lot' ? <TestTube size={12} aria-hidden /> : <FlaskConical size={12} aria-hidden />}
        <span aria-hidden className={`cell-status-dot status-${n.status}`} />
        <span className="cell-node-status" title={data.status}>{data.status}</span>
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
            aria-label={`${n.label} · ${data.expanded ? 'plate 접기' : 'plate별로 펼치기'}`}
            onClick={(e) => {
              e.stopPropagation();
              data.onToggle();
            }}
          >
            {data.expanded ? '▾ 접기' : `▸ ${data.plates}개`}
          </button>
        )}
      </div>
      {data.detail && <p title={data.detail}>{data.detail}</p>}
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
  const selected =
    focusNodeId ?? cultures.find((c) => c.status === 'active')?.id ?? cultures[0]?.id ?? lots[0]?.id ?? null;
  const lot = lots.find((l) => l.id === selected);
  const culture = cultures.find((c) => c.id === selected);
  const selectedPlate = focusNodeId && culture?.status === 'active' && focusPlateNo !== undefined
    && culture.plates.some((p) => p.no === focusPlateNo && p.status === 'active')
    ? focusPlateNo : undefined;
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
    if (selected && selectedPlate !== undefined) {
      setExpanded((old) => old.has(selected) ? old : new Set([...old, selected]));
    }
  }, [selected, selectedPlate]);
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
  const topology = useMemo(() => JSON.stringify([
    [...visible.map((n) => [n.id, 'lineage']), ...plateNodes.map((p) => [p.id, 'plate'])],
    [...flowEdges.map((f) => [f.source, f.edge.target]), ...plateLinks],
  ]), [visible, plateNodes, flowEdges, plateLinks]);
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
  const culturesById = useMemo(() => new Map(cultures.map((culture) => [culture.id, culture])), [cultures]);
  const lotsById = useMemo(() => new Map(lots.map((lot) => [lot.id, lot])), [lots]);
  const plateId = selectedPlate === undefined ? null : `${selected}#${selectedPlate}`;
  const selectedCanvasId = plateId && positions.has(plateId) ? plateId : selected;
  const nodes = useMemo<FlowNode[]>(
    () => [
      ...visible.map((work): StockNode => {
        const lot = lotsById.get(work.id);
        const state = work.kind === 'lot' ? '바이알' : CULTURE_STATUS_LABELS[work.status as keyof typeof CULTURE_STATUS_LABELS];
        const status = `${work.passage == null ? '계대 미정' : `P${work.passage}`} · ${state}`;
        const detail = lot
          ? `${lot.vialsRemaining}/${lot.vialsInitial} vial${lot.location ? ` · ${lot.location}` : ''}`
          : work.lastConfluency == null ? null : `덮임률 ${work.lastConfluency}%`;
        return {
          id: work.id,
          type: 'lineage',
          ...NODE_SIZE.lineage,
          ariaLabel: `${work.label} · ${status}${detail ? ` · ${detail}` : ''}`,
          selected: work.id === selectedCanvasId,
          position: positions.get(work.id)!,
          data: {
            work,
            status,
            detail,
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
          ...NODE_SIZE.plate,
          ariaLabel: `${culturesById.get(p.cultureId)?.label} · plate ${p.plate.no} · ${PLATE_STATUS_LABELS[p.plate.status]}`,
          selected: p.id === selectedCanvasId,
          position: positions.get(p.id)!,
          data: { cultureId: p.cultureId, no: p.plate.no, status: p.plate.status },
        }),
      ),
    ],
    [visible, plateNodes, lotsById, culturesById, selectedCanvasId, positions, multiPlate, expanded, toggle],
  );
  const baseEdges = useMemo<FlowEdge[]>(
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
            ariaLabel: e.logId ? `${name} 기록 열기` : name,
            focusable: Boolean(e.logId),
            ariaRole: e.logId ? 'button' : undefined,
            className: [e.logId ? 'is-editable' : '', e.protocolChanges ? 'has-protocol-change' : ''].join(' ').trim(),
            data: { logId: e.logId },
            interactionWidth: 18,
          };
        }),
      ...plateLinks.map(([source, target]) => ({
        id: `plate:${target}`, source, target, type: 'smoothstep', focusable: false, data: { logId: null },
        className: 'is-plate-link',
      })),
    ],
    [flowEdges, plateLinks, positions],
  );
  const edges = useMemo(() => {
    if (!selectedCanvasId || !positions.has(selectedCanvasId)) return baseEdges;
    return baseEdges.map(edge => edge.source === selectedCanvasId || edge.target === selectedCanvasId
      ? { ...edge, className: `is-adjacent ${edge.className}`.trimEnd() }
      : edge);
  }, [baseEdges, selectedCanvasId, positions]);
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
  let previousDay: string | undefined;
  return (
    <div className="cell-workspace">
      {graphError && <LoadError message={`계보: ${graphError}`} onRetry={reloadGraph} />}
      {logsError && <LoadError message={`기록: ${logsError}`} onRetry={reloadLogs} />}
      {((graphLoading && !graphData) || (logsLoading && !logsData)) && <p role="status" className="cell-empty">계보·기록을 불러오는 중…</p>}
      <div className="cell-workspace-columns">
        <LineageGraphPanel
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          emptyMessage={graphData && !nodes.length
            ? graph.nodes.length ? '표시할 배양이 없습니다. 종료된 배양 숨기기를 해제하세요.' : 'stock 또는 배양을 입고하여 계보를 시작하세요.'
            : undefined}
          hideEnded={hideEnded}
          onHideEndedChange={setHideEnded}
          displayActions={multiPlate.size > 0 && (
            <>
              <button type="button" className={smallBtnCls} onClick={() => setExpanded(new Set(multiPlate.keys()))}>
                plate 모두 펼치기
              </button>
              <button type="button" className={smallBtnCls} disabled={!expanded.size} onClick={() => setExpanded(new Set())}>
                모두 접기
              </button>
            </>
          )}
          onReceive={setDialog}
          onActivateNode={(node) => {
            if (node.type !== 'plate') {
              selectNode(node.id);
              return node.id;
            }
            const plate = node.data.status === 'active' ? node.data.no : undefined;
            onSelectNode(node.data.cultureId, plate);
            return plate === undefined ? node.data.cultureId : node.id;
          }}
          onActivateEdge={(edge) => {
            if (edge.data?.logId) setEditingOperation(edge.data.logId);
          }}
        />
        <div className="cell-workspace-side nokey">
          {lot || culture ? (
            <NodeDrawer
              key={plateId ?? selected}
              ws={ws}
              logsState={logsData ? 'ready' : logsError ? 'error' : 'loading'}
              lot={lot}
              culture={culture}
              selectedPlate={selectedPlate}
              onSelect={selectNode}
              onClose={() => selectNode(null)}
              onChanged={changed}
            />
          ) : (
            <section className="workbench-panel cell-selection">
              <h3>선택한 배양</h3>
              {cultures.length || lots.length ? <p className="cell-help">계보 또는 기록표에서 대상을 선택하세요.</p> : (
                <>
                  <p className="cell-help">아직 등록된 배양이나 바이알이 없습니다.</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="button" className={primaryBtnCls} onClick={() => setDialog('culture')}>배양 상태로 입고</button>
                    <button type="button" className={smallBtnCls} onClick={() => setDialog('lot')}>stock 입고</button>
                  </div>
                </>
              )}
            </section>
          )}
        </div>
        {/* Keep React Flow's window-level Space shortcut out of the journal and its native disclosures. */}
        <section className="workbench-panel cell-ws-journal nokey">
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
          <div className="cell-table-scroll" role="region" aria-label="날짜별 기록 표" tabIndex={0}>
            <table className="cell-workspace-table cell-journal-table">
              <thead>
                <tr>
                  <th>시각</th>
                  <th>배양 · P</th>
                  <th className="is-num">Confluency</th>
                  <th>기록</th>
                  <th>메모 · 수행자</th>
                  <th className="is-actions">작업</th>
                </tr>
              </thead>
              <tbody>
                {daily.map((l) => {
                  const { date, time } = recordDateParts(l.at);
                  const newDay = previousDay !== date;
                  previousDay = date;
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
      <section className="workbench-panel">
        <div className="cell-panel-heading">
          <h3>동결 · stock 재고</h3>
          <span>
            남은 {lots.reduce((sum, l) => sum + l.vialsRemaining, 0)} vial · stock {lots.length}개
          </span>
        </div>
        <div className="cell-table-scroll" role="region" aria-label="동결 · stock 재고 표" tabIndex={0}>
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
