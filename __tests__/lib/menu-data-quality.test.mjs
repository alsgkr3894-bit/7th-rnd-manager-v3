import { describe, expect, test } from '@jest/globals';
import { buildMenuDataQualityReport, QUALITY_KINDS } from '../../lib/menu-master/data-quality.js';

function readiness(dims = {}) {
  return {
    dims: {
      price: { status: 'ok' },
      recipe: { status: 'ok' },
      nutrition: { status: 'ok' },
      origin: { status: 'ok' },
      allergen: { status: 'ok' },
      ...dims,
    },
  };
}

describe('menu data quality report', () => {
  test('detects duplicate menu codes and missing selling price', () => {
    const menus = [
      { menuCode: 'P-001-L', menuName: '중복 피자 L', category: '피자', price: 19000 },
      { menuCode: 'P-001-L', menuName: '중복 피자 R', category: '피자', price: 0 },
    ];
    const report = buildMenuDataQualityReport(menus, new Map(), new Map());

    expect(report.categories.find(c => c.kind === QUALITY_KINDS.DUPLICATE_CODE).count).toBe(2);
    expect(report.categories.find(c => c.kind === QUALITY_KINDS.MISSING_SELLING_PRICE).count).toBe(
      1
    );
  });

  test('uses recipe summaries for recipe and unit-price diagnostics', () => {
    const menus = [{ menuCode: 'S-001', menuName: '사이드', category: '사이드', price: 7000 }];
    const recipeSummaryMap = new Map([
      [
        'S-001',
        {
          status: 'needs-price',
          hasRecipe: true,
          missingPriceCount: 2,
          missingQuantityCount: 0,
        },
      ],
    ]);

    const report = buildMenuDataQualityReport(menus, recipeSummaryMap, new Map());

    expect(report.categories.find(c => c.kind === QUALITY_KINDS.MISSING_UNIT_PRICE).count).toBe(1);
    expect(report.categories.find(c => c.kind === QUALITY_KINDS.MISSING_RECIPE).count).toBe(0);
  });

  test('단종·숨김 메뉴는 누락 항목을 알리지 않는다', () => {
    const report = buildMenuDataQualityReport(
      [
        { menuCode: 'S-1', menuName: '단종', category: '사이드', status: 'discontinued' },
        { menuCode: 'S-2', menuName: '숨김', category: '사이드', hidden: true },
      ],
      new Map([['S-1', { hasRecipe: false, missingPriceCount: 2 }]]),
      new Map()
    );

    expect(report.total).toBe(0);
  });

  test('엣지(석쇠·씬바사삭)는 판매가 0원이 정상이라 판매가 누락으로 잡히지 않는다', () => {
    const menus = [
      { menuCode: 'OPT-EDGE-001', menuName: '석쇠', category: '엣지', price: 0 },
      { menuCode: 'OPT-EDGE-002', menuName: '치즈크러스트', category: '엣지', price: 4000 },
    ];
    const report = buildMenuDataQualityReport(menus, new Map(), new Map());

    expect(report.categories.find(c => c.kind === QUALITY_KINDS.MISSING_SELLING_PRICE).count).toBe(
      0
    );
  });

  test('엣지라도 readiness가 판매가 누락이라고 하면 그대로 반영한다', () => {
    const menus = [{ menuCode: 'OPT-EDGE-001', menuName: '석쇠', category: '엣지', price: 0 }];
    const readinessMap = new Map([
      [
        'OPT-EDGE-001',
        readiness({ price: { status: 'missing', detail: '판매가가 등록되지 않았습니다' } }),
      ],
    ]);

    const report = buildMenuDataQualityReport(menus, new Map(), readinessMap);

    expect(report.categories.find(c => c.kind === QUALITY_KINDS.MISSING_SELLING_PRICE).count).toBe(
      1
    );
  });

  test('uses readiness output coverage for nutrition, origin, and allergen diagnostics', () => {
    const menus = [{ menuCode: 'P-002-L', menuName: '출시 피자', category: '피자', price: 21000 }];
    const readinessMap = new Map([
      [
        'P-002-L',
        readiness({
          nutrition: { status: 'missing', detail: '영양성분 값이 없습니다' },
          origin: { status: 'missing', detail: '원산지 데이터 없음' },
          allergen: { status: 'missing', detail: '알레르기 데이터 없음' },
        }),
      ],
    ]);

    const report = buildMenuDataQualityReport(menus, new Map(), readinessMap);

    expect(report.categories.find(c => c.kind === QUALITY_KINDS.MISSING_NUTRITION).count).toBe(1);
    expect(report.categories.find(c => c.kind === QUALITY_KINDS.MISSING_ORIGIN).count).toBe(1);
    expect(report.categories.find(c => c.kind === QUALITY_KINDS.MISSING_ALLERGEN).count).toBe(1);
  });
  test('selling price follows readiness (cost_selling_prices) when available', () => {
    const menus = [
      { menuCode: 'P-010-L', menuName: '마스터 가격 없음', category: '피자' },
      { menuCode: 'P-011-L', menuName: '판매가표 없음', category: '피자', price: 20000 },
    ];
    const readinessMap = new Map([
      ['P-010-L', readiness()],
      ['P-011-L', readiness({ price: { status: 'missing', detail: '판매가 미등록' } })],
    ]);
    const report = buildMenuDataQualityReport(menus, new Map(), readinessMap);
    const items = report.issues.filter(i => i.kind === QUALITY_KINDS.MISSING_SELLING_PRICE);
    expect(items.map(i => i.menuCode)).toEqual(['P-011-L']);
  });
});
