'use client';

import { useMemo, useState } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { EmptyState } from '@/components/ui/EmptyState';
import { showToast } from '@/components/Toast';
import { PriceTrendTable } from '@/components/archive/PriceTrendTable';
import { useDBLoad } from '@/hooks/useDBLoad';
import { useCurrentRole } from '@/hooks/useCurrentRole';
import { buildPriceTrend, formatMonth } from '@/lib/archive/price-trend';
import { PIZZA_SERIES, SIDE_SERIES } from '@/lib/archive/pizza-price-seed';
import { importSidePricesFromMaster } from '@/lib/archive/price-trend-sync';
import { getAllMenuMaster } from '@/lib/menu-master/store';
import { formatLocalDateInput } from '@/lib/date/local-date';
import {
  addPriceMenu,
  addPricePeriod,
  importPizzaPriceSeed,
  loadPriceTrendData,
  removePriceMenu,
  removePricePeriod,
  savePricePoint,
  updatePriceMenu,
} from '@/lib/archive/price-trend-store';

const FOOTNOTES = {
  [PIZZA_SERIES]: '* 1인용피자, 자이언트 사이즈 등은 제외함',
  [SIDE_SERIES]:
    '* 사이드는 단일 규격이라 L 칸에 표시함. 메뉴마스터에서 판매가를 바꾸면 이번 달 열에 자동 기록됨',
};
const SERIES_LABELS = { [PIZZA_SERIES]: '피자', [SIDE_SERIES]: '사이드' };
const EMPTY_MENU = { groupName: '', menuName: '', isBase: false };

const EMPTY_TREND_DATA = { menus: [], points: [] };

function errorText(error) {
  return error?.message || '알 수 없는 오류';
}

export default function PizzaPriceTrendPage() {
  const { isAdmin, ready } = useCurrentRole();
  const canEdit = ready && isAdmin;
  const [series, setSeries] = useState(PIZZA_SERIES);
  const label = SERIES_LABELS[series];
  const {
    data: loaded,
    loading,
    errorMessage,
    reload,
  } = useDBLoad(async () => ({ ...(await loadPriceTrendData(series)), series }), {
    initialData: EMPTY_TREND_DATA,
    deps: [series],
    onError: err => console.warn('[pizza-price] load failed:', err),
  });
  const data = loaded.series === series ? loaded : EMPTY_TREND_DATA;
  const [editing, setEditing] = useState(false);
  const [newMonth, setNewMonth] = useState('');
  const [newMenu, setNewMenu] = useState(EMPTY_MENU);
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  const trend = useMemo(() => buildPriceTrend(data), [data]);
  const groupNames = useMemo(() => trend.groups.map(group => group.name), [trend]);
  const isEmpty = !loading && !errorMessage && data.menus.length === 0;
  const isEditing = editing && canEdit;

  /** 저장 작업을 실행하고 성공 여부를 돌려준다(실패하면 입력값을 남겨 다시 시도할 수 있게). */
  async function run(action, success) {
    setBusy(true);
    try {
      const result = await action();
      if (success) showToast(typeof success === 'function' ? success(result) : success, 'ok');
      reload();
      return true;
    } catch (error) {
      showToast(errorText(error), 'error');
      return false;
    } finally {
      setBusy(false);
    }
  }

  function handleSave({ menu, month, size, price }) {
    if (price === undefined) {
      showToast('가격은 숫자만 입력할 수 있습니다 (비우면 판매 안 함)', 'error');
      return;
    }
    run(() => savePricePoint({ menuId: menu.id, month, size, price, series }));
  }

  const confirmCopy =
    confirm?.kind === 'period'
      ? {
          title: `${formatMonth(confirm.month)} 시점을 삭제할까요?`,
          message: '이 시점의 모든 메뉴 가격이 지워집니다. 되돌릴 수 없습니다.',
        }
      : confirm?.kind === 'menu'
        ? {
            title: `${confirm.menu.menuName} 메뉴를 삭제할까요?`,
            message: '이 메뉴의 모든 시점 가격이 함께 지워집니다. 되돌릴 수 없습니다.',
          }
        : null;

  return (
    <main className="main">
      <PageHeader
        breadcrumb={['아카이브', `${label} 가격 추이`]}
        title={trend.rangeLabel ? `${label} 가격 추이 (${trend.rangeLabel})` : `${label} 가격 추이`}
        sub={
          isEmpty
            ? '등록된 자료가 없습니다'
            : `메뉴 ${data.menus.length}개 · 가격 시점 ${trend.months.length}개${
                trend.updatedAt ? ` · 마지막 수정 ${formatLocalDateInput(trend.updatedAt)}` : ''
              }`
        }
        actions={
          <>
            {[PIZZA_SERIES, SIDE_SERIES].map(key => (
              <button
                key={key}
                className={`btn${series === key ? ' primary' : ''}`}
                onClick={() => {
                  setEditing(false);
                  setSeries(key);
                }}
              >
                {SERIES_LABELS[key]}
              </button>
            ))}
            {canEdit && !isEmpty ? (
              <button
                className={`btn${isEditing ? ' primary' : ''}`}
                onClick={() => setEditing(value => !value)}
              >
                {isEditing ? '편집 끝내기' : '편집'}
              </button>
            ) : null}
          </>
        }
      />

      {errorMessage ? (
        <section className="card" style={{ marginTop: 18, color: 'var(--negative)' }}>
          데이터베이스 오류: {errorMessage}
        </section>
      ) : isEmpty ? (
        <section className="card" style={{ marginTop: 18 }}>
          <EmptyState
            title={`아직 ${label} 가격 추이 자료가 없습니다`}
            desc={
              canEdit && series === SIDE_SERIES
                ? '지금 메뉴마스터의 사이드 판매가로 이번 달 첫 열을 만듭니다. 이후 메뉴마스터에서 가격을 바꾸면 자동으로 기록됩니다.'
                : canEdit
                  ? '2026년 12월 기준 표(메뉴 35개 · 10개 시점)를 한 번에 불러올 수 있습니다. 이미 자료가 있으면 덮어쓰지 않습니다.'
                  : '관리자가 자료를 불러오면 이곳에 표시됩니다.'
            }
            action={
              canEdit
                ? busy
                  ? '불러오는 중…'
                  : series === SIDE_SERIES
                    ? '메뉴마스터에서 사이드 불러오기'
                    : '2026.12 기준 자료 불러오기'
                : undefined
            }
            onAction={() =>
              !busy &&
              (series === SIDE_SERIES
                ? run(
                    async () => importSidePricesFromMaster(await getAllMenuMaster()),
                    count => `사이드 ${count}개의 가격을 불러왔습니다`
                  )
                : run(
                    importPizzaPriceSeed,
                    result => `메뉴 ${result.menus}개 · 가격 ${result.points}칸을 불러왔습니다`
                  ))
            }
          />
        </section>
      ) : (
        <>
          {isEditing && (
            <section className="card" style={{ marginBottom: 14 }}>
              <div className="pt-toolbar" style={{ margin: 0 }}>
                <label className="pt-legend">
                  새 가격 시점
                  <input
                    type="month"
                    placeholder="YYYY-MM"
                    className="form-input"
                    value={newMonth}
                    onChange={event => setNewMonth(event.target.value)}
                    aria-label="새 가격 시점"
                  />
                </label>
                <button
                  className="btn sm"
                  disabled={busy || !newMonth}
                  onClick={() =>
                    run(
                      () => addPricePeriod(newMonth, series),
                      result =>
                        `${formatMonth(result.copiedFrom)}의 가격 ${result.count}칸을 복사해 시점을 추가했습니다. 바뀐 칸만 고쳐 주세요`
                    ).then(ok => ok && setNewMonth(''))
                  }
                >
                  시점 추가 (직전 가격 복사)
                </button>
                <span className="pt-sep" />
                <input
                  className="form-input"
                  list="pt-groups"
                  placeholder="구분 (예: 프리미엄)"
                  value={newMenu.groupName}
                  onChange={event =>
                    setNewMenu(prev => ({ ...prev, groupName: event.target.value }))
                  }
                  aria-label="새 메뉴 구분"
                />
                <datalist id="pt-groups">
                  {groupNames.map(name => (
                    <option key={name} value={name} />
                  ))}
                </datalist>
                <input
                  className="form-input"
                  placeholder="메뉴명"
                  value={newMenu.menuName}
                  onChange={event =>
                    setNewMenu(prev => ({ ...prev, menuName: event.target.value }))
                  }
                  aria-label="새 메뉴명"
                />
                <label className="pt-legend">
                  <input
                    type="checkbox"
                    checked={newMenu.isBase}
                    onChange={event =>
                      setNewMenu(prev => ({ ...prev, isBase: event.target.checked }))
                    }
                  />
                  붉은색 강조
                </label>
                <button
                  className="btn sm"
                  disabled={busy || !newMenu.groupName.trim() || !newMenu.menuName.trim()}
                  onClick={() =>
                    run(() => addPriceMenu({ ...newMenu, series }), '메뉴를 추가했습니다').then(
                      ok => ok && setNewMenu(EMPTY_MENU)
                    )
                  }
                >
                  메뉴 추가
                </button>
              </div>
              <div className="pt-foot" style={{ marginTop: 8 }}>
                칸을 고치고 Enter(또는 다른 곳 클릭)를 누르면 저장됩니다. 칸을 비우면 판매하지 않은
                시점으로 처리합니다.
              </div>
            </section>
          )}

          <div className="pt-toolbar">
            <span className="pt-legend">
              <span className="pt-swatch" style={{ background: '#ffff00' }} /> 최근 시점에 가격이
              바뀐 칸
            </span>
            <span className="pt-legend">
              <span className="pt-swatch" style={{ background: '#c00000' }} /> 강조 메뉴(동결 기간)
            </span>
            <span className="pt-legend">
              <span className="pt-swatch" style={{ background: '#d9d9d9' }} /> 판매 안 함
            </span>
          </div>

          <PriceTrendTable
            trend={trend}
            editing={isEditing}
            onSave={handleSave}
            onRemovePeriod={month => setConfirm({ kind: 'period', month })}
            onRemoveMenu={menu => setConfirm({ kind: 'menu', menu })}
            onToggleBase={menu =>
              run(() => updatePriceMenu(menu.id, { isBase: !menu.isBase }, series))
            }
            onRename={(menu, name) =>
              run(() => updatePriceMenu(menu.id, { menuName: name }, series))
            }
          />
          <div className="pt-foot">{FOOTNOTES[series]}</div>
        </>
      )}

      <ConfirmDialog
        open={Boolean(confirm)}
        title={confirmCopy?.title}
        message={confirmCopy?.message}
        confirmLabel="삭제"
        danger
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          const target = confirm;
          setConfirm(null);
          if (target?.kind === 'period')
            run(() => removePricePeriod(target.month, series), '시점을 삭제했습니다');
          if (target?.kind === 'menu')
            run(() => removePriceMenu(target.menu.id, series), '메뉴를 삭제했습니다');
        }}
      />
    </main>
  );
}
