'use client';
import { UnmatchedBulkRulePanel } from './UnmatchedBulkRulePanel';

export function UnmatchedBulkActions({
  selectedCount,
  selectableCount = 0,
  onSelectAll,
  confirmBulk,
  bulkBusy,
  showBulkRule,
  bulkRuleBusy,
  bulkRuleCat,
  bulkRuleGroup,
  bulkRuleDetail,
  categoryOptions,
  canEdit = false,
  onClearSelection,
  onCancelBulkConfirm,
  onConfirmBulkExclude,
  onToggleBulkRule,
  onAskBulkExclude,
  onBulkRuleCatChange,
  onBulkRuleGroupChange,
  onBulkRuleDetailChange,
  onCancelBulkRule,
  onApplyBulkRule,
}) {
  const hasSelection = selectedCount > 0;

  return (
    <div style={{ marginBottom: 12 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '10px 16px',
          minHeight: 48,
          boxSizing: 'border-box',
          background: hasSelection ? 'var(--accent-soft)' : 'var(--surface-2)',
          borderRadius: showBulkRule && hasSelection ? '8px 8px 0 0' : 8,
        }}
      >
        {hasSelection ? (
          <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent-text)' }}>
            <b>{selectedCount}건</b> 선택됨
          </span>
        ) : (
          <span style={{ fontSize: 13, color: 'var(--text-3)' }}>
            항목을 선택하면 일괄 분류·제외할 수 있어요
          </span>
        )}
        {!hasSelection ? (
          <button
            className="btn sm"
            onClick={onSelectAll}
            disabled={!canEdit || selectableCount === 0}
          >
            전체 선택 ({selectableCount}건)
          </button>
        ) : confirmBulk ? (
          <span style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
            <span style={{ fontSize: 12, color: 'var(--negative)' }}>
              선택한 항목을 모두 제외 처리할까요?
            </span>
            <button className="btn sm" onClick={onCancelBulkConfirm} disabled={bulkBusy}>
              취소
            </button>
            <button
              className="btn sm"
              onClick={onConfirmBulkExclude}
              disabled={bulkBusy || !canEdit}
              style={{
                background: 'var(--negative)',
                color: '#fff',
                borderColor: 'var(--negative)',
              }}
            >
              {bulkBusy ? '처리 중...' : '일괄 제외 확인'}
            </button>
          </span>
        ) : (
          <span style={{ display: 'inline-flex', gap: 6 }}>
            {selectedCount < selectableCount && (
              <button className="btn sm" onClick={onSelectAll} disabled={!canEdit}>
                전체 선택 ({selectableCount}건)
              </button>
            )}
            <button className="btn sm" onClick={onClearSelection}>
              선택 해제
            </button>
            <button className="btn sm" onClick={onToggleBulkRule} disabled={!canEdit}>
              {showBulkRule ? '분류 적용 닫기' : '분류 일괄 적용'}
            </button>
            <button
              className="btn sm"
              onClick={onAskBulkExclude}
              disabled={!canEdit}
              style={{ color: 'var(--negative)' }}
            >
              선택 일괄 제외
            </button>
          </span>
        )}
      </div>

      {hasSelection && showBulkRule && (
        <UnmatchedBulkRulePanel
          category={bulkRuleCat}
          groupName={bulkRuleGroup}
          detailName={bulkRuleDetail}
          categoryOptions={categoryOptions}
          busy={bulkRuleBusy}
          selectedCount={selectedCount}
          canEdit={canEdit}
          onCategoryChange={onBulkRuleCatChange}
          onGroupChange={onBulkRuleGroupChange}
          onDetailChange={onBulkRuleDetailChange}
          onCancel={onCancelBulkRule}
          onApply={onApplyBulkRule}
        />
      )}
    </div>
  );
}
