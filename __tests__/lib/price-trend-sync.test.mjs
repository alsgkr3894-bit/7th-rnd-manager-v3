import { describe, expect, test } from '@jest/globals';
import { currentMonth, priceTrendTarget } from '../../lib/archive/price-trend-sync.js';

const pizza = (menuName, subCategory, size = 'L') => ({
  status: 'active',
  category: `피자/${subCategory}`,
  subCategory,
  menuName,
  size,
});

describe('메뉴마스터 → 가격 추이 연결', () => {
  test('피자는 이름 뒤 "피자 L/R"을 떼고 구분을 가격 추이 이름으로 바꾼다', () => {
    expect(priceTrendTarget(pizza('샘스테이크 피자 L', '프리미엄 스페셜'))).toEqual({
      series: 'pizza',
      group: '프리미엄 스페셜',
      name: '샘스테이크',
      size: 'L',
    });
    expect(priceTrendTarget(pizza('포테이토 피자 R', '오리지널', 'R'))).toMatchObject({
      group: '클래식 오리지널',
      name: '포테이토',
      size: 'R',
    });
    expect(priceTrendTarget(pizza('샘스테이크 피자', '프리미엄 스페셜', 'R'))).toMatchObject({
      name: '샘스테이크',
      size: 'R',
    });
  });

  test('하프앤하프·프로모션 피자와 사이즈 없는 피자는 올리지 않는다', () => {
    expect(priceTrendTarget(pizza('하프앤하프 피자 L', '하프앤하프'))).toBeNull();
    expect(priceTrendTarget(pizza('해남달콤컨츄리치킨 피자 L', '프로모션'))).toBeNull();
    expect(priceTrendTarget(pizza('샘스테이크', '프리미엄', ''))).toBeNull();
  });

  test('사이드는 단일 규격이라 L 칸에 소분류를 구분으로 올린다', () => {
    expect(
      priceTrendTarget({
        status: 'active',
        category: '사이드',
        subCategory: '치킨',
        menuName: '핫윙4PCS',
        size: null,
      })
    ).toEqual({ series: 'side', group: '치킨', name: '핫윙4PCS', size: 'L' });
  });

  test('단종 메뉴와 다른 분류는 올리지 않는다', () => {
    expect(
      priceTrendTarget({ ...pizza('샘스테이크 피자 L', '프리미엄'), status: 'discontinued' })
    ).toBeNull();
    expect(priceTrendTarget({ status: 'active', category: '음료', menuName: '콜라' })).toBeNull();
  });

  test('이번 달은 연-월 형식이다', () => {
    expect(currentMonth(new Date(2026, 11, 10))).toBe('2026-12');
    expect(currentMonth(new Date(2027, 0, 3))).toBe('2027-01');
  });
});
