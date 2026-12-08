import { getNodesBounds, MiniMap, ReactFlow, useReactFlow, useStore } from '@xyflow/react';
import type { Edge, Node, NodeTypes, Viewport, XYPosition } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ChevronDown, LocateFixed, Maximize, Maximize2, Minus, Plus } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, primaryBtnCls, smallBtnCls, smallGhostBtnCls } from '../components/Dialog';
import { useResolvedTheme } from '../state/theme';
import { MIN_LINEAGE_ZOOM, overviewViewport, readableViewport, readingBranch, reframeViewport, type GraphSize } from './lineage-viewport';

type CameraMode = 'branch' | 'all' | 'manual';

interface Frame {
  size: GraphSize;
  anchor: ReturnType<typeof nodeAnchor>;
}

function nodeAnchor({ id, position, width = 0, height = 0 }: Node) {
  return { id, x: position.x + width / 2, y: position.y + height / 2 };
}

function ZoomReadout({ host }: { host: HTMLElement }) {
  // Only this readout subscribes to zoom. One inherited unit keeps text in its own card at screen size.
  const zoom = useStore((state) => state.transform[2]);
  useLayoutEffect(() => { host.style.setProperty('--cell-graph-pixel', (1 / zoom) + 'px'); }, [host, zoom]);
  const percent = Math.round(zoom * 100);
  return <span className="cell-graph-zoom" title="현재 배율" aria-label={`현재 배율 ${percent}%`}>{percent}%</span>;
}

interface Props<N extends Node, E extends Edge> {
  nodes: N[];
  edges: E[];
  nodeTypes: NodeTypes;
  id: string;
  headingId: string;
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

export function LineageGraphPanel<N extends Node, E extends Edge>({
  nodes, edges, nodeTypes, emptyMessage, id, headingId, hiddenSelection, hideEnded, onHideEndedChange, displayActions, onReceive,
  onShowSelection, selectionControls, onShowJournal, journalControls, onActivateNode, onActivateEdge,
}: Props<N, E>) {
  const theme = useResolvedTheme();
  const { getViewport, setViewport, zoomIn, zoomOut } = useReactFlow<N, E>();
  const compact = useStore((state) => state.transform[2] < 0.84);
  const atMinimum = useStore((state) => state.transform[2] <= MIN_LINEAGE_ZOOM + 1e-6);
  const [needsMap, setNeedsMap] = useState(false);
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
  const mode = useRef<CameraMode>('branch');
  const inlineView = useRef<(Frame & { viewport: Viewport; mode: CameraMode }) | null>(null);
  const inlineHeight = useRef<number>();
  const returnToSelection = useRef(false);
  const chosenOnCanvas = useRef<string>();
  const nodesById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
  const bounds = useMemo(() => nodes.length ? getNodesBounds(nodes) : undefined, [nodes]);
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
      if (!anchor || !branch || !bounds) {
        lastFrame.current = null;
        mode.current = 'branch';
        setNeedsMap(false);
        if (!focused) inlineView.current = null;
        return;
      }
      const size = { width: element.clientWidth, height: element.clientHeight };
      if (!size.width || !size.height) return;
      const all = overviewViewport(bounds, size, anchor);
      setNeedsMap(all.needsMap);
      const previous = lastFrame.current;
      lastFrame.current = { size, anchor };

      if (!focused && inlineView.current) {
        const saved = inlineView.current;
        inlineView.current = null;
        mode.current = saved.mode;
        const savedNode = nodesById.get(saved.anchor.id);
        const current = savedNode && nodeAnchor(savedNode);
        void setViewport(saved.mode === 'all' ? all.viewport : current
          ? reframeViewport(saved.viewport, saved.size, size, current.x - saved.anchor.x, current.y - saved.anchor.y)
          : readableViewport(branch, size));
        return;
      }

      const sameNode = previous?.anchor.id === anchor.id;
      const pickedOnCanvas = chosenOnCanvas.current === anchor.id;
      if (!sameNode) chosenOnCanvas.current = undefined;
      if ((!sameNode && !pickedOnCanvas) || !previous) mode.current = 'branch';
      if (!previous || mode.current !== 'manual') {
        void setViewport(mode.current === 'all' ? all.viewport : readableViewport(branch, size));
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
  }, [anchor, bounds, branch, focused, ready, nodesById, getViewport, setViewport]);

  const expand = () => {
    if (lastFrame.current) inlineView.current = { ...lastFrame.current, viewport: getViewport(), mode: mode.current };
    if (mode.current !== 'all') mode.current = 'manual';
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
      mode.current = 'branch';
      void setViewport(readableViewport(branch, { width: element.clientWidth, height: element.clientHeight }));
    }
  };
  const fitAll = () => {
    const element = canvas.current;
    if (element && bounds && anchor) {
      mode.current = 'all';
      void setViewport(overviewViewport(bounds, { width: element.clientWidth, height: element.clientHeight }, anchor).viewport);
    }
  };
  const moveMap = (point: XYPosition) => {
    const element = canvas.current;
    if (!element || !bounds) return;
    mode.current = 'manual';
    void setViewport(overviewViewport(bounds, { width: element.clientWidth, height: element.clientHeight }, point, getViewport().zoom).viewport);
  };
  const openReceive = (kind: 'lot' | 'culture') => {
    receiveButton.current?.focus({ preventScroll: true });
    setReceiveOpen(false);
    onReceive(kind);
  };
  const activateNode = (node: N) => {
    onActivateNode(node, (id) => {
      mode.current = 'manual';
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
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate || atMinimum} onClick={() => { mode.current = 'manual'; void zoomOut(); }} aria-label="축소" title={atMinimum ? '이름을 읽을 수 있는 최소 배율' : '축소'}><Minus size={15} aria-hidden /></button>
            <ZoomReadout host={host} />
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={() => { mode.current = 'manual'; void zoomIn(); }} aria-label="확대" title="확대"><Plus size={15} aria-hidden /></button>
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={recenter} title={selected?.ariaLabel}>
              <LocateFixed size={14} aria-hidden /> 선택 주변 보기
            </button>
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={fitAll}><Maximize size={14} aria-hidden /> {needsMap ? '전체 지도 보기' : '전체 계보 맞춤'}</button>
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
          <div ref={canvas} className="cell-graph" data-compact={compact || undefined} role="region" aria-label="계보 도면" tabIndex={needsMap && compact ? 0 : undefined} onWheelCapture={(event) => {
            // Chromium can scroll the page on the compositor before dispatching a wheel event.
            // If that moved the canvas under the pointer, don't apply the same delta again as zoom.
            if (!event.cancelable) event.stopPropagation();
          }} onKeyDownCapture={(event) => {
            if (event.target === event.currentTarget && needsMap && compact) {
              const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft');
              const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp');
              if (dx || dy) {
                event.preventDefault();
                const { x, y, zoom } = getViewport();
                const { clientWidth, clientHeight } = event.currentTarget;
                moveMap({ x: (clientWidth * (0.5 + dx / 2) - x) / zoom, y: (clientHeight * (0.5 + dy / 2) - y) / zoom });
                return;
              }
            }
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
              onMoveStart={(event) => { if (event) mode.current = 'manual'; }}
              onNodeClick={(_, node) => activateNode(node)}
              onEdgeClick={(_, edge) => onActivateEdge(edge)}
              minZoom={MIN_LINEAGE_ZOOM}
              panOnScroll={false}
              zoomOnScroll={canNavigate}
              preventScrolling={canNavigate}
              deleteKeyCode={null}
              proOptions={{ hideAttribution: true }}
            />
          </div>
          {needsMap && compact && (
            <div className="cell-map-strip" onPointerDownCapture={() => { mode.current = 'manual'; }}>
              <MiniMap<N> style={{ width: 152, height: 54 }} ariaLabel="전체 계보 위치 지도" pannable
                nodeColor="var(--pr-fg-muted)" maskColor="var(--pr-hover)" maskStrokeColor="var(--pr-accent)" maskStrokeWidth={2}
                onClick={(_, point) => moveMap(point)} />
              <div><strong>전체 지도</strong><p>파란 테두리가 현재 범위입니다. 지도를 누르거나 도면에서 방향키로 이동하세요.</p></div>
            </div>
          )}
        </div>,
        host,
      )}
    </>
  );
}
