import { renderHomeDashboardRow } from '@/components/home/home-dashboard-rows/homeDashboardRowRenderer';
import { WidgetBoundary } from '@/components/WidgetBoundary';

/** 렌더 함수에서 난 오류도 위젯 경계가 잡도록 컴포넌트로 감싼다 */
function HomeDashboardRow({ rowId, context }) {
  return renderHomeDashboardRow(rowId, context);
}

export function HomeDashboardRows({ rowsToRender = [], ...context }) {
  return rowsToRender.map(rowId => (
    <WidgetBoundary key={rowId} name={rowId}>
      <HomeDashboardRow rowId={rowId} context={context} />
    </WidgetBoundary>
  ));
}
