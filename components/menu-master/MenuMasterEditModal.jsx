'use client';
import { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@/components/icons';
import { OVERLAY_COLOR } from '@/lib/ui/styles';
import { makeFieldUpdater } from '@/lib/ui/form-state';
import { parseOptionalNonNegativeNumber } from '@/lib/parse';
import { useKeyboardSave } from '@/hooks/useKeyboardSave';
import { MenuMasterEditFields } from '@/components/menu-master/MenuMasterEditFields';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { showToast } from '@/components/Toast';
import { confirmDiscardDraft } from '@/lib/ui/unsaved-changes';
import { useMenuCodeConflict } from '@/components/menu-master/useMenuCodeConflict';
import { getAllMenuMaster } from '@/lib/menu-master/store';
import { findMenuCodeConflict } from '@/lib/menu-master/linked-code-plan';
import {
  formatMenuCodeCascadeSummary,
  hasSiblingSharingBase,
} from '@/lib/menu-master/linked-code-plan';

function summarizeMissingNames(names = []) {
  const list = names.filter(Boolean);
  if (!list.length) return '';
  const shown = list.slice(0, 4).join(', ');
  return list.length > 4 ? `${shown} 외 ${list.length - 4}개` : shown;
}

function formatMissingConfirmPart(label, count, names) {
  if (!count) return null;
  const nameSummary = summarizeMissingNames(names);
  return nameSummary ? `${label} ${count}개: ${nameSummary}` : `${label} ${count}개`;
}

function formatMissingConfirmMessage(missingConfirm) {
  return (
    [
      formatMissingConfirmPart(
        '수량 미입력',
        missingConfirm?.missingQ,
        missingConfirm?.missingQuantityNames
      ),
      formatMissingConfirmPart(
        '단가 없음',
        missingConfirm?.missingP,
        missingConfirm?.missingPriceNames
      ),
    ]
      .filter(Boolean)
      .join(' · ') + ' — 누락된 상태로 저장하시겠습니까?'
  );
}

export function MenuMasterEditModal({
  row,
  isNew,
  onSave,
  onClose,
  presetCategories = [],
  onRecipeSaved,
  initialFocus = null,
}) {
  const [form, setForm] = useState({
    menuCode: row?.menuCode || '',
    menuName: row?.menuName || '',
    category: row?.category || presetCategories[0] || '',
    subCategory: row?.subCategory || '',
    size: row?.size || '',
    edgeKey: row?.edgeKey || '',
    price: row?.price != null ? String(row.price) : '',
    status: row?.status || 'active',
    discontinuedAt: row?.discontinuedAt || '',
    note: row?.note || '',
    excludeFromOrigin: row?.excludeFromOrigin === true,
    hidden: row?.hidden === true,
    componentOnly: row?.componentOnly === true,
    nutritionExempt: row?.nutritionExempt === true,
    outputMenuCode: row?.outputMenuCode || '',
    photo: row?.photo && row.photo.data ? row.photo : null,
  });
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [missingConfirm, setMissingConfirm] = useState(null);
  const [touched, setTouched] = useState(false);
  // 새 메뉴 추가 중 메뉴 저장은 성공했는데(insert) 이어지는 레시피 저장이 실패하면,
  // 모달을 닫지 않고 그대로 유지해 재시도할 수 있게 한다 — 재시도부터는 이미 만들어진
  // 행을 갱신하는(update) 흐름이어야 하므로 그 id를 기억해둔다.
  const [persistedRow, setPersistedRow] = useState(row);
  const savingRef = useRef(false);
  const skipMissingCheckRef = useRef(false);
  const containerRef = useRef(null);
  const recipeSectionRef = useRef(null);
  const set = makeFieldUpdater(setForm);
  const trimmedMenuCode = form.menuCode.trim();
  const { rows: allMenuRows, conflict: codeConflict } = useMenuCodeConflict(
    trimmedMenuCode,
    persistedRow?.id ?? row?.id
  );
  const codeChanged = !isNew && !!row?.menuCode && trimmedMenuCode !== row.menuCode;
  const canSave = trimmedMenuCode && form.menuName.trim() && !codeConflict;

  async function submit() {
    if (savingRef.current) return; // 저장 진행 중 재진입(Ctrl+S 연타) 방지
    const errs = {};
    if (!form.menuCode.trim()) errs.menuCode = '메뉴코드를 입력하세요';
    if (!form.menuName.trim()) errs.menuName = '메뉴명을 입력하세요';
    const price = parseOptionalNonNegativeNumber(form.price);
    if (!price.ok) errs.price = '판매가는 0 이상의 숫자만 입력하세요';
    if (!errs.menuCode) {
      const conflict = findMenuCodeConflict(
        await getAllMenuMaster(),
        trimmedMenuCode,
        persistedRow?.id ?? row?.id
      );
      if (conflict) errs.menuCode = `이미 있는 메뉴코드입니다 (${conflict.menuName})`;
    }
    if (Object.keys(errs).length) {
      setErrors(errs);
      return;
    }

    // 레시피 누락 항목 확인 (한 번만)
    if (!skipMissingCheckRef.current) {
      const summary = recipeSectionRef.current?.getRecipeSummary?.();
      const validation = recipeSectionRef.current?.getRecipeValidation?.();
      if (summary) {
        const missingQ =
          (summary.missingDirectQuantityCount || 0) + (summary.missingCommonQuantityCount || 0);
        const missingP =
          (summary.missingDirectPriceCount || 0) + (summary.missingCommonPriceCount || 0);
        if (missingQ > 0 || missingP > 0) {
          setMissingConfirm({
            missingQ,
            missingP,
            missingQuantityNames: validation?.missingQuantityNames || [],
            missingPriceNames: validation?.missingPriceNames || [],
          });
          return;
        }
      }
    }
    skipMissingCheckRef.current = false;

    setErrors({});
    savingRef.current = true;
    setSaving(true);
    const payload = {
      ...(persistedRow || {}),
      menuCode: form.menuCode.trim(),
      menuName: form.menuName.trim(),
      category: form.category,
      subCategory: form.subCategory,
      size: form.size.trim() || null,
      edgeKey: form.edgeKey,
      price: price.value,
      status: form.status,
      discontinuedAt: form.status === 'discontinued' ? form.discontinuedAt : '',
      note: form.note,
      excludeFromOrigin: form.excludeFromOrigin,
      hidden: form.hidden,
      componentOnly: form.componentOnly,
      nutritionExempt: form.nutritionExempt,
      outputMenuCode: form.outputMenuCode,
      photo: form.photo,
    };
    try {
      const result = await onSave(payload, {
        closeModal: false,
        reloadAfter: false,
        toast: false,
        throwOnError: true,
      });
      if (result?.id != null && !persistedRow?.id) {
        setPersistedRow({ ...payload, id: result.id });
      }
      try {
        await recipeSectionRef.current?.saveRecipe?.({
          showSuccessToast: false,
          showErrorToast: false,
          runOnSaved: false,
          throwOnError: true,
        });
      } catch (recipeErr) {
        // 메뉴 기본정보는 이미 저장됐다 — 모달을 닫지 않고 레시피만 다시 저장할 수
        // 있게 둔다(위 setPersistedRow로 다음 저장은 update 경로를 탄다).
        await onRecipeSaved?.();
        showToast(
          `메뉴는 저장됐지만 레시피 저장 실패: ${recipeErr?.message || recipeErr} — 다시 저장을 누르면 레시피만 재시도됩니다`,
          'error'
        );
        return;
      }
      await onRecipeSaved?.();
      onClose();
      if (result?.mode === 'update' && !payload.id) {
        showToast(
          `기존 항목(${payload.menuCode}) 갱신됨 — 새 항목으로 추가되지 않았습니다`,
          'warn'
        );
      } else {
        showToast(
          formatMenuCodeCascadeSummary(result?.cascadedMenuCode, result?.cascadedIdentity),
          'ok'
        );
      }
    } catch (err) {
      showToast('저장 실패: ' + (err?.message || err), 'error');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  useKeyboardSave(submit);

  useEffect(() => {
    if (!initialFocus) return undefined;
    const timer = setTimeout(() => {
      const root = containerRef.current;
      if (!root) return;
      if (initialFocus === 'price') {
        const priceInput = root.querySelector('[data-menu-master-field="price"]');
        priceInput?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
        priceInput?.focus?.();
        priceInput?.select?.();
        return;
      }
      const recipeSection = root.querySelector('[data-menu-master-section="recipe"]');
      recipeSection?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
      recipeSectionRef.current?.focusRecipeIssue?.(initialFocus);
    }, 160);
    return () => clearTimeout(timer);
  }, [initialFocus]);

  useEffect(() => {
    function onKey(e) {
      if (e.key !== 'Escape') return;
      // 중첩 모달(ConfirmDialog 등)이 위에 떠 있으면 이 모달은 닫지 않음
      const dialogs = document.querySelectorAll('[role="dialog"]');
      if (dialogs.length && dialogs[dialogs.length - 1] !== containerRef.current) return;
      if (confirmDiscardDraft(touched)) onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, touched]);

  function requestClose() {
    if (confirmDiscardDraft(touched)) onClose();
  }

  const missingFields = [];
  if (!form.menuCode.trim()) missingFields.push('메뉴코드');
  if (!form.menuName.trim()) missingFields.push('메뉴명');

  const modal = (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: OVERLAY_COLOR,
        zIndex: 400,
        display: 'grid',
        placeItems: 'center',
        padding: '24px 16px',
        boxSizing: 'border-box',
      }}
      // 바깥 클릭으로 닫지 않는다 — 작성 중인 내용을 실수로 잃지 않도록
      // 취소/닫기 버튼 또는 Esc로만 닫는다.
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        onInputCapture={() => setTouched(true)}
        className="card"
        style={{
          width: 'min(1280px, 97vw)',
          height: '92vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          overflow: 'hidden',
        }}
      >
        {/* 상단 고정 헤더 */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '14px 24px',
            borderBottom: '1px solid var(--divider)',
            background: 'var(--surface)',
            flexShrink: 0,
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 700, fontSize: 15 }}>{isNew ? '메뉴 추가' : '메뉴 수정'}</div>
            {isNew && (
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                기본정보와 레시피가 함께 저장됩니다
              </div>
            )}
            {!isNew && (
              <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 2 }}>
                <span style={{ fontFamily: 'monospace' }}>{row?.menuCode}</span>
                {row?.menuName && (
                  <span style={{ marginLeft: 8, color: 'var(--text-2)' }}>{row.menuName}</span>
                )}
              </div>
            )}
            {codeChanged && (
              <div style={{ fontSize: 11, color: 'var(--warn)', marginTop: 4 }}>
                코드 변경 {row.menuCode} → {trimmedMenuCode} — 판매가·레시피·레시피 이력·영양
                데이터가 함께 이동합니다
                {hasSiblingSharingBase(row, allMenuRows) &&
                  ` (영양성분은 ${row.size || '다른'} 규격이 같은 코드를 쓰고 있어 그대로 남습니다)`}
              </div>
            )}
            {codeConflict && (
              <div style={{ fontSize: 11, color: 'var(--negative)', marginTop: 4 }}>
                {trimmedMenuCode} 코드가 이미 있습니다 ({codeConflict.menuName})
              </div>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {missingFields.length > 0 && (
              <span
                style={{
                  fontSize: 11,
                  color: 'var(--warn)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Icon.alert style={{ width: 12, height: 12 }} />
                {missingFields.join(', ')} 필수
              </span>
            )}
            <button className="btn" onClick={requestClose}>
              취소
            </button>
            <button className="btn primary" disabled={!canSave || saving} onClick={submit}>
              {saving ? '저장 중…' : '저장'}
            </button>
            <button
              className="btn ghost"
              style={{ padding: '4px 8px' }}
              onClick={requestClose}
              aria-label="닫기"
            >
              <Icon.close style={{ width: 16, height: 16 }} />
            </button>
          </div>
        </div>

        {/* 스크롤 본문 */}
        <div style={{ overflowY: 'auto', flex: 1, minHeight: 0, padding: '20px 24px' }}>
          <MenuMasterEditFields
            row={row}
            isNew={isNew}
            form={form}
            errors={errors}
            setField={set}
            setErrors={setErrors}
            presetCategories={presetCategories}
            onRecipeSaved={onRecipeSaved}
            recipeSectionRef={recipeSectionRef}
            initialFocus={initialFocus}
            menuRows={allMenuRows}
          />
        </div>
      </div>
    </div>
  );

  return (
    <>
      {createPortal(modal, document.body)}
      {missingConfirm && (
        <ConfirmDialog
          open
          title="레시피 누락 확인"
          message={formatMissingConfirmMessage(missingConfirm)}
          confirmLabel="저장"
          cancelLabel="취소하고 수정"
          onConfirm={() => {
            setMissingConfirm(null);
            skipMissingCheckRef.current = true;
            submit();
          }}
          onCancel={() => setMissingConfirm(null)}
        />
      )}
    </>
  );
}
