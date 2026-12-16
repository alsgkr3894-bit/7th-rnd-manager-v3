import { formatNumber, formatUnitPrice } from '@/lib/format';

export function ManageRowPriceCell({
  priceWithTax,
  isPieceUnit = false,
  unitPrice = null,
  pieceWeightGrams = null,
  perGramPrice = null,
  pinnedPrice = null,
  pinnedPriceDate = '',
  freeProvided = false,
}) {
  const missing = priceWithTax == null;
  // 포장단위가 '개'일 때만 1개당 원가·g 정보를 보조로 보여준다. unitPrice는 이미 "1개당 원가"다
  // (calcUnitPrice가 포장수량으로 나눔) — priceWithTax(포장 전체 가격)와는 다른 값이다.
  const showPieceInfo = isPieceUnit && unitPrice != null;
  return (
    <td
      className="num right"
      style={{ fontWeight: 600, fontSize: 12, color: missing ? 'var(--warn)' : undefined }}
    >
      {missing ? (
        '미입력'
      ) : (
        <>
          {formatNumber(priceWithTax)}
          <span className="unit">원</span>
        </>
      )}
      {freeProvided && (
        <span
          className="chip"
          title="기본제공(무상) — 단가 0원이 정상이라 원가 0원으로 계산합니다"
          style={{ fontSize: 10, minHeight: 0, padding: '1px 6px', marginLeft: 4 }}
        >
          기본제공
        </span>
      )}
      {pinnedPrice != null && (
        <div
          style={{ fontSize: 11, fontWeight: 600, color: 'var(--accent)', marginTop: 2 }}
          title="원가 계산에 이 고정 단가가 최신 제때 단가 대신 쓰입니다"
        >
          고정 {formatNumber(pinnedPrice)}원{pinnedPriceDate ? ` (${pinnedPriceDate})` : ''}
        </div>
      )}
      {showPieceInfo && (
        <div style={{ fontSize: 11, fontWeight: 500, color: 'var(--text-3)', marginTop: 2 }}>
          1개당 {formatUnitPrice(unitPrice)}
          {pieceWeightGrams != null && ` · ${formatNumber(pieceWeightGrams)}g`}
          {perGramPrice != null && ` (g당 ${formatUnitPrice(perGramPrice)})`}
        </div>
      )}
    </td>
  );
}
