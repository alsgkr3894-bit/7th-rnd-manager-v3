'use client';
import { useState, useEffect, useCallback } from 'react';
import { ModalFrame } from '@/components/ui/ModalFrame';
import { getPriceFiles, getRawPriceRowsByFileId } from '@/lib/price';
import { getAllIngredients } from '@/lib/ingredient';
import { buildSyncPlan, applySyncPlan } from '@/lib/cost/sync-base-quantity';
import { loadUnitChangeImpacts } from '@/lib/cost/load-unit-change-impacts';
import { loadBaseQuantityMenuImpacts } from '@/lib/cost/load-unit-change-impacts';
import { useMounted } from '@/hooks/useMounted';
import { SyncBaseQtyDone } from './sync-base-qty/SyncBaseQtyDone';
import { SyncBaseQtyError } from './sync-base-qty/SyncBaseQtyError';
import { SyncBaseQtyNotice } from './sync-base-qty/SyncBaseQtyNotice';
import { SyncBaseQtyPickStep } from './sync-base-qty/SyncBaseQtyPickStep';
import { SyncBaseQtyPreview } from './sync-base-qty/SyncBaseQtyPreview';

/**
 * 제때 단가 파일의 수량(quantity) 필드를 식자재 기준수량(baseQuantity)으로 동기화하는 모달.
 *
 * 흐름: 파일 선택 → 프리뷰 → 확인 → 완료
 *
 * Props:
 *   onDone  - 적용 완료 시 호출 (count: number)
 *   onClose - 모달 닫기
 */
export function SyncBaseQtyModal({ onDone, onClose }) {
  const [files, setFiles] = useState([]); // 제때 단가 파일 목록
  const [fileId, setFileId] = useState(null); // 선택된 fileId
  const [phase, setPhase] = useState('loading'); // loading | pick | computing | preview | applying | done
  const [plan, setPlan] = useState(null); // buildSyncPlan 결과
  const [unitImpacts, setUnitImpacts] = useState(null); // 단위(g↔개)가 바뀌는 식자재의 사용처
  const [menuImpacts, setMenuImpacts] = useState([]); // 원가가 바뀌는 메뉴(변경 전후)
  const [unitConfirmed, setUnitConfirmed] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState(null);
  const mountedRef = useMounted();

  // ── 파일 목록 초기 로드 ───────────────────────────────────
  useEffect(() => {
    let alive = true;
    getPriceFiles()
      .then(list => {
        if (!alive) return;
        setFiles(list);
        if (list.length > 0) setFileId(list[0].id); // 최신 파일 기본 선택
        setPhase('pick');
      })
      .catch(err => {
        if (!alive) return;
        setError(err.message || '파일 목록 로드 실패');
        setPhase('pick');
      });
    return () => {
      alive = false;
    };
  }, []);

  // ── 프리뷰 계산 ───────────────────────────────────────────
  const handlePreview = useCallback(async () => {
    if (!fileId) return;
    setError(null);
    setPhase('computing');
    try {
      const [priceRows, allIngredients] = await Promise.all([
        getRawPriceRowsByFileId(fileId),
        getAllIngredients(),
      ]);
      const result = buildSyncPlan(priceRows, allIngredients);
      // 단위(g↔개)가 바뀌는 식자재가 있으면 어디서 쓰이는지 같이 불러온다(정책 D10)
      const impacts = await loadUnitChangeImpacts(result.changes);
      const menus = await loadBaseQuantityMenuImpacts(result.changes);
      if (!mountedRef.current) return;
      setPlan(result);
      setUnitImpacts(impacts);
      setMenuImpacts(menus);
      setUnitConfirmed(false);
      setPhase('preview');
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err.message || '프리뷰 계산 실패');
      setPhase('pick');
    }
  }, [fileId, mountedRef]);

  // ── 적용 ─────────────────────────────────────────────────
  const handleApply = useCallback(async () => {
    if (!plan || plan.changes.length === 0) return;
    if (unitImpacts?.items.length > 0 && !unitConfirmed) return;
    setApplying(true);
    setError(null);
    try {
      const count = await applySyncPlan(plan.changes);
      if (!mountedRef.current) return;
      setPhase('done');
      onDone?.(count);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(err.message || '저장 중 오류가 발생했습니다.');
    } finally {
      if (mountedRef.current) setApplying(false);
    }
  }, [plan, unitImpacts, unitConfirmed, onDone, mountedRef]);

  // ── 다시 선택 ─────────────────────────────────────────────
  const handleReset = useCallback(() => {
    setPlan(null);
    setUnitImpacts(null);
    setUnitConfirmed(false);
    setError(null);
    setPhase('pick');
  }, []);

  // ── 선택 파일 라벨 ────────────────────────────────────────
  const selectedFile = files.find(f => f.id === fileId);

  return (
    <ModalFrame
      title="제때 수량 → 기준수량 동기화"
      subtitle="제때 단가 파일의 수량(quantity) 값을 식자재 기준수량(baseQuantity)에 덮어씁니다"
      onClose={onClose}
      width="min(680px, 96vw)"
      zIndex={300}
      padding="24px 28px"
    >
      <SyncBaseQtyNotice />

      {(phase === 'pick' || phase === 'computing') && (
        <SyncBaseQtyPickStep
          files={files}
          fileId={fileId}
          phase={phase}
          onFileId={setFileId}
          onPreview={handlePreview}
          onClose={onClose}
        />
      )}

      {phase === 'preview' && plan && (
        <SyncBaseQtyPreview
          plan={plan}
          selectedFile={selectedFile}
          applying={applying}
          unitImpacts={unitImpacts}
          menuImpacts={menuImpacts}
          unitConfirmed={unitConfirmed}
          onUnitConfirm={setUnitConfirmed}
          onReset={handleReset}
          onApply={handleApply}
        />
      )}

      {phase === 'done' && <SyncBaseQtyDone count={plan?.changes.length ?? 0} onClose={onClose} />}

      <SyncBaseQtyError error={error} />
    </ModalFrame>
  );
}
