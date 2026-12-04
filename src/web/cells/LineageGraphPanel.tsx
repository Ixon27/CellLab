import { getNodesBounds, getViewportForBounds, ReactFlow, useReactFlow } from '@xyflow/react';
import type { Edge, Node, NodeTypes, Viewport } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import { ChevronDown, LocateFixed, Maximize, Maximize2, Minus, Plus } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Dialog, primaryBtnCls, smallBtnCls, smallGhostBtnCls } from '../components/Dialog';
import { useResolvedTheme } from '../state/theme';
import { readableViewport, reframeViewport, type GraphSize } from './lineage-viewport';

interface Anchor {
  id: string;
  x: number;
  y: number;
}

interface Frame {
  size: GraphSize;
  anchor: Anchor;
}

function nodeAnchor(node: Node): Anchor {
  return { id: node.id, x: node.position.x + (node.width ?? 0) / 2, y: node.position.y + (node.height ?? 0) / 2 };
}

interface Props<N extends Node, E extends Edge> {
  nodes: N[];
  edges: E[];
  nodeTypes: NodeTypes;
  emptyMessage?: string;
  hideEnded: boolean;
  onHideEndedChange(hide: boolean): void;
  displayActions?: ReactNode;
  onReceive(kind: 'lot' | 'culture'): void;
  onActivateNode(node: N): string;
  onActivateEdge(edge: E): void;
}

export function LineageGraphPanel<N extends Node, E extends Edge>({
  nodes, edges, nodeTypes, emptyMessage, hideEnded, onHideEndedChange, displayActions, onReceive, onActivateNode, onActivateEdge,
}: Props<N, E>) {
  const theme = useResolvedTheme();
  const { getViewport, setViewport, zoomIn, zoomOut } = useReactFlow<N, E>();
  const [ready, setReady] = useState(false);
  const [focused, setFocused] = useState(false);
  const [toolsOpen, setToolsOpen] = useState(false);
  const toolsId = useId();
  const toolsButton = useRef<HTMLButtonElement>(null);
  const expandButton = useRef<HTMLButtonElement>(null);
  const inlineMount = useRef<HTMLDivElement>(null);
  const focusMount = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLDivElement>(null);
  // The portal always targets the same host. Moving that host leaves React Flow, its SVG and its store mounted.
  const [host] = useState(() => document.createElement('div'));
  const lastFrame = useRef<Frame | null>(null);
  const inlineView = useRef<(Frame & { viewport: Viewport }) | null>(null);
  const inlineHeight = useRef<number>();
  const chosenOnCanvas = useRef<string>();
  const selected = useMemo(() => nodes.find((node) => node.selected), [nodes]);
  const target = selected ?? nodes[0];
  const anchor = useMemo(() => target && nodeAnchor(target), [target]);

  useLayoutEffect(() => {
    (focused ? focusMount : inlineMount).current?.append(host);
    if (!focused && inlineHeight.current !== undefined) {
      inlineHeight.current = undefined;
      expandButton.current?.focus({ preventScroll: true });
    }
  }, [focused, host]);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element || !ready) return;
    const placeViewport = () => {
      if (!anchor) {
        lastFrame.current = null;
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
        const savedNode = nodes.find((node) => node.id === saved.anchor.id);
        const current = savedNode && nodeAnchor(savedNode);
        void setViewport(current
          ? reframeViewport(saved.viewport, saved.size, size, current.x - saved.anchor.x, current.y - saved.anchor.y)
          : readableViewport(anchor, size));
        return;
      }

      const sameNode = previous?.anchor.id === anchor.id;
      const pickedOnCanvas = chosenOnCanvas.current === anchor.id;
      if (!sameNode) chosenOnCanvas.current = undefined;
      if (!previous || (!sameNode && !pickedOnCanvas)) {
        void setViewport(readableViewport(anchor, size));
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
  }, [anchor, focused, ready, nodes, getViewport, setViewport]);

  const expand = () => {
    if (lastFrame.current) inlineView.current = { ...lastFrame.current, viewport: getViewport() };
    inlineHeight.current = inlineMount.current?.offsetHeight;
    setToolsOpen(false);
    setFocused(true);
  };
  const collapse = () => {
    setToolsOpen(false);
    setFocused(false);
  };
  const recenter = () => {
    const element = canvas.current;
    if (anchor && element) void setViewport(readableViewport(anchor, { width: element.clientWidth, height: element.clientHeight }));
  };
  const fitAll = () => {
    const element = canvas.current;
    if (element && nodes.length) {
      void setViewport(getViewportForBounds(getNodesBounds(nodes), element.clientWidth, element.clientHeight, 0, 1, 0.16));
    }
  };
  const openReceive = (kind: 'lot' | 'culture') => {
    toolsButton.current?.focus({ preventScroll: true });
    setToolsOpen(false);
    onReceive(kind);
  };
  const activateNode = (node: N) => {
    const next = onActivateNode(node);
    chosenOnCanvas.current = next === anchor?.id ? undefined : next;
  };
  const canNavigate = ready && nodes.length > 0;

  return (
    <>
      <section className="workbench-panel cell-ws-graph" aria-label="배양 계보">
        <div ref={inlineMount} style={{ minHeight: focused ? inlineHeight.current : undefined }} />
      </section>
      {focused && (
        <Dialog
          title="배양 계보 크게 보기"
          onClose={collapse}
          footer={(close) => <button type="button" className={primaryBtnCls} onClick={close} autoFocus>완료</button>}
        >
          <div className="cell-graph-focus" ref={focusMount} />
        </Dialog>
      )}
      {createPortal(
        <div className="cell-lineage-graph">
          <div onKeyDown={(event) => {
            if (event.key === 'Escape' && toolsOpen && !focused) {
              event.preventDefault();
              event.stopPropagation();
              setToolsOpen(false);
              toolsButton.current?.focus({ preventScroll: true });
            }
          }}>
            <div className="cell-panel-heading cell-graph-heading">
              {focused ? <span className="cell-graph-heading-title">계보 도구</span> : <h3>배양 계보</h3>}
              <button
                type="button"
                ref={toolsButton}
                className={smallGhostBtnCls}
                aria-expanded={toolsOpen}
                aria-controls={toolsId}
                onClick={() => setToolsOpen((open) => !open)}
              >
                보기 설정 · 입고 <ChevronDown size={13} aria-hidden />
              </button>
              {!focused && (
                <button type="button" ref={expandButton} className={primaryBtnCls} onClick={expand} aria-haspopup="dialog">
                  <Maximize2 size={14} aria-hidden /> 크게 보기
                </button>
              )}
            </div>
            <div className="cell-graph-options" id={toolsId} hidden={!toolsOpen}>
              <div role="group" aria-label="보기 설정">
                <label><input type="checkbox" checked={hideEnded} onChange={(event) => onHideEndedChange(event.target.checked)} /> 종료된 배양 숨기기</label>
                {displayActions}
              </div>
              <div role="group" aria-label="입고">
                <button type="button" className={smallBtnCls} onClick={() => openReceive('lot')}><Plus size={13} aria-hidden /> stock 입고</button>
                <button type="button" className={smallBtnCls} onClick={() => openReceive('culture')}><Plus size={13} aria-hidden /> 배양 상태로 입고</button>
              </div>
            </div>
          </div>
          <div className="cell-graph-navigation" role="group" aria-label="계보 탐색">
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={() => void zoomIn()} aria-label="확대" title="확대"><Plus size={15} aria-hidden /></button>
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={() => void zoomOut()} aria-label="축소" title="축소"><Minus size={15} aria-hidden /></button>
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={fitAll}><Maximize size={14} aria-hidden /> 전체 보기</button>
            <button type="button" className={smallGhostBtnCls} disabled={!canNavigate} onClick={recenter} title={selected?.ariaLabel}>
              <LocateFixed size={14} aria-hidden /> {selected ? '선택 위치' : '읽기 위치'}
            </button>
          </div>
          <div ref={canvas} className="cell-graph" onKeyDownCapture={(event) => {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            const element = event.target;
            if (!(element instanceof Element)) return;
            const id = element.getAttribute('data-id');
            if (!id) return;
            if (element.matches('.react-flow__node')) {
              const node = nodes.find((node) => node.id === id);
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
              onNodeClick={(_, node) => activateNode(node)}
              onEdgeClick={(_, edge) => onActivateEdge(edge)}
              minZoom={0.001}
              zoomOnScroll={canNavigate}
              preventScrolling={canNavigate}
              deleteKeyCode={null}
              proOptions={{ hideAttribution: true }}
            />
          </div>
        </div>,
        host,
      )}
    </>
  );
}
