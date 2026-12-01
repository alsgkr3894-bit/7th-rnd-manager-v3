import { readFileSync } from 'fs';
import { resolve } from 'path';

const read = path => readFileSync(resolve(path), 'utf8');

describe('다시 불러오는 동안의 화면', () => {
  test('보고서 생성은 불러오는 중·다시 계산 중·조회 실패 상태에서 막힌다', () => {
    expect(read('components/report/ReportBuilderShell.jsx')).toContain(
      'disabled={generating || isLoading || refreshing || Boolean(safeDataError)}'
    );
  });

  test('원가 보고서는 이전 미리보기를 두고 다시 계산한다', () => {
    const page = read('app/report/cost/page.jsx');
    expect(page).toContain('keepDataOnReload: true');
    expect(page).toContain('isLoading={isLoading && !data}');
    expect(page).toContain('refreshing={isLoading && Boolean(data)}');
  });

  test('마진 보고서·마진표·전체 요약은 처음 읽을 때만 화면을 비운다', () => {
    expect(read('components/report/margin/MarginReportBuilderContent.jsx')).toContain(
      'refreshing={loading && rows.length > 0}'
    );
    expect(read('app/cost/margin/page.jsx')).toContain('if (loading && rows.length === 0)');
    expect(read('app/cost/margin/page.jsx')).toContain('disabled={!stats || !canEdit || loading}');
    const summary = read('app/cost/all-summary/page.jsx');
    expect(summary).toContain('const initialLoading = loading && !rawData');
    expect(summary).toContain('disabled={loading}');
  });

  test('식자재 관리는 처음 읽을 때만 로딩으로 알린다', () => {
    expect(read('app/ingredient/manage/useIngredientManageData.js')).toContain(
      'loading: loading && !data'
    );
  });

  test('가격 보고서는 기간이 바뀌면 이전 값을 비운다', () => {
    expect(read('app/report/price/page.jsx')).toContain('keepDataOnReload: false');
  });
});
