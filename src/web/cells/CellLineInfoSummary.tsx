import type { ReactNode } from 'react';
import type { CellLineDto, GrowthMode } from '../../shared/cell-line';
import { btnCls } from '../components/Dialog';

const growthModeLabels: Record<GrowthMode, string> = { adherent: '부착', suspension: '부유', mixed: '혼합' };
const panelClass = 'min-w-0 space-y-3 rounded-xl border border-line bg-surface p-4';
const valueClass = 'whitespace-pre-wrap wrap-anywhere text-sm';

export function CellLineSourceLink({ url, action = false }: { url: string | null; action?: boolean }) {
  if (!url?.trim()) return null;
  const destination = URL.parse(url);
  if (destination?.protocol !== 'https:' && destination?.protocol !== 'http:') return action ? null : url;
  return (
    <a
      className={action ? btnCls : 'text-accent underline underline-offset-2'}
      href={destination.href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={action ? undefined : `분양처 페이지 열기: ${url}`}
    >
      {action ? '분양처 페이지 열기' : url}
    </a>
  );
}

function InfoGroup({ title, fields, children }: {
  title: string;
  fields: ReadonlyArray<readonly [label: string, value: ReactNode]>;
  children?: ReactNode;
}) {
  const filled = fields.filter(([, value]) => typeof value === 'string' ? value.trim() : value != null);
  if (!filled.length && !children) return null;
  return (
    <section className={panelClass}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {filled.length > 0 && (
        <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
          {filled.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="mb-0.5 text-xs text-fg-muted">{label}</dt>
              <dd className={valueClass}>{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {children}
    </section>
  );
}

export function CellLineInfoSummary({ line }: { line: CellLineDto }) {
  return (
    <>
      <InfoGroup title="기본 정보" fields={[
        ['이름', line.name],
        ['별칭', line.synonyms.filter((alias) => alias.trim()).join(', ')],
        ['Cellosaurus 등록번호', line.cellosaurusAc],
        ['종', line.species],
        ['조직', line.tissue],
        ['질환', line.disease],
        ['분류', line.category],
        ['성별', line.sex],
        ['태그', line.tags.filter((tag) => tag.trim()).join(', ')],
      ]} />
      <InfoGroup title="분양처" fields={[
        ['분양처', line.sourceBank],
        ['카탈로그 번호', line.catalogNo],
        ['분양처 URL', line.providerUrl?.trim() ? <CellLineSourceLink url={line.providerUrl} /> : null],
      ]}>
        {line.providers.length > 0 && (
          <details>
            <summary className="cursor-pointer text-sm font-medium">등록된 분양처 ({line.providers.length})</summary>
            <ul className="mt-2 divide-y divide-line">
              {line.providers.map(({ database, accession, url }, index) => (
                <li className={`py-2 ${valueClass}`} key={index}>
                  <div>{database}{database && accession && ' · '}{accession}</div>
                  <CellLineSourceLink url={url} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </InfoGroup>
      {line.notes.trim() && (
        <section className={panelClass}>
          <h3 className="text-sm font-semibold">메모</h3>
          <p className={valueClass}>{line.notes}</p>
        </section>
      )}
      <InfoGroup title="배양 정보" fields={[
        ['배양 방식', growthModeLabels[line.growthMode]],
        ['배가 시간', line.doublingTime],
        ['생물안전등급', line.biosafety],
        ['최대 passage', line.maxPassage],
        ['세포 stock 농도 (cells/mL)', line.stockCellsPerMl],
        ['계대 파종 밀도 (cells/cm²)', line.passageCellsPerCm2],
      ]} />
    </>
  );
}
