'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ComboBox } from '@/components/ui/ComboBox';
import { showToast } from '@/components/Toast';
import { useConfirmDialog } from '@/hooks/useConfirmDialog';
import {
  buildReplacementLinks,
  describeReplacementLinkChanges,
  REPLACEMENT_LINK_EFFECT,
  replacementCodeKey,
} from '@/lib/ingredient/replacement-links';
import {
  applyReplacementLinkChange,
  getIngredientUsageCounts,
  getReplacementLinkIngredients,
  previewReplacementLinkChange,
  restoreReplacementLinkRows,
} from '@/lib/ingredient/replacement-link-edit';
import { substituteOptionLabel, substituteRowCode } from '@/lib/ingredient/substitute-options';

function StatusTag({ item }) {
  const label = !item.exists ? '목록에 없음' : item.active ? '사용 중' : '단종';
  const color = !item.exists
    ? 'var(--negative)'
    : item.active
      ? 'var(--positive)'
      : 'var(--text-3)';
  return (
    <span
      style={{
        fontSize: 10.5,
        fontWeight: 600,
        color,
        border: `1px solid ${color}`,
        borderRadius: 4,
        padding: '0 5px',
        marginLeft: 4,
        whiteSpace: 'nowrap',
      }}
    >
      {label}
    </span>
  );
}

function ChainItem({ item, strong }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', fontWeight: strong ? 700 : 500 }}>
      {item.name || item.productCode}
      <span style={{ color: 'var(--text-3)', fontWeight: 400, marginLeft: 3 }}>
        ({item.productCode})
      </span>
      <StatusTag item={item} />
    </span>
  );
}

function usageText(usage) {
  if (!usage) return '사용처 없음';
  return `레시피 ${usage.menuRecipe} · 세트/그룹 ${usage.recipeGroup} · 엣지/도우 ${usage.edge}`;
}

function LinkEditor({ options, initialTarget, onSubmit, onCancel, busy }) {
  const [predQuery, setPredQuery] = useState('');
  const [targetQuery, setTargetQuery] = useState(initialTarget || '');
  const labels = useMemo(() => options.map(o => o.label), [options]);
  const find = query => options.find(o => o.label === query.trim()) || null;
  const pred = find(predQuery);
  const target = find(targetQuery);
  return (
    <div
      style={{
        display: 'flex',
        gap: 8,
        flexWrap: 'wrap',
        alignItems: 'center',
        padding: '10px 12px',
        borderRadius: 8,
        background: 'var(--surface-2)',
      }}
    >
      <ComboBox
        value={predQuery}
        onChange={setPredQuery}
        options={labels}
        placeholder="이전 식자재(식자재명 또는 제품코드)"
        inputClassName="form-input"
        maxItems={8}
        style={{ flex: '1 1 220px' }}
      />
      <span style={{ color: 'var(--text-3)' }}>→</span>
      <ComboBox
        value={targetQuery}
        onChange={setTargetQuery}
        options={labels}
        placeholder="현재 식자재(식자재명 또는 제품코드)"
        inputClassName="form-input"
        maxItems={8}
        style={{ flex: '1 1 220px' }}
        disabled={!!initialTarget}
      />
      <button
        type="button"
        className="btn primary sm"
        disabled={!pred || !target || busy}
        onClick={() => onSubmit({ productCode: target.code, predecessorCode: pred.code })}
      >
        연결 저장
      </button>
      <button type="button" className="btn sm" onClick={onCancel} disabled={busy}>
        취소
      </button>
    </div>
  );
}

/** 식자재 관리 › 대체 연결 탭 — 이전 → 현재 식자재 연결 목록·이상 표시·수정 */
export function IngredientReplacementLinksPanel({ canEdit = false, onChanged }) {
  const [state, setState] = useState({ loading: true, ingredients: [], usage: new Map() });
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState(null);
  const [busy, setBusy] = useState(false);
  const { showConfirm, confirmElement } = useConfirmDialog();

  const load = useCallback(async () => {
    try {
      const [ingredients, usage] = await Promise.all([
        getReplacementLinkIngredients(),
        getIngredientUsageCounts(),
      ]);
      setState({ loading: false, ingredients, usage });
    } catch (err) {
      setState(prev => ({ ...prev, loading: false }));
      showToast('대체 연결을 불러오지 못했습니다: ' + err.message, 'error');
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const links = useMemo(() => buildReplacementLinks(state.ingredients), [state.ingredients]);
  const anomalyCount = links.filter(link => link.anomalies.length > 0).length;
  const options = useMemo(
    () =>
      state.ingredients
        .filter(row => substituteRowCode(row))
        .map(row => ({
          code: substituteRowCode(row),
          label:
            substituteOptionLabel(row) + (row.discontinued || row.excluded ? ' · 단종/숨김' : ''),
        }))
        .sort((a, b) => a.label.localeCompare(b.label, 'ko')),
    [state.ingredients]
  );
  const visible = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return links;
    return links.filter(link =>
      link.chain
        .concat(link.from, link.to)
        .some(
          item =>
            item.name.toLowerCase().includes(query) ||
            item.productCode.toLowerCase().includes(query)
        )
    );
  }, [links, search]);

  async function runChange(change, title) {
    if (!canEdit || busy) return;
    setBusy(true);
    try {
      let plan;
      try {
        plan = await previewReplacementLinkChange(change);
      } catch (err) {
        showToast(err.message, 'error');
        return;
      }
      const confirmed = await showConfirm({
        title,
        message: [
          ...describeReplacementLinkChanges(plan),
          ...plan.warnings.map(w => `주의: ${w}`),
          '',
          '레시피는 바뀌지 않습니다(연결 기록만 고칩니다).',
          REPLACEMENT_LINK_EFFECT,
        ].join('\n'),
        confirmLabel: '변경',
        danger: plan.warnings.length > 0,
      });
      if (!confirmed) return;
      const result = await applyReplacementLinkChange(change);
      setEditor(null);
      await load();
      onChanged?.();
      showToast(`대체 연결을 바꿨습니다 (식자재 ${result.changes.length}개)`, 'ok', 5000, {
        label: '실행취소',
        onClick: async () => {
          try {
            await restoreReplacementLinkRows(result.previousRows);
            await load();
            onChanged?.();
            showToast('대체 연결 변경을 되돌렸습니다', 'ok');
          } catch (err) {
            showToast('실행취소 실패: ' + err.message, 'error');
          }
        },
      });
    } catch (err) {
      showToast('대체 연결 변경 실패: ' + err.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const targetLabelOf = code =>
    options.find(o => replacementCodeKey(o.code) === replacementCodeKey(code))?.label || '';

  return (
    <div
      className="card"
      style={{ padding: '18px 20px', display: 'flex', flexDirection: 'column', gap: 14 }}
    >
      {confirmElement}
      <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ fontSize: 13, fontWeight: 700 }}>
          대체 연결{' '}
          <span style={{ fontSize: 11, fontWeight: 400, color: 'var(--text-3)' }}>
            ({links.length}){anomalyCount > 0 && ` · 확인 필요 ${anomalyCount}`}
          </span>
        </div>
        <input
          className="input"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="식자재명 또는 제품코드 검색"
          style={{ fontSize: 12, height: 30, flex: '0 1 240px' }}
        />
        {canEdit && (
          <button
            type="button"
            className="btn sm"
            style={{ marginLeft: 'auto' }}
            onClick={() => setEditor({ key: 'new', target: '' })}
            disabled={busy}
          >
            새 연결 추가
          </button>
        )}
      </div>
      <div style={{ fontSize: 12, color: 'var(--text-3)', lineHeight: 1.6 }}>
        {REPLACEMENT_LINK_EFFECT} 여기서 바꾸면 연결 기록만 고치고 레시피는 바꾸지 않습니다.
      </div>
      {editor?.key === 'new' && (
        <LinkEditor
          options={options}
          busy={busy}
          onSubmit={change => runChange(change, '대체 연결 추가')}
          onCancel={() => setEditor(null)}
        />
      )}

      {state.loading ? (
        <div className="skeleton" style={{ height: 120 }} />
      ) : visible.length === 0 ? (
        <div style={{ fontSize: 13, color: 'var(--text-3)' }}>
          {links.length === 0 ? '대체 연결된 식자재가 없습니다' : '검색 결과가 없습니다'}
        </div>
      ) : (
        visible.map(link => {
          const key = `${link.from.productCode}>${link.to.productCode}`;
          return (
            <div
              key={key}
              style={{
                border: `1px solid ${link.anomalies.length ? 'var(--warn)' : 'var(--border)'}`,
                borderRadius: 10,
                padding: '10px 12px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 6,
                  alignItems: 'center',
                  fontSize: 13,
                }}
              >
                <span style={{ fontSize: 11, color: 'var(--text-3)' }}>이전</span>
                <ChainItem item={link.from} />
                <span style={{ color: 'var(--text-3)' }}>→</span>
                <span style={{ fontSize: 11, color: 'var(--text-3)' }}>현재</span>
                <ChainItem item={link.to} strong />
              </div>
              {link.chain.length > 2 && (
                <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
                  전체 연결:{' '}
                  {link.chain.map(item => `${item.name || item.productCode}`).join(' → ')}
                </div>
              )}
              <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
                현재 식자재 사용처: {usageText(state.usage.get(link.to.productCode.toUpperCase()))}
              </div>
              {link.anomalies.length > 0 && (
                <div style={{ fontSize: 12, color: 'var(--warn)', lineHeight: 1.6 }}>
                  확인 필요: {link.anomalies.join(' · ')}
                </div>
              )}
              {canEdit && (
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn sm"
                    disabled={busy}
                    onClick={() =>
                      runChange(
                        {
                          productCode: link.to.productCode,
                          predecessorCode: '',
                          unlinkFrom: link.from.productCode,
                        },
                        '대체 연결 해제'
                      )
                    }
                  >
                    연결 해제
                  </button>
                  {link.to.exists && (
                    <button
                      type="button"
                      className="btn sm"
                      disabled={busy}
                      onClick={() => setEditor({ key, target: link.to.productCode })}
                    >
                      이전 식자재 변경
                    </button>
                  )}
                </div>
              )}
              {editor?.key === key && (
                <LinkEditor
                  options={options}
                  initialTarget={targetLabelOf(editor.target)}
                  busy={busy}
                  onSubmit={change => runChange(change, '이전 식자재 변경')}
                  onCancel={() => setEditor(null)}
                />
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
