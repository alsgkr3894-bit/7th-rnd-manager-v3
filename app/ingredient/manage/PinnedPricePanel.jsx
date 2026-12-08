'use client';
import { useEffect, useState } from 'react';
import { showToast } from '@/components/Toast';
import { formatNumber } from '@/lib/format';
import { setIngredientPinnedPrice } from '@/lib/ingredient';
import { getPriceHistoryByCode } from '@/lib/price';

export function PinnedPricePanel({ ingredient, onChanged }) {
  const productCode = ingredient?.productCode || '';
  const [history, setHistory] = useState(null);
  const [selectedId, setSelectedId] = useState('');
  const [pin, setPin] = useState(() =>
    ingredient?.pinnedPrice != null
      ? { price: ingredient.pinnedPrice, date: ingredient.pinnedPriceDate || '' }
      : null
  );
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    getPriceHistoryByCode(productCode)
      .then(list => {
        if (alive) setHistory(list);
      })
      .catch(err => {
        console.error('[ingredient/pinned-price] 단가 이력 로드 실패', err);
        if (alive) setHistory({ error: err.message || '알 수 없는 오류' });
      });
    return () => {
      alive = false;
    };
  }, [productCode]);

  const selected =
    (Array.isArray(history) ? history : []).find(item => String(item.fileId) === selectedId) ||
    null;

  async function save(next) {
    setBusy(true);
    try {
      await setIngredientPinnedPrice(ingredient.id, next);
      setPin(next ? { price: next.price, date: next.fileDate } : null);
      setSelectedId('');
      showToast(
        next ? `단가를 ${formatNumber(next.price)}원으로 고정했습니다` : '고정 단가를 해제했습니다',
        'ok'
      );
      onChanged?.();
    } catch (err) {
      console.error('[ingredient/pinned-price] 저장 실패', err);
      showToast('고정 단가 저장 실패: ' + err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      style={{
        fontSize: 12,
        padding: '10px 12px',
        background: 'var(--surface-2)',
        borderRadius: 8,
        border: '1px solid var(--border)',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div style={{ fontWeight: 700 }}>과거 단가로 고정</div>
      {pin ? (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span>
            고정 단가 <b>{formatNumber(pin.price)}원</b>
            {pin.date ? ` (${pin.date} 파일)` : ''} — 원가 계산에 최신 제때 단가 대신 쓰입니다.
          </span>
          <button type="button" className="btn" disabled={busy} onClick={() => save(null)}>
            고정 해제
          </button>
        </div>
      ) : (
        <div style={{ color: 'var(--text-3)' }}>
          고정하지 않으면 최신 제때 단가로 원가를 계산합니다.
        </div>
      )}
      {history == null ? (
        <div style={{ color: 'var(--text-3)' }}>단가 이력 불러오는 중…</div>
      ) : !Array.isArray(history) ? (
        <div style={{ color: 'var(--negative)' }}>
          단가 이력을 불러오지 못했습니다: {history.error}
        </div>
      ) : history.length === 0 ? (
        <div style={{ color: 'var(--text-3)' }}>이 제품코드의 제때 단가 이력이 없습니다.</div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="form-input"
            aria-label="고정할 단가 파일"
            value={selectedId}
            onChange={e => setSelectedId(e.target.value)}
            style={{ flex: 1, minWidth: 200 }}
          >
            <option value="">단가 파일 선택</option>
            {history.map(item => (
              <option key={item.fileId} value={String(item.fileId)}>
                {item.date} · {formatNumber(item.priceWithTax)}원
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn"
            disabled={busy || !selected}
            onClick={() =>
              save({
                price: selected.priceWithTax,
                fileId: selected.fileId,
                fileDate: selected.date,
              })
            }
          >
            이 단가로 고정
          </button>
        </div>
      )}
    </div>
  );
}
