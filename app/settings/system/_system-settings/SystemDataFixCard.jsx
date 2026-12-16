'use client';
import { useState } from 'react';
import { showToast } from '@/components/Toast';
import { getAll, initDB, isAuthoritativeClient, runTransaction } from '@/lib/db';
import { getActiveBrandId } from '@/lib/active-brand';
import { assertActiveAdmin } from '@/lib/auth/guard';
import { downloadRecoveryPoint, recoveryNote } from '@/lib/backup/recovery-point';
import { downloadJson, makeFileName } from '@/lib/download';
import {
  DATA_FIX_BRAND_ID,
  DATA_FIX_ID,
  DATA_FIX_STORES,
  FIELD_LABELS,
  FIX_LABELS,
  buildDataFixPlan,
  describeCostImpact,
  formatPlanValue,
} from './dataFix20261216Plan';

async function readPlan() {
  await initDB();
  const entries = await Promise.all(
    DATA_FIX_STORES.map(async store => [store, await getAll(store)])
  );
  return buildDataFixPlan(Object.fromEntries(entries), { now: new Date().toISOString() });
}

/** 한 트랜잭션 안에서 각 행이 미리보기 때와 똑같은지 확인하고 바꾼다. 하나라도 다르면 전부 되돌린다. */
async function applyPlanRows(rows) {
  const stores = [...new Set(rows.map(entry => entry.store))];
  let conflict = null;
  try {
    await runTransaction(stores, 'readwrite', tx => {
      for (const entry of rows) {
        const store = tx.objectStore(entry.store);
        const request = store.get(entry.id);
        request.onsuccess = () => {
          if (conflict) return;
          if (JSON.stringify(request.result) !== JSON.stringify(entry.before)) {
            conflict = `${entry.store} #${entry.id} 행이 미리보기 뒤에 바뀌었습니다`;
            tx.abort();
            return;
          }
          store.put(entry.after);
        };
      }
    });
  } catch (error) {
    if (conflict)
      throw new Error(`${conflict}. 아무것도 바꾸지 않았습니다. 미리보기를 다시 하세요.`);
    throw error;
  }
}

function downloadBeforeRows(rows) {
  downloadJson(
    {
      version: `data-fix-${DATA_FIX_ID}-before-v1`,
      brandId: DATA_FIX_BRAND_ID,
      exportedAt: new Date().toISOString(),
      rows: rows.map(({ store, id, before }) => ({ store, id, before })),
    },
    makeFileName(`데이터보정_${DATA_FIX_ID}_변경전`, 'json')
  );
}

const cell = { padding: '4px 6px', borderBottom: '1px solid var(--border)', fontSize: 12 };

function ChangeTable({ items, showCost }) {
  return (
    <div className="table-wrap" style={{ maxHeight: 420, overflow: 'auto', marginTop: 8 }}>
      <table className="data-table">
        <thead>
          <tr>
            <th style={cell}>보정</th>
            <th style={cell}>메뉴·대상</th>
            <th style={cell}>식자재명</th>
            <th style={cell}>항목</th>
            <th style={cell}>기존값</th>
            <th style={cell}>변경값</th>
            <th style={cell}>경로</th>
            <th style={cell}>{showCost ? '예상 원가 영향' : '사유'}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={`${item.store}-${item.recordId}-${item.path}-${item.field}-${index}`}>
              <td style={cell}>
                {item.fix}. {FIX_LABELS[item.fix]}
              </td>
              <td style={cell}>{item.label}</td>
              <td style={cell}>{item.ingredientName || '-'}</td>
              <td style={cell}>{FIELD_LABELS[item.field] || item.field || '-'}</td>
              <td style={cell}>{formatPlanValue(item.oldValue)}</td>
              <td style={cell}>{formatPlanValue(item.newValue)}</td>
              <td style={cell}>
                {item.store} #{item.recordId ?? '-'} {item.path}
              </td>
              <td style={cell}>
                {showCost
                  ? describeCostImpact(item)
                  : [
                      item.reason,
                      item.actual !== undefined && `현재 ${formatPlanValue(item.actual)}`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SystemDataFixCard({ isAdmin, showConfirm }) {
  const [plan, setPlan] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [beforeRows, setBeforeRows] = useState(null);
  const brandOk = getActiveBrandId() === DATA_FIX_BRAND_ID;

  async function handlePreview() {
    setBusy(true);
    setError('');
    try {
      setPlan(await readPlan());
    } catch (err) {
      setError(err?.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleApply() {
    if (!plan?.rows.length) return;
    const ok = await showConfirm({
      title: `데이터 보정 ${DATA_FIX_ID} 적용`,
      message:
        `${plan.changes.length}건(${plan.rows.length}행)을 바꿉니다. 원가가 바뀌는 메뉴는 스프라이트355ml 하나입니다.\n` +
        '적용 전에 네 저장소의 복구 파일과 변경 전 행 파일을 내려받습니다.',
      confirmLabel: '적용',
      danger: true,
    });
    if (!ok) return;
    setBusy(true);
    setError('');
    try {
      await assertActiveAdmin('데이터 보정');
      if (getActiveBrandId() !== DATA_FIX_BRAND_ID)
        throw new Error('7번가 브랜드에서만 적용합니다.');
      if (!isAuthoritativeClient())
        throw new Error('운영 PC(서버로 저장하는 브라우저)에서만 적용합니다.');
      const recovery = await downloadRecoveryPoint(DATA_FIX_STORES, '데이터보정');
      setBeforeRows(plan.rows);
      downloadBeforeRows(plan.rows);
      await applyPlanRows(plan.rows);
      showToast(`데이터 보정 ${plan.changes.length}건 적용${recoveryNote(recovery)}`, 'ok');
      setPlan(await readPlan());
    } catch (err) {
      const message = err?.message || String(err);
      setError(message);
      showToast(`데이터 보정 실패: ${message}`, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
        데이터 보정 {DATA_FIX_ID} (대표 승인)
      </h2>
      <p style={{ fontSize: 13, color: 'var(--text-3)', marginBottom: 12, lineHeight: 1.6 }}>
        스프라이트355ml 식자재 연결, 단위 g→개, 코드 없는 수동 식자재 줄의 연결 키, 식자재 이름
        통일을 한 번에 고칩니다. 미리보기로 모든 변경을 확인한 뒤 적용하세요. 다시 실행해도 이미
        고친 항목은 바꾸지 않습니다.
      </p>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn sm"
          disabled={busy || !brandOk}
          onClick={handlePreview}
        >
          미리보기
        </button>
        <button
          type="button"
          className="btn primary sm"
          disabled={!isAdmin || busy || !brandOk || !plan?.rows.length}
          onClick={handleApply}
        >
          {busy ? '처리 중…' : `적용 ${plan?.changes.length ?? 0}건`}
        </button>
        {beforeRows && (
          <button type="button" className="btn sm" onClick={() => downloadBeforeRows(beforeRows)}>
            변경 전 행 다시 받기
          </button>
        )}
        {!brandOk && (
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>7번가 브랜드에서만 씁니다</span>
        )}
        {!isAdmin && (
          <span style={{ fontSize: 12, color: 'var(--text-3)' }}>관리자만 적용할 수 있습니다</span>
        )}
      </div>
      {error && (
        <div style={{ color: 'var(--negative)', fontSize: 13, marginTop: 10 }}>{error}</div>
      )}
      {plan && (
        <div style={{ fontSize: 13, marginTop: 12 }}>
          바꿀 항목 <b>{plan.changes.length}건</b> · 이미 적용 {plan.done.length}건 · 건너뜀(현재
          값이 다름) {plan.conflicts.length}건 · 제외 {plan.skipped.length}건
          {plan.changes.length > 0 && <ChangeTable items={plan.changes} showCost />}
          {plan.conflicts.length > 0 && (
            <>
              <h3 style={{ fontSize: 13, marginTop: 12 }}>건너뜀</h3>
              <ChangeTable items={plan.conflicts} />
            </>
          )}
          {plan.skipped.length > 0 && (
            <>
              <h3 style={{ fontSize: 13, marginTop: 12 }}>제외</h3>
              <ChangeTable items={plan.skipped} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
