import { describe, expect, test } from '@jest/globals';
import { buildSalesStats } from '../../lib/report/build-sales-report.js';
import {
  buildDiscontinuedMenuNameSet,
  buildMenuMasterNameSet,
} from '../../lib/menu-master/discontinued-lookup.js';
import { buildIrregularMenuNameSet } from '../../lib/sales/irregular-menu.js';
import { buildRegisteredOverrideNameSet } from '../../lib/sales/registered-override.js';

function row({ year, month, category = '피자', groupName = 'A', quantity, revenue = 0 }) {
  return {
    status: 'classified',
    year,
    month,
    category,
    groupName,
    mappedMenuName: groupName,
    quantity,
    revenue,
  };
}

describe('buildSalesStats', () => {
  test('입력이 비어있으면 빈 결과를 반환한다', () => {
    expect(buildSalesStats([], { year: 2026, month: 5, scope: 'all' })).toEqual({
      catShares: [],
      groupRanking: [],
      kpi: null,
      componentUsage: [],
    });
  });

  test('periodMode 생략 시(하위 호환) 단일 월 기준으로 전월과 비교한다', () => {
    const rows = [
      row({ year: 2026, month: 5, quantity: 10 }),
      row({ year: 2026, month: 4, quantity: 4 }),
      row({ year: 2026, month: 3, quantity: 99 }), // 범위 밖 — 무시돼야 함
    ];
    const { kpi, groupRanking } = buildSalesStats(rows, { year: 2026, month: 5, scope: 'all' });

    expect(kpi.current).toBe(10);
    expect(kpi.previous).toBe(4);
    expect(groupRanking[0]).toMatchObject({ name: 'A', quantity: 10, prevQty: 4 });
  });

  test('discontinuedNameSet이 없으면 discontinued가 전부 false다(하위 호환)', () => {
    const rows = [row({ year: 2026, month: 5, groupName: 'A', quantity: 10 })];
    const { groupRanking } = buildSalesStats(rows, { year: 2026, month: 5, scope: 'all' });
    expect(groupRanking[0].discontinued).toBe(false);
  });

  test('discontinuedNameSet에 있는 메뉴명은 discontinued:true로 표시된다', () => {
    const rows = [
      row({ year: 2026, month: 5, groupName: 'A', quantity: 10 }),
      row({ year: 2026, month: 5, groupName: 'B', quantity: 5 }),
    ];
    const discontinuedNameSet = buildDiscontinuedMenuNameSet([
      { menuName: 'A', status: 'discontinued' },
      { menuName: 'B', status: 'active' },
    ]);
    const { groupRanking } = buildSalesStats(rows, {
      year: 2026,
      month: 5,
      scope: 'all',
      discontinuedNameSet,
    });

    const byName = Object.fromEntries(groupRanking.map(r => [r.name, r.discontinued]));
    expect(byName.A).toBe(true);
    expect(byName.B).toBe(false);
  });

  test('menuMasterNameSet·irregularNameSet이 없으면 irregular/unregistered가 전부 false다(하위 호환)', () => {
    const rows = [row({ year: 2026, month: 5, groupName: 'A', quantity: 10 })];
    const { groupRanking } = buildSalesStats(rows, { year: 2026, month: 5, scope: 'all' });
    expect(groupRanking[0].irregular).toBe(false);
    expect(groupRanking[0].unregistered).toBe(false);
  });

  test('menuMasterNameSet에 없는 이름은 unregistered:true — "단종 처리" 버튼 후보', () => {
    const rows = [
      row({ year: 2026, month: 5, groupName: 'A', quantity: 10 }),
      row({ year: 2026, month: 5, groupName: 'B', quantity: 5 }),
    ];
    const menuMasterNameSet = buildMenuMasterNameSet([{ menuName: 'A', status: 'active' }]);
    const { groupRanking } = buildSalesStats(rows, {
      year: 2026,
      month: 5,
      scope: 'all',
      menuMasterNameSet,
    });
    const byName = Object.fromEntries(groupRanking.map(r => [r.name, r.unregistered]));
    expect(byName.A).toBe(false); // menu_master에 있음
    expect(byName.B).toBe(true); // menu_master에 없음 — 후보
  });

  test('irregularNameSet에 있는 이름은 irregular:true·discontinued:true이고 unregistered는 false로 닫힌다', () => {
    const rows = [row({ year: 2026, month: 5, groupName: 'C', quantity: 10 })];
    const menuMasterNameSet = buildMenuMasterNameSet([{ menuName: 'X', status: 'active' }]);
    const irregularNameSet = buildIrregularMenuNameSet([{ menuName: 'C' }]);
    const { groupRanking } = buildSalesStats(rows, {
      year: 2026,
      month: 5,
      scope: 'all',
      menuMasterNameSet,
      irregularNameSet,
    });
    expect(groupRanking[0]).toMatchObject({
      irregular: true,
      discontinued: true,
      unregistered: false,
    });
  });

  test('registeredOverrideNameSet에 있는 이름은 unregistered:false·registeredOverride:true로 바뀐다', () => {
    const rows = [row({ year: 2026, month: 5, groupName: 'B', quantity: 5 })];
    const menuMasterNameSet = buildMenuMasterNameSet([{ menuName: 'A', status: 'active' }]);
    const registeredOverrideNameSet = buildRegisteredOverrideNameSet([{ menuName: 'B' }]);
    const { groupRanking } = buildSalesStats(rows, {
      year: 2026,
      month: 5,
      scope: 'all',
      menuMasterNameSet,
      registeredOverrideNameSet,
    });
    expect(groupRanking[0]).toMatchObject({ unregistered: false, registeredOverride: true });
  });

  test('registeredOverrideNameSet에 없으면 registeredOverride:false — 기존 unregistered 판정 그대로', () => {
    const rows = [
      row({ year: 2026, month: 5, groupName: 'A', quantity: 10 }),
      row({ year: 2026, month: 5, groupName: 'B', quantity: 5 }),
    ];
    const menuMasterNameSet = buildMenuMasterNameSet([{ menuName: 'A', status: 'active' }]);
    const registeredOverrideNameSet = buildRegisteredOverrideNameSet([
      { menuName: '전혀다른이름' },
    ]);
    const { groupRanking } = buildSalesStats(rows, {
      year: 2026,
      month: 5,
      scope: 'all',
      menuMasterNameSet,
      registeredOverrideNameSet,
    });
    const byName = Object.fromEntries(groupRanking.map(r => [r.name, r]));
    expect(byName.A).toMatchObject({ unregistered: false, registeredOverride: false });
    expect(byName.B).toMatchObject({ unregistered: true, registeredOverride: false });
  });

  test('irregular이면 registeredOverride가 있어도 unregistered/registeredOverride 둘 다 false다', () => {
    const rows = [row({ year: 2026, month: 5, groupName: 'C', quantity: 10 })];
    const menuMasterNameSet = buildMenuMasterNameSet([{ menuName: 'X', status: 'active' }]);
    const irregularNameSet = buildIrregularMenuNameSet([{ menuName: 'C' }]);
    const registeredOverrideNameSet = buildRegisteredOverrideNameSet([{ menuName: 'C' }]);
    const { groupRanking } = buildSalesStats(rows, {
      year: 2026,
      month: 5,
      scope: 'all',
      menuMasterNameSet,
      irregularNameSet,
      registeredOverrideNameSet,
    });
    expect(groupRanking[0]).toMatchObject({
      irregular: true,
      unregistered: false,
      registeredOverride: false,
    });
  });

  test('menu_master 단종 메뉴와 비정규(irregular) 메뉴 모두 discontinued로 합산된다', () => {
    const rows = [
      row({ year: 2026, month: 5, groupName: 'D1', quantity: 10 }),
      row({ year: 2026, month: 5, groupName: 'D2', quantity: 5 }),
    ];
    const discontinuedNameSet = buildDiscontinuedMenuNameSet([
      { menuName: 'D1', status: 'discontinued' },
    ]);
    const irregularNameSet = buildIrregularMenuNameSet([{ menuName: 'D2' }]);
    const { groupRanking } = buildSalesStats(rows, {
      year: 2026,
      month: 5,
      scope: 'all',
      discontinuedNameSet,
      irregularNameSet,
    });
    const byName = Object.fromEntries(groupRanking.map(r => [r.name, r]));
    expect(byName.D1.discontinued).toBe(true);
    expect(byName.D1.irregular).toBe(false);
    expect(byName.D2.discontinued).toBe(true);
    expect(byName.D2.irregular).toBe(true);
  });

  test('periodMode=quarter는 분기 3개월을 통합 집계하고 전분기와 비교한다', () => {
    const rows = [
      // 2026 2분기(4~6월)
      row({ year: 2026, month: 4, quantity: 10 }),
      row({ year: 2026, month: 5, quantity: 5 }),
      row({ year: 2026, month: 6, quantity: 3 }),
      // 2026 1분기(1~3월) — 전분기
      row({ year: 2026, month: 1, quantity: 2 }),
      row({ year: 2026, month: 2, quantity: 2 }),
      row({ year: 2026, month: 3, quantity: 2 }),
      // 범위 밖(3분기) — 무시돼야 함
      row({ year: 2026, month: 7, quantity: 999 }),
    ];
    const { kpi, groupRanking } = buildSalesStats(rows, {
      year: 2026,
      month: 2, // 2분기를 가리킴 (quarterOfMonth(2)=1이 아니라, 여기선 monthOrQuarter로 취급)
      periodMode: 'quarter',
      scope: 'all',
    });

    // month 파라미터는 quarter 모드에서 "분기 번호"로 해석된다 (2 = 2분기)
    expect(kpi.current).toBe(18);
    expect(kpi.previous).toBe(6);
    expect(groupRanking[0]).toMatchObject({ name: 'A', quantity: 18, prevQty: 6 });
  });

  test('periodMode=quarter, 1분기면 작년 4분기와 비교한다', () => {
    const rows = [
      row({ year: 2026, month: 1, quantity: 5 }),
      row({ year: 2026, month: 2, quantity: 5 }),
      row({ year: 2026, month: 3, quantity: 5 }),
      row({ year: 2025, month: 10, quantity: 1 }),
      row({ year: 2025, month: 11, quantity: 1 }),
      row({ year: 2025, month: 12, quantity: 1 }),
    ];
    const { kpi } = buildSalesStats(rows, {
      year: 2026,
      month: 1,
      periodMode: 'quarter',
      scope: 'all',
    });

    expect(kpi.current).toBe(15);
    expect(kpi.previous).toBe(3);
  });

  test('periodMode=year는 연도 12개월을 통합 집계하고 작년 전체와 비교한다', () => {
    const rows = [
      ...Array.from({ length: 12 }, (_, i) => row({ year: 2026, month: i + 1, quantity: 1 })),
      ...Array.from({ length: 12 }, (_, i) => row({ year: 2025, month: i + 1, quantity: 2 })),
    ];
    const { kpi } = buildSalesStats(rows, {
      year: 2026,
      month: 1,
      periodMode: 'year',
      scope: 'all',
    });

    expect(kpi.current).toBe(12);
    expect(kpi.previous).toBe(24);
    expect(kpi.deltaPct).toBeCloseTo(-50, 5);
  });

  test('scope 필터는 분기·연 단위 집계에도 동일하게 적용된다', () => {
    const rows = [
      row({ year: 2026, month: 4, category: '피자', quantity: 10 }),
      row({ year: 2026, month: 4, category: '사이드', quantity: 7 }),
    ];
    const { kpi } = buildSalesStats(rows, {
      year: 2026,
      month: 2,
      periodMode: 'quarter',
      scope: '사이드',
    });
    expect(kpi.current).toBe(7);
  });
});

// 2026-10-01 주임님: 판매량 보고서에서 슈퍼콤비네이션의 '전월'이 1로 나왔다. 전월(8월)에 같은 이름이
// 피자(33,852건)와 1인피자(1건) 두 카테고리로 있었는데, 전월 값을 이름만으로 저장해 판매량 순으로
// 뒤에 오는 1건이 33,852건을 덮어썼다.
describe('같은 이름이 여러 카테고리에 있을 때의 전월 비교', () => {
  const rows = [
    row({
      year: 2026,
      month: 8,
      category: '피자',
      groupName: '슈퍼콤비네이션',
      quantity: 33852,
      revenue: 100,
    }),
    row({
      year: 2026,
      month: 8,
      category: '1인피자',
      groupName: '슈퍼콤비네이션',
      quantity: 1,
      revenue: 7,
    }),
    row({ year: 2026, month: 8, category: '피자', groupName: '불고기', quantity: 16922 }),
    row({
      year: 2026,
      month: 9,
      category: '피자',
      groupName: '슈퍼콤비네이션',
      quantity: 28140,
      revenue: 90,
    }),
    row({ year: 2026, month: 9, category: '피자', groupName: '불고기', quantity: 13748 }),
  ];
  const stats = buildSalesStats(rows, { year: 2026, month: 9, scope: 'all' });
  const find = (name, category) =>
    stats.groupRanking.find(m => m.name === name && m.category === category);

  test('전월 판매량은 같은 카테고리의 값이다(1건이 아니라 33,852건)', () => {
    const super_ = find('슈퍼콤비네이션', '피자');
    expect(super_.prevQty).toBe(33852);
    expect(super_.delta).toBe(28140 - 33852);
    expect(super_.deltaPct).toBeCloseTo(((28140 - 33852) / 33852) * 100, 5);
    expect(super_.prevRevenue).toBe(100);
  });

  test('다른 메뉴의 전월 비교는 그대로다', () => {
    expect(find('불고기', '피자').prevQty).toBe(16922);
    expect(find('불고기', '피자').delta).toBe(13748 - 16922);
  });

  test('이번 달에 없는 카테고리 항목은 목록에 나오지 않는다', () => {
    expect(find('슈퍼콤비네이션', '1인피자')).toBeUndefined();
  });

  test('전체 KPI의 전월 합계는 두 카테고리를 모두 더한다', () => {
    expect(stats.kpi.previous).toBe(33852 + 1 + 16922);
  });
});
