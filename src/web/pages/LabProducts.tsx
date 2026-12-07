import { Copy, Pencil, Plus, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'wouter';
import {
  isReferenceVesselId,
  MEDIUM_KIND_LABELS,
  MEDIUM_PRODUCT_KINDS,
  type MediumProduct,
  type MediumProductKind,
  type VesselProduct,
} from '../../shared/lab-products';
import { api } from '../api';
import { btnCls, chipCls, Dialog, primaryBtnCls, smallIconBtnCls, solidDangerBtnCls } from '../components/Dialog';
import { productDetailText, ConfirmedBadge } from '../components/MediumProductPicker';
import { useToast } from '../components/Toast';
import { VesselChangeCalculator } from '../components/VesselChangeCalculator';
import { mediumRangeText, VesselSpecBadges } from '../components/VesselUsePicker';
import { MediumProductDialog } from '../lab-products/MediumProductDialog';
import { VesselProductDialog } from '../lab-products/VesselProductDialog';
import { invalidateLabProducts, useMediumProducts, useVesselProducts } from '../state/lab-products';
import { requestEditTransition } from '../state/edit-transition';
import { LoadError, PageHeader } from '../components/Workbench';

type Tab = 'vessels' | 'media' | 'calculator';
const TABS: { id: Tab; label: string }[] = [
  { id: 'vessels', label: '용기 제품' },
  { id: 'media', label: '배지·혈청·시약' },
  { id: 'calculator', label: '용기 변경 계산' },
];

export function LabProducts() {
  const [tab, setTab] = useState<Tab>('vessels');
  const [tabStop, setTabStop] = useState<Tab | null>(null);
  const tabsId = useId();
  return (
    <div className="workbench-page">
      <PageHeader
        title="제품·용품"
        note={<>제조사·카탈로그 번호 등 실제 제품 사양을 등록합니다. 기존 기록의 사양은 그대로 보존됩니다. 드롭다운에 표시되는 이름은 <Link href="/catalog" className="text-accent hover:underline">입력 선택지</Link>에서 관리하세요.</>}
      />
      <div className="max-w-5xl">
        <div
          role="tablist"
          aria-label="제품·용품 분류"
          className="grid max-w-md grid-cols-3 gap-1 rounded-xl border border-line bg-sunken p-1"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setTabStop(null);
          }}
          onKeyDown={(event) => {
            if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
            const index = TABS.findIndex(({ id }) => id === (tabStop ?? tab));
            let next: number;
            switch (event.key) {
              case 'ArrowLeft': next = (index + TABS.length - 1) % TABS.length; break;
              case 'ArrowRight': next = (index + 1) % TABS.length; break;
              case 'Home': next = 0; break;
              case 'End': next = TABS.length - 1; break;
              default: return;
            }
            event.preventDefault();
            event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
          }}
        >
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${tabsId}-${t.id}`}
              aria-selected={tab === t.id}
              aria-controls={`${tabsId}-${t.id}-panel`}
              tabIndex={(tabStop ?? tab) === t.id ? 0 : -1}
              className={`min-h-9 min-w-0 rounded-lg border px-2 py-1 text-[13px] break-keep wrap-anywhere focus-visible:outline-2 focus-visible:outline-accent ${tab === t.id
                ? 'border-line bg-raised font-semibold text-fg shadow-sm'
                : 'border-transparent font-medium text-fg-muted hover:bg-hover hover:text-fg'}`}
              onFocus={() => setTabStop(t.id)}
              onClick={() => {
                if (t.id !== tab) requestEditTransition(() => setTab(t.id));
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
        {TABS.map(({ id }) => (
          <div key={id} id={`${tabsId}-${id}-panel`} role="tabpanel" aria-labelledby={`${tabsId}-${id}`}
            hidden={tab !== id} tabIndex={0} className="mt-4">
            {tab === id && (id === 'vessels' ? <VesselProducts /> : id === 'media' ? <MediumProducts /> : <ProductCalculator />)}
          </div>
        ))}
      </div>
    </div>
  );
}

function ProductCalculator() {
  const { items, error, reload } = useVesselProducts();
  if (error) return <LoadError message="용기 제품 목록을 불러오지 못했습니다." onRetry={reload} />;
  if (!items) return <p role="status" className="text-[13px] text-fg-muted">불러오는 중…</p>;
  return <VesselChangeCalculator />;
}

function DeleteProduct({ group, product, onClose }: { group: 'vessels' | 'media'; product: { id: string; label: string }; onClose(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const remove = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/lab-products/${group}/${product.id}`, { method: 'DELETE' });
      invalidateLabProducts();
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      title="제품 삭제"
      onClose={onClose}
      dismissible={!busy}
      footer={(close) => (
        <>
          <button className={btnCls} onClick={close} disabled={busy}>취소</button>
          <button className={solidDangerBtnCls} onClick={() => void remove()} disabled={busy}>
            {busy ? '삭제 중…' : error ? '다시 삭제' : '영구 삭제'}
          </button>
        </>
      )}
    >
      <p className="text-[13px] text-fg">‘{product.label}’ 제품을 삭제할까요? 삭제는 되돌릴 수 없고 이미 저장된 기록의 제품 정보는 바뀌지 않습니다.</p>
      {error && <p role="alert" className="mt-2 text-[13px] text-danger">{error}</p>}
    </Dialog>
  );
}

function VesselProducts() {
  const { items, error, reload } = useVesselProducts();
  const [editing, setEditing] = useState<Partial<VesselProduct> | 'new' | null>(null);
  const [deleting, setDeleting] = useState<VesselProduct | null>(null);
  const toast = useToast();
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-[1_1_16rem] text-[12.5px] text-fg-muted">
          내장 항목은 앱 안의 Corning 기준 참고 면적이며 제품 사양으로 확인되지 않았습니다. 권장 배지 부피는 직접 입력하기 전까지 비어 있습니다.
        </p>
        <button className={`${primaryBtnCls} shrink-0`} onClick={() => setEditing('new')}>
          <Plus size={14} /> 용기 제품 등록
        </button>
      </div>
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface" aria-label="용기 제품 목록">
        {error && <li className="px-4"><LoadError message="용기 제품 목록을 불러오지 못했습니다." onRetry={reload} /></li>}
        {!items && !error && <li role="status" className="px-4 py-3 text-[13px] text-fg-muted">불러오는 중…</li>}
        {items?.length === 0 && <li className="px-4 py-3 text-[13px] text-fg-muted">등록된 용기 제품이 없습니다.</li>}
        {items?.map((p) => {
          const reference = isReferenceVesselId(p.id);
          const mediumRange = mediumRangeText(p, 1);
          return (
            <li key={p.id} className="flex items-start gap-3 px-4 py-3" data-testid="vessel-product-row">
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-semibold text-fg wrap-anywhere">{p.label}</p>
                <p className="mt-0.5 text-[12px] text-fg-muted wrap-anywhere">
                  {p.format} · {p.wellsPerUnit} well
                  {' · '}
                  {productDetailText({ manufacturer: p.manufacturer, catalogNo: p.catalogNo, lotNo: '' }) || '제조사·카탈로그 번호 미등록'}
                  {' · '}
                  {p.areaCm2PerWell === null ? '면적 미등록' : `${p.areaCm2PerWell} cm²/well`}
                  {' · 권장 배지 '}
                  {mediumRange ? `${mediumRange}/well` : '미등록'}
                </p>
                <div className="mt-1.5">
                  <VesselSpecBadges product={p} />
                </div>
              </div>
              <button className={smallIconBtnCls} aria-label={`${p.label} 복제`} title="복제해서 새 제품으로" onClick={() => setEditing({ ...p, id: undefined, label: reference ? p.format : `${p.label} 사본` })}>
                <Copy size={14} />
              </button>
              {!reference && (
                <>
                  <button className={smallIconBtnCls} aria-label={`${p.label} 수정`} title="수정" onClick={() => setEditing(p)}>
                    <Pencil size={14} />
                  </button>
                  <button className={smallIconBtnCls} aria-label={`${p.label} 삭제`} title="삭제" onClick={() => setDeleting(p)}>
                    <Trash2 size={14} className="text-danger" />
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
      {deleting && <DeleteProduct group="vessels" product={deleting} onClose={() => setDeleting(null)} />}
      {editing && (
        <VesselProductDialog
          initial={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast('용기 제품을 저장했습니다');
          }}
        />
      )}
    </section>
  );
}

function MediumProducts() {
  const { items, error, reload } = useMediumProducts();
  const [kind, setKind] = useState<MediumProductKind | 'all'>('all');
  const [editing, setEditing] = useState<MediumProduct | 'new' | null>(null);
  const [deleting, setDeleting] = useState<MediumProduct | null>(null);
  const toast = useToast();
  const shown = kind === 'all' ? items : items?.filter((p) => p.kind === kind);
  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div role="group" aria-label="제품 분류" className="flex flex-wrap gap-1.5">
          <button className={chipCls(kind === 'all')} aria-pressed={kind === 'all'} onClick={() => setKind('all')}>
            전체
          </button>
          {MEDIUM_PRODUCT_KINDS.map((k) => (
            <button key={k} className={chipCls(kind === k)} aria-pressed={kind === k} onClick={() => setKind(k)}>
              {MEDIUM_KIND_LABELS[k]}
            </button>
          ))}
        </div>
        <button className={`${primaryBtnCls} shrink-0`} onClick={() => setEditing('new')}>
          <Plus size={14} /> 제품 등록
        </button>
      </div>
      <ul className="divide-y divide-line rounded-xl border border-line bg-surface" aria-label="배지·시약 제품 목록">
        {error && <li className="px-4"><LoadError message="배지·시약 제품 목록을 불러오지 못했습니다." onRetry={reload} /></li>}
        {!items && !error && <li role="status" className="px-4 py-3 text-[13px] text-fg-muted">불러오는 중…</li>}
        {items?.length === 0 && <li className="px-4 py-3 text-[13px] text-fg-muted">등록된 제품이 없습니다.</li>}
        {items && items.length > 0 && shown?.length === 0 && (
          <li className="flex flex-wrap items-center gap-3 px-4 py-3 text-[13px] text-fg-muted">
            이 분류에 해당하는 제품이 없습니다.
            <button type="button" className="text-accent underline" onClick={() => setKind('all')}>필터 지우기</button>
          </li>
        )}
        {shown?.map((p) => (
          <li key={p.id} className="flex items-start gap-3 px-4 py-3" data-testid="medium-product-row">
            <div className="min-w-0 flex-1">
              <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[13.5px]">
                <span className="min-w-0 font-semibold text-fg wrap-anywhere">{p.label}</span>
                <span className="rounded-full bg-sunken px-2 py-0.5 text-[11.5px] text-fg-muted">{MEDIUM_KIND_LABELS[p.kind]}</span>
                {p.strengthX !== null && (
                  <span className="rounded-full bg-accent-soft px-2 py-0.5 text-[11.5px] text-accent">{p.strengthX}X</span>
                )}
              </p>
              <p className="mt-0.5 text-[12px] text-fg-muted wrap-anywhere">{productDetailText(p) || '제조사·카탈로그 번호 미등록'}</p>
              <p className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-fg-muted wrap-anywhere">
                <ConfirmedBadge confirmed={p.ingredientsConfirmed} />
                {p.ingredients.length === 0
                  ? '성분 농도 미등록'
                  : p.ingredients.map((i) => `${i.label} ${i.value} ${i.unit}`).join(' · ')}
              </p>
            </div>
            <button className={smallIconBtnCls} aria-label={`${p.label} 수정`} title="수정" onClick={() => setEditing(p)}>
              <Pencil size={14} />
            </button>
            <button className={smallIconBtnCls} aria-label={`${p.label} 삭제`} title="삭제" onClick={() => setDeleting(p)}>
              <Trash2 size={14} className="text-danger" />
            </button>
          </li>
        ))}
      </ul>
      {deleting && <DeleteProduct group="media" product={deleting} onClose={() => setDeleting(null)} />}
      {editing && (
        <MediumProductDialog
          initial={editing === 'new' ? null : editing}
          defaultKind={kind === 'all' ? undefined : kind}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            toast('제품을 저장했습니다');
          }}
        />
      )}
    </section>
  );
}
