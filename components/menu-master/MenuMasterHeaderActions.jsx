'use client';

import { Icon } from '@/components/icons';

export function MenuMasterHeaderActions({
  hasRows,
  isViewer,
  isMain,
  seeding,
  resetting,
  importingToppings,
  exportCount = 0,
  onExportCsv,
  onSeed,
  onImportToppings,
  onReset,
  onAdd,
}) {
  return (
    <>
      <button
        className="btn"
        onClick={onExportCsv}
        disabled={!hasRows}
        style={{ color: 'var(--text-2)' }}
        title="현재 필터 결과 전체(모든 페이지)를 CSV 파일로 내려받습니다. Excel에서 열 수 있어요."
      >
        <Icon.download style={{ width: 14, height: 14 }} /> 필터 결과 CSV · {exportCount}개
      </button>
      {isMain && (
        <button className="btn" onClick={onSeed} disabled={seeding || isViewer}>
          <Icon.download style={{ width: 14, height: 14 }} />
          {seeding ? '등록 중…' : '기본 코드 등록'}
        </button>
      )}
      {isMain && (
        <button
          className="btn"
          onClick={onImportToppings}
          disabled={importingToppings || isViewer}
          title="영양 토핑 마스터에 등록된 토핑을 추가토핑 메뉴로 가져옵니다"
        >
          <Icon.download style={{ width: 14, height: 14 }} />
          {importingToppings ? '가져오는 중…' : '추가토핑 가져오기'}
        </button>
      )}
      <button
        className="btn"
        onClick={onReset}
        disabled={resetting || isViewer}
        style={{ color: 'var(--negative)' }}
      >
        <Icon.trash style={{ width: 14, height: 14 }} />
        {resetting ? '처리 중…' : '초기화'}
      </button>
      <button className="btn primary" onClick={onAdd} disabled={isViewer}>
        <Icon.plus style={{ width: 14, height: 14 }} /> 메뉴 추가
      </button>
    </>
  );
}
