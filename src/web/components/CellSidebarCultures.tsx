import { ChevronRight } from 'lucide-react';
import { useId, useMemo } from 'react';
import { Link } from 'wouter';
import type { CultureDto } from '../../shared/cell-line';
import { cellHref } from '../state/cellLibraryNavigation';

interface LineDisclosure {
  selectedLine: string | null;
  selectedNode: string | null;
  expandedLine: string | null;
}

export function followSidebarSelection(disclosure: LineDisclosure, selectedLine: string | null, selectedNode: string | null): LineDisclosure {
  if (disclosure.selectedLine === selectedLine && disclosure.selectedNode === selectedNode) return disclosure;
  // Query, tab and plate changes, or clearing a record, do not reopen a manually collapsed line.
  return {
    selectedLine,
    selectedNode,
    expandedLine: disclosure.selectedLine !== selectedLine || selectedNode ? selectedLine : disclosure.expandedLine,
  };
}

type SidebarCulture = Pick<CultureDto, 'id' | 'label' | 'passage' | 'status'>;

export function CellSidebarCultures({ cultures, lineId, nodeId, q, endedOpen, onToggleEnded }: {
  cultures: readonly SidebarCulture[];
  lineId: string;
  nodeId: string | null;
  q: string;
  endedOpen: boolean;
  onToggleEnded(): void;
}) {
  const endedId = useId();
  const { active, ended } = useMemo(() => {
    const active: SidebarCulture[] = [];
    const ended: SidebarCulture[] = [];
    for (const culture of cultures) (culture.status === 'active' ? active : ended).push(culture);
    return { active, ended };
  }, [cultures]);
  const pinned = !endedOpen && nodeId ? ended.find(culture => culture.id === nodeId) : undefined;
  const cultureLink = (culture: SidebarCulture) => (
    <Link
      key={culture.id}
      className="workbench-nav"
      title={culture.label}
      aria-current={nodeId === culture.id ? 'page' : undefined}
      href={cellHref(`/cells/${lineId}`, q, { tab: 'lineage', node: culture.id })}
    >
      <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${culture.status === 'active' ? 'bg-success' : 'border border-fg-muted'}`} />
      <span className="min-w-0 flex-1 truncate">{culture.label}</span>
      <span className="shrink-0 text-[10px] text-fg-muted">{culture.status === 'active' ? '활성' : '종료'}</span>
      <span className="shrink-0 text-[10px] text-fg-dim">P{culture.passage}</span>
    </Link>
  );

  return (
    <>
      {active.map(cultureLink)}
      {ended.length > 0 && (
        <>
          <button
            type="button"
            className="workbench-nav w-full text-left"
            aria-expanded={endedOpen}
            aria-controls={endedId}
            onClick={onToggleEnded}
          >
            <ChevronRight size={12} aria-hidden className={`shrink-0 ${endedOpen ? 'rotate-90' : ''}`} />
            <span className="text-[11px]">종료된 배양 {ended.length}개</span>
          </button>
          <div id={endedId} className="ml-3" hidden={!endedOpen}>
            {endedOpen && ended.map(cultureLink)}
          </div>
          {/* A collapsed history still shows its current record without exposing the other rows. */}
          {pinned && <div className="ml-3">{cultureLink(pinned)}</div>}
        </>
      )}
    </>
  );
}
