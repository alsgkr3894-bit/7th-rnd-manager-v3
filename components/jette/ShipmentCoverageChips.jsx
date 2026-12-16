export function ShipmentCoverageChips({ coverage }) {
  if (!(coverage?.legacyFileCount > 0)) return null;
  const chipStyle = { background: 'var(--warn-soft)', color: 'var(--warn)', fontSize: 11 };
  return (
    <div style={{ marginTop: 6, display: 'flex', gap: 6, flexWrap: 'wrap' }}>
      <span className="chip" style={chipStyle}>
        업로드 당시 대상만 보관 — 이후 추가한 대상 제품은 반영 안 됨
      </span>
      {coverage.missedProductCount > 0 && (
        <span className="chip" style={chipStyle}>
          미반영 가능 {coverage.missedProductCount}개
        </span>
      )}
    </div>
  );
}
