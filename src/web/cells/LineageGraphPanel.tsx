import { getNodesBounds, getViewportForBounds, ReactFlow, useReactFlow, useStore, useViewport } from '@xyflow/react';
import type { Edge, Node, NodeTypes, Viewport } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ChevronDown, LocateFixed, Maximize, Maximize2, Minus, Plus } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, primaryBtnCls, smallBtnCls, smallGhostBtnCls } from '../components/Dialog';
import { useResolvedTheme } from '../state/theme';
import {
  lineageScreenPoint, lineageZoomLevel, pickLineageNode, placeLineageLabels, readableViewport, readingBranch, reframeViewport,
  type GraphSize, type LineageAnchor,
} from './lineage-viewport';

export interface LineageNodeCaption {
  name: string;
  status: string;
  shortName?: string;
}

type CaptionedNode = Node<{ caption: LineageNodeCaption }>;

interface Frame {
  size: GraphSize;
  anchor: LineageAnchor;
}

function nodeAnchor({ id, position, width = 0, height = 0 }: Node): LineageAnchor {
  return { id, x: position.x + width / 2, y: position.y + height / 2, height };
}

function eventNodeId(target: EventTarget | null) {
  return target instanceof Element ? target.closest('.react-flow__node')?.getAttribute('data-id') ?? undefined : undefined;
}

function GraphAnnotations({
  canvas, nodes, landmarkIds, selected, level,
}: {
  canvas: RefObject<HTMLDivElement>;
  nodes: ReadonlyMap<string, CaptionedNode>;
  landmarkIds: readonly string[];
  selected: CaptionedNode | undefined;
  level: 'compact' | 'far';
}) {
  // Subscribe here, not on React Flow or the layout owner, so a gesture only moves the annotations.
  const viewport = useViewport();
  const width = useStore((state) => state.width);
  const height = useStore((state) => state.height);
  const { getViewport } = useReactFlow();
  const [inspectedId, setInspectedId] = useState<string>();
  const inspectionCard = useRef<HTMLDivElement>(null);
  const [inspectionHeight, setInspectionHeight] = useState(0);
  const byX = useMemo(() => level === 'far'
    ? Array.from(nodes.values(), nodeAnchor).sort((a, b) => a.x - b.x)
    : [], [level, nodes]);
  const nodeDots = useMemo(() => byX.map(({ x, y }) => `M${x},${y}h.01`).join(''), [byX]);
  const landmarks = useMemo(() => {
    const anchors: LineageAnchor[] = selected ? [{ ...nodeAnchor(selected), selected: true }] : [];
    for (const id of landmarkIds) {
      if (id === selected?.id) continue;
      const node = nodes.get(id);
      if (node) anchors.push(nodeAnchor(node));
    }
    return anchors;
  }, [landmarkIds, nodes, selected]);

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const active = element.ownerDocument.activeElement;
    let focused = active?.matches(':focus-visible') && element.contains(active) ? eventNodeId(active) : undefined;
    let hovered: string | undefined;
    setInspectedId(focused);
    const onFocus = (event: FocusEvent) => {
      focused = event.target instanceof Element && event.target.matches(':focus-visible') ? eventNodeId(event.target) : undefined;
      setInspectedId(focused ?? hovered);
    };
    const onBlur = () => {
      focused = undefined;
      setInspectedId(hovered);
    };
    const onLeave = () => {
      hovered = undefined;
      setInspectedId(focused);
    };
    const onMove = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      let id = event.buttons ? undefined : eventNodeId(event.target);
      if (!id && !event.buttons && level === 'far') {
        const rect = element.getBoundingClientRect();
        id = pickLineageNode(byX, { x: event.clientX - rect.left, y: event.clientY - rect.top }, getViewport(), rect);
      }
      if (id === hovered) return;
      hovered = id;
      setInspectedId(hovered ?? focused);
    };
    element.addEventListener('focusin', onFocus, true);
    element.addEventListener('focusout', onBlur, true);
    element.addEventListener('pointermove', onMove);
    element.addEventListener('pointerleave', onLeave);
    return () => {
      element.removeEventListener('focusin', onFocus, true);
      element.removeEventListener('focusout', onBlur, true);
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('pointerleave', onLeave);
    };
  }, [byX, canvas, getViewport, level]);

  const inspected = inspectedId === undefined ? undefined : nodes.get(inspectedId);
  const caption = inspected?.data.caption;
  const inspectionWidth = Math.max(0, Math.min(320, width - 16));
  useLayoutEffect(() => {
    if (inspectionCard.current) setInspectionHeight(inspectionCard.current.offsetHeight);
  }, [caption, inspectionWidth, height]);
  const point = inspected && lineageScreenPoint(nodeAnchor(inspected), viewport);
  const bottom = point && point.y < height / 2;
  const inspection = inspected && point && {
    id: inspected.id,
    point,
    rect: { left: 8, top: bottom ? height - inspectionHeight - 8 : 8, width: inspectionWidth, height: inspectionHeight },
  };
  const labels = level === 'far' ? placeLineageLabels(landmarks, viewport, { width, height }, inspection) : [];
  return (
    <div className="cell-graph-annotations" aria-hidden>
      {level === 'far' && viewport.zoom < 0.14 && (
        <svg className="cell-graph-dots">
          <path d={nodeDots} transform={`translate(${viewport.x} ${viewport.y}) scale(${viewport.zoom})`} />
        </svg>
      )}
      {labels.map(({ id, point, rect }) => {
        const { name, status } = nodes.get(id)!.data.caption;
        return (
          <div key={id} data-selected={id === selected?.id || undefined}>
            <span className="cell-graph-pin" style={{ left: point.x, top: point.y }} />
            <div className="cell-graph-caption" style={rect}><strong>{name}</strong><span>{status}</span></div>
          </div>
        );
      })}
      {inspection && caption && (
        <>
          <span className="cell-graph-pin cell-graph-pin-active" style={{ left: inspection.point.x, top: inspection.point.y }} />
          <div className="cell-graph-caption cell-graph-inspection" ref={inspectionCard}
            style={{ left: 8, width: inspectionWidth, maxHeight: height - 16, [bottom ? 'bottom' : 'top']: 8 }}>
            <strong>{caption.name}</strong><span>{caption.status}</span>
          </div>
        </>
      )}
    </div>
  );
}

function ZoomReadout() {
  const percent = useStore((state) => Math.round(state.transform[2] * 100));
  return <span className="cell-graph-zoom" title="현재 배율" aria-label={`현재 배율 ${percent}%`}>{percent}%</span>;
}

interface Props<N extends CaptionedNode, E extends Edge> {
  nodes: N[];
  edges: E[];
  nodeTypes: NodeTypes;
  id: string;
  headingId: string;
  landmarkIds: readonly string[];
  hiddenSelection?: string;
  emptyMessage?: string;
  hideEnded: boolean;
  onHideEndedChange(hide: boolean): void;
  displayActions?: ReactNode;
  onReceive(kind: 'lot' | 'culture'): void;
  onShowSelection?: () => void;
  selectionControls: string;
  onShowJournal(): void;
  journalControls: string;
  onActivateNode(node: N, keepViewport: (id: string) => void): void;
  onActivateEdge(edge: E): void;
}

export function LineageGraphPanel<N extends CaptionedNode, E extends Edge>({
  nodes, edges, nodeTypes, emptyMessage, id, headingId, landmarkIds, hiddenSelection, hideEnded, onHideEndedChange, displayActions, onReceive,
  onShowSelection, selectionControls, onShowJournal, journalControls, onActivateNode, onActivateEdge,
}: Props<N, E>) {
  const theme = useResolvedTheme();
  const { getViewport, setViewport, zoomIn, zoomOut } = useReactFlow<N, E>();
  const zoomLevel = useStore((state) => lineageZoomLevel(state.transform[2]));
  const overview = zoomLevel === 'detail' ? undefined : zoomLevel;
  const [ready, setReady] = useState(false);
  const [focused, setFocused] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [receiveOpen, setReceiveOpen] = useState(false);
  const toolsId = useId();
  const receiveId = useId();
  const toolsButton = useRef<HTMLButtonElement>(null);
  const receiveButton = useRef<HTMLButtonElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const graphHeading = useRef<HTMLHeadingElement>(null);
  const inlineMount = useRef<HTMLDivElement>(null);
  const focusMount = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  // The portal always targets the same host. Moving that host leaves React Flow, its SVG and its store mounted.
  const [host] = useState(() => document.createElement('div'));
  const lastFrame = useRef<Frame | null>(null);
  const manualCamera = useRef(false);
  const inlineView = useRef<(Frame & { viewport: Viewport; manual: boolean }) | null>(null);
  const inlineHeight = useRef<number>();
  const returnToSelection = useRef(false);
  const chosenOnCanvas = useRef<string>();
  const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const selected = useMemo(() => nodes.find((node) => node.selected), [nodes]);
  const target = selected ?? nodes[0];
  const anchor = useMemo(() => target && nodeAnchor(target), [target]);
  const branch = useMemo(() => target && readingBranch(target, nodesById, edges), [target, nodesById, edges]);

  useLayoutEffect(() => {
    (focused ? focusMount : inlineMount).current?.append(host);
  }, [focused, host]);

  useLayoutEffect(() => {
    if (!focused && inlineHeight.current !== undefined) {
      inlineHeight.current = undefined;
      if (returnToSelection.current) {
        returnToSelection.current = false;
        // The dialog restores its trigger in a microtask on unmount.
        if (onShowSelection) requestAnimationFrame(onShowSelection);
      } else {
        expandButton.current?.focus({ preventScroll: true });
      }
    }
  }, [focused, onShowSelection]);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || !ready) return;
    const placeViewport = () => {
      if (!anchor || !branch) {
        lastFrame.current = null;
        manualCamera.current = false;
        if (!focused) inlineView.current = null;
        return;
      }
      const size = { width: element.clientWidth, height: element.clientHeight };
      if (!size.width || !size.height) return;
      const previous = lastFrame.current;
      lastFrame.current = { size, anchor };

      if (!focused && inlineView.current) {
        const saved = inlineView.current;
        inlineView.current = null;
        manualCamera.current = saved.manual;
        const savedNode = nodesById.get(saved.anchor.id);
        const current = savedNode && nodeAnchor(savedNode);
        void setViewport(current
          ? reframeViewport(saved.viewport, saved.size, size, current.x - saved.anchor.x, current.y - saved.anchor.y)
          : readableViewport(branch, size));
        return;
      }

      const sameNode = previous?.anchor.id === anchor.id;
      const pickedOnCanvas = chosenOnCanvas.current === anchor.id;
      if (!sameNode) chosenOnCanvas.current = undefined;
      if ((!sameNode && !pickedOnCanvas) || !previous) manualCamera.current = false;
      if (!previous || !manualCamera.current) {
        void setViewport(readableViewport(branch, size));
        return;
      }
      const dx = sameNode ? anchor.x - previous.anchor.x : 0;
      const dy = sameNode ? anchor.y - previous.anchor.y : 0;
      if (dx || dy || size.width !== previous.size.width || size.height !== previous.size.height) {
        void setViewport(reframeViewport(getViewport(), previous.size, size, dx, dy));
      }
    };
    placeViewport();
    const observer = new ResizeObserver(placeViewport);
    observer.observe(element);
    return () => observer.disconnect();
  }, [anchor, branch, focused, ready, nodesById, getViewport, setViewport]);

  const expand = () => {
    if (lastFrame.current) inlineView.current = { ...lastFrame.current, viewport: getViewport(), manual: manualCamera.current };
    manualCamera.current = true;
    inlineHeight.current = inlineMount.current?.offsetHeight;
    setToolsOpen(false);
    setReceiveOpen(false);
    setFocused(true);
  };
  const collapse = () => {
    setToolsOpen(false);
    setReceiveOpen(false);
    setFocused(false);
  };
  const recenter = () => {
    const element = canvas.current;
    if (branch && element) {
      manualCamera.current = false;
      void setViewport(readableViewport(branch, { width: element.clientWidth, height: element.clientHeight }));
    }
  };
  const fitAll = () => {
    const element = canvas.current;
    if (element && nodes.length) {
      manualCamera.current = true;
      void setViewport(getViewportForBounds(getNodesBounds(nodes), element.clientWidth, element.clientHeight, 0, 1, 0.16));
    }
  };
  const openReceive = (kind: 'lot' | 'culture') => {
    receiveButton.current?.focus({ preventScroll: true });
    setReceiveOpen(false);
    onReceive(kind);
  };
  const activateNode = (node: N) => {
    onActivateNode(node, (id) => {
      manualCamera.current = true;
      chosenOnCanvas.current = id === anchor?.id ? undefined : id;
    });
  };
  const canNavigate = ready && nodes.length > 0;
  const revealSelection = () => {
    onHideEndedChange(false);
    graphHeading.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <section id={id} className="workbench-panel cell-ws-graph" aria-label="배양 계보">
        <div ref={inlineMount} style={{ minHeight: focused ? inlineHeight.current : undefined }} />
      </section>
      {focused && (
        <Dialog
          title="배양 계보 크게 보기"
          onClose={collapse}
          footer={(close) => (
            <>
              {onShowSelection && (
                <button type="button" className={smallBtnCls} aria-controls={selectionControls} onClick={() => {
                  returnToSelection.current = true;
                  close();
                }}>
                  선택 상세 보기
                </button>
              )}
              <button type="button" className={primaryBtnCls} onClick={close} autoFocus>완료</button>
            </>
          )}
        >
          <div className="cell-graph-focus" ref={focusMount} />
        </Dialog>
      )}
      {createPortal(
        <div className="cell-lineage-graph">
          <div onKeyDown={(event) => {
            if (event.key === 'Escape' && (toolsOpen || receiveOpen)) {
              event.preventDefault();
              event.stopPropagation();
              (receiveOpen ? receiveButton : toolsButton).current?.focus({ preventScroll: true });
              setToolsOpen(false);
              setReceiveOpen(false);
            }
          }}>
            <div className="cell-panel-heading cell-graph-heading">
              <h3 ref={graphHeading} id={headingId} tabIndex={-1}>{focused ? '계보 도구' : '배양 계보'}</h3>
              <button
                type="button"
                ref={toolsButton}
                className={smallGhostBtnCls}
                aria-expanded={toolsOpen}
                aria-controls={toolsId}
                onClick={() => {
                  setToolsOpen(!toolsOpen);
                  setReceiveOpen(false);
                }}
              >
                보기 설정 <ChevronDown size={13} aria-hidden />
              </button>
              <button
                type="button"
                ref={receiveButton}
                className={smallBtnCls}
                aria-expanded={receiveOpen}
                aria-controls={receiveId}
                onClick={() => {
                  setReceiveOpen(!receiveOpen);
                  setToolsOpen(false);
                }}
              >
                <Plus size={13} aria-hidden /> 입고
              </button>
              {!focused && (
                <button type="button" ref={expandButton} className={primaryBtnCls} onClick={expand} aria-haspopup="dialog">
                  <Maximize2 size={14} aria-hidden /> 큰 창에서 보기
                </button>
              )}
            </div>
            <div role="group" aria-label="보기 설정" className="cell-graph-options" id={toolsId} hidden={!toolsOpen}>
              <label><input type="checkbox" checked={hideEnded} onChange={(event) => onHideEndedChange(event.target.checked)} /> 종료된 배양 숨기기</label>
              {displayActions}
            </div>
            <div role="group" aria-label="입고" className="cell-graph-options" id={receiveId} hidden={!receiveOpen}>
              <button type="button" className={smallBtnCls} onClick={() => openReceive('lot')}><Plus size={13} aria-hidden /> stock 입고</button>
              <button type="button" className={smallBtnCls} onClick={() => openReceive('culture')}><Plus size={13} aria-hidden /> 배양 상태로 입고</button>
            </div>
          </div>
          <div className="cell-graph-tool-track"><div className="cell-graph-navigation cell-control-glass" role="group" aria-label="계보 탐색">
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={() => { manualCamera.current = true; void zoomOut(); }} aria-label="축소" title="축소"><Minus size={15} aria-hidden /></button>
            <ZoomReadout />
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={() => { manualCamera.current = true; void zoomIn(); }} aria-label="확대" title="확대"><Plus size={15} aria-hidden /></button>
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={recenter} title={selected?.ariaLabel}>
              <LocateFixed size={14} aria-hidden /> 선택 주변 보기
            </button>
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={fitAll}><Maximize size={14} aria-hidden /> 전체 계보 맞춤</button>
            {!focused && onShowSelection && (
              <button
                type="button"
                className={`${smallBtnCls} cell-jump-to-selection`}
                aria-controls={selectionControls}
                onClick={onShowSelection}
              >
                선택 상세 보기
              </button>
            )}
            {!focused && (
              <button type="button" className={smallGhostBtnCls} aria-controls={journalControls} onClick={onShowJournal}>
                날짜별 기록으로 이동
              </button>
            )}
          </div></div>
          {hideEnded && (
            <div className="cell-graph-filter-status">
              <span className="cell-chip" data-tone="accent">종료된 배양 숨김</span>
              {hiddenSelection && (
                <div className="cell-hidden-selection">
                  <span>선택 항목: <strong>{hiddenSelection}</strong></span>
                  <button type="button" className={smallBtnCls} onClick={revealSelection}>필터로 숨겨짐 · 계보에서 보기</button>
                </div>
              )}
            </div>
          )}
          <div ref={canvas} className="cell-graph" data-overview={overview} onWheelCapture={(event) => {
            // Chromium can scroll the page on the compositor before dispatching a wheel event.
            // If that moved the canvas under the pointer, don't apply the same delta again as zoom.
            if (!event.cancelable) event.stopPropagation();
          }} onKeyDownCapture={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            const element = event.target;
            if (!(element instanceof Element)) return;
            const id = element.getAttribute('data-id');
            if (!id) return;
            if (element.matches('.react-flow__node')) {
              const node = nodesById.get(id);
              if (!node) return;
              event.preventDefault();
              event.stopPropagation();
              activateNode(node);
            } else if (element.matches('.react-flow__edge.is-editable')) {
              const edge = edges.find((edge) => edge.id === id);
              if (!edge) return;
              event.preventDefault();
              event.stopPropagation();
              onActivateEdge(edge);
            }
          }}>
            {emptyMessage && <p className="cell-graph-empty" role="status">{emptyMessage}</p>}
            <ReactFlow<N, E>
              colorMode={theme}
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              nodesDraggable={false}
              nodesConnectable={false}
              onInit={() => setReady(true)}
              onMoveStart={(event) => { if (event) manualCamera.current = true; }}
              onNodeClick={(_, node) => activateNode(node)}
              onEdgeClick={(_, edge) => onActivateEdge(edge)}
              minZoom={0.001}
              panOnScroll={false}
              zoomOnScroll={canNavigate}
              preventScrolling={canNavigate}
              deleteKeyCode={null}
              proOptions={{ hideAttribution: true }}
            />
            {overview && <GraphAnnotations canvas={canvas} nodes={nodesById} landmarkIds={landmarkIds} selected={selected} level={overview} />}
          </div>
        </div>,
        host,
      )}
    </>
  );
}
