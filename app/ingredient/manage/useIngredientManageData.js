'use client';

import { useState, useEffect } from 'react';
import { useVisibilityRefresh } from '@/hooks/useVisibilityRefresh';
import { useDBLoad } from '@/hooks/useDBLoad';
import {
  getCurrentPriceRows,
  getPriceFiles,
  getPriceRowsByFileId,
  lastKnownPriceByCode,
} from '@/lib/price';
import { getManagedProducts, seedManagedProductsIfEmpty } from '@/lib/shipment';
import { getAllSuppliers } from '@/lib/cost/suppliers/store';
import { supplierNameOptions } from '@/lib/cost/suppliers/link';
import {
  buildMetaOnlyRow,
  getAllIngredients,
  getIngredientMetaMap,
  getIngredientProductCodeDuplicateDiagnostics,
  mergeIngredientRows,
} from '@/lib/ingredient';
import { isGhostIngredientMeta } from '@/lib/ingredient/normalize';
import { backfillProductCodeCase } from '@/lib/ingredient/migrate-product-code-case';
import { migrateNutritionToIngredients } from '@/lib/nutrition/migrate-to-ingredient';

function findBrokenCompositeRefs(allMeta) {
  const codeSet = new Set(allMeta.filter(m => m.productCode).map(m => m.productCode));
  return allMeta.filter(
    m =>
      Array.isArray(m.compositeOf) &&
      m.compositeOf.length > 0 &&
      m.compositeOf.some(code => code && !codeSet.has(code))
  );
}

export function useIngredientManageData() {
  // 로컬 rows 상태 — useIngredientManageActions의 낙관적 업데이트(setRows)가 직접 조작함
  const [rows, setRows] = useState([]);

  const { data, loading, reload } = useDBLoad(
    async () => {
      await migrateNutritionToIngredients().catch(error =>
        console.warn('[ingredient/manage] 마이그레이션 실패', error)
      );
      // 소문자·공백 섞인 상품코드를 대문자로 1회 정리(멱등, 대상 없으면 즉시 종료)
      await backfillProductCodeCase().catch(error =>
        console.warn('[ingredient/manage] 상품코드 대문자 백필 실패', error)
      );

      const files = await getPriceFiles();
      const latest = files[0] || null;
      const prev = files[1] ?? null;
      const priceDate = latest?.updateDate || null;

      const [allMeta, metaMap, managed, productCodeDupes, suppliers] = await Promise.all([
        // 코드도 이름도 없는 고스트 행은 목록(가격파일 유무 양쪽 분기)과 참조 진단에서 모두 뺀다.
        getAllIngredients().then(list => list.filter(meta => !isGhostIngredientMeta(meta))),
        getIngredientMetaMap(),
        seedManagedProductsIfEmpty().then(() => getManagedProducts()),
        getIngredientProductCodeDuplicateDiagnostics(),
        getAllSuppliers().catch(err => {
          console.warn('[ingredient/manage] 공급업체 로드 실패', err);
          return [];
        }),
      ]);
      const supplierNames = supplierNameOptions(suppliers);

      const typeMap = new Map(
        managed
          .filter(product => product.productCode)
          .map(product => [product.productCode, product.productType])
      );

      if (!latest) {
        // 가격파일이 아예 없으면 비교 기준이 없다 — meta 레코드를 전부 그대로 보여준다.
        return {
          rows: allMeta.map(meta => buildMetaOnlyRow(meta, { jetteMissing: false })),
          prevPriceMap: null,
          priceDate,
          brokenRefs: findBrokenCompositeRefs(allMeta),
          productCodeDupes,
          newJetteRows: [],
          jetteRemovedRows: [],
          latestPriceRows: [],
          supplierNames,
        };
      }

      const priceRows = await getPriceRowsByFileId(latest.id);
      const currentRows = await getCurrentPriceRows(latest.id);
      const allMerged = mergeIngredientRows(priceRows, metaMap, typeMap, currentRows);
      const merged = allMerged.filter(row => row.hasRecord);
      const priceCodeSet = new Set(priceRows.map(row => row.productCode).filter(Boolean));
      // isManual/isSeeded 게이트를 걸면 "제때 연동으로 만들어졌지만(upsertIngredientMeta) 최신
      // 가격파일에서 코드가 사라진" 레코드가 어느 목록에도 뜨지 않게 된다 — 단종 처리해도
      // 관리/이슈 탭 어디서도 "대체 연결" 버튼에 닿을 방법이 없어진다. 게이트를 없애고, 코드가
      // 있었는데 최신 파일에 없는 행은 jetteMissing으로 표시해 구분한다.
      const lastPrices = lastKnownPriceByCode(currentRows);
      const priceLookup = new Map(currentRows.map(row => [row.productCode, row]));
      const fileDateById = new Map(files.map(file => [file.id, file.updateDate]));
      const lastSeenByCode = new Map(
        currentRows
          .filter(row => row.carriedOver)
          .map(row => [
            row.productCode,
            { productName: row.productName || '', date: fileDateById.get(row.fileId) || null },
          ])
      );
      const orphanMetaRows = allMeta
        .filter(meta => !meta.productCode || !priceCodeSet.has(meta.productCode))
        .map(meta => {
          const row = buildMetaOnlyRow(meta, {
            jetteMissing: !!meta.productCode,
            lastJettePrice: lastPrices.get(meta.productCode),
            priceLookup,
          });
          const lastSeen = lastSeenByCode.get(meta.productCode);
          if (!lastSeen) return row;
          return {
            ...row,
            productName: row.productName || lastSeen.productName,
            displayName: row.displayName || lastSeen.productName,
            jetteLastSeenDate: lastSeen.date,
          };
        });

      let prevPriceMap = null;
      let jetteRemovedRows = [];
      if (prev) {
        const prevRows = await getPriceRowsByFileId(prev.id);
        prevPriceMap = new Map(prevRows.map(row => [row.productCode, row.priceWithTax]));
        const prevCodeSet = new Set(prevRows.map(row => row.productCode).filter(Boolean));
        jetteRemovedRows = [...prevCodeSet]
          .filter(c => c && !priceCodeSet.has(c))
          .map(c => metaMap.get(c))
          // "단종 처리" 버튼은 excluded만 세우므로(excludeIngredientByCode), discontinued만
          // 걸러내면 처리한 항목이 새로고침 때마다 다시 나타난다 — excluded도 함께 제외한다.
          .filter(meta => meta && !meta.discontinued && !meta.excluded)
          .map(meta =>
            buildMetaOnlyRow(meta, { lastJettePrice: lastPrices.get(meta.productCode) })
          );
      }

      return {
        rows: [...merged, ...orphanMetaRows],
        prevPriceMap,
        priceDate,
        brokenRefs: findBrokenCompositeRefs(allMeta),
        productCodeDupes,
        newJetteRows: allMerged.filter(row => !row.hasRecord),
        jetteRemovedRows,
        latestPriceRows: priceRows,
        supplierNames,
      };
    },
    { initialData: null, onError: err => console.error('[ingredient/manage] 로드 실패', err) }
  );

  // DB 데이터가 갱신되면 로컬 rows 동기화 (낙관적 업데이트 이후 덮어씀)
  useEffect(() => {
    if (data?.rows !== undefined) setRows(data.rows);
  }, [data?.rows]);

  useVisibilityRefresh(reload);

  return {
    rows,
    setRows,
    prevPriceMap: data?.prevPriceMap ?? null,
    priceDate: data?.priceDate ?? null,
    // 처음 읽을 때만 로딩으로 알린다 — 다시 불러올 때 탭·안내가 사라졌다 나타나지 않게
    loading: loading && !data,
    load: reload,
    brokenRefs: data?.brokenRefs ?? [],
    productCodeDupes: data?.productCodeDupes ?? null,
    newJetteRows: data?.newJetteRows ?? [],
    jetteRemovedRows: data?.jetteRemovedRows ?? [],
    latestPriceRows: data?.latestPriceRows ?? [],
    supplierNames: data?.supplierNames ?? [],
  };
}
