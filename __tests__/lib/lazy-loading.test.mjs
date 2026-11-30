import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';
import { SEED_HASH_TAGS, SEED_MAIN_CATEGORIES } from '../../lib/ingredient/data/seed-categories.js';
import * as seed from '../../lib/ingredient/master-seed.js';

// 점검 7단계 2번: 눌러야 쓰는 기능과 큰 데이터는 일반 화면의 첫 로딩에 넣지 않는다.
const read = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

describe('지연 로딩', () => {
  test('홈 위젯 설정 창(끌어서 순서 바꾸기)은 열 때 받는다', () => {
    const page = read('app/page.jsx');
    expect(page).toContain("import('@/components/home/WidgetConfigModal')");
    expect(page).not.toMatch(/^import .*WidgetConfigModal/m);
  });

  test('통합 검색은 처음 열기 전에는 그리지 않고, 받는 동안 안내를 보여준다', () => {
    const shell = read('components/AppShell.jsx');
    expect(shell).toContain('{(paletteUsed || paletteOpen) && (');
    expect(shell).toContain('<LazyNotice text="검색을 여는 중…" />');
  });

  test('식자재 묶음 진입점은 큰 시드 데이터를 끌어오지 않는다', () => {
    const barrel = read('lib/ingredient/index.js');
    expect(barrel).toContain("from './data/seed-categories'");
    expect(barrel).not.toContain('master-seed');
    expect(seed.SEED_MAIN_CATEGORIES).toBe(SEED_MAIN_CATEGORIES);
    expect(seed.SEED_HASH_TAGS).toBe(SEED_HASH_TAGS);
  });

  test.each([
    'hooks/useHomeDashboardData.js',
    'hooks/usePageStats.js',
    'lib/stats/upload-status.js',
    'lib/report/package-plan.js',
  ])('%s 는 판매 규칙이 딸린 묶음 진입점을 쓰지 않는다', file => {
    expect(read(file)).not.toMatch(/['"]@\/lib\/sales['"]/);
  });

  test('홈 설정 창은 대화상자로 알려진다', () => {
    expect(read('components/home/WidgetConfigModal.jsx')).toContain('role="dialog"');
  });
});
