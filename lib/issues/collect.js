/**
 * lib/issues/collect.js — 통합 이슈함의 자료를 출처별로 읽는다.
 * 한 출처를 못 읽어도 나머지는 보여 주고, 못 읽은 출처는 0건이 아니라 "확인 실패"로 알린다.
 */
import { initDB } from '@/lib/db';
import { getActiveBrandId } from '@/lib/active-brand';
import { buildAllActions } from '@/lib/action-center/build';
import { readRestoreJournal, restoreAttentionOf } from '@/lib/backup/restore-journal';
import { loadBackupReminder } from '@/lib/backup-reminder';
import { getAllEdges } from '@/lib/cost/edge-dough/store';
import { getAllRecipeGroups } from '@/lib/cost/recipe-groups/store';
import { getServerStoreSyncStatus } from '@/lib/db/server-sync';
import { isSyncGuardBlocked } from '@/lib/db/sync-guard';
import { getAllIngredients } from '@/lib/ingredient';
import { collectDiscontinuedIngredientRefs } from '@/lib/ingredient/discontinued-refs';
import { getIngredientIssueRows } from '@/lib/ingredient/issue-count';
import { getAllMenuMaster } from '@/lib/menu-master';
import { buildMenuDataQualityReport } from '@/lib/menu-master/data-quality';
import { buildMenuReadinessMap } from '@/lib/menu-master/readiness';
import { buildRecipeIssues } from '@/lib/menu-master/recipe-issues';
import { loadMenuRecipeSummaryMap } from '@/lib/menu-master/recipe-summary';
import { getAllMenuRecipes } from '@/lib/menu-recipes';
import { getPriceFiles } from '@/lib/price';
import { getIssues } from '@/lib/sales/store-issues';
import { getUploadedFiles } from '@/lib/sales/store-files';
import { getShipmentFiles } from '@/lib/shipment/store-files';
import { getUploadFreshness } from '@/lib/stats/upload-status';
import { findBrokenRecipeRefs } from './broken-refs';
import {
  actionItems,
  brokenRefItems,
  discontinuedRefItems,
  ingredientIssueItems,
  ISSUE_SOURCES,
  qualityItems,
  recipeIssueItems,
  sortIssues,
  systemItems,
} from './build';

export async function runIssueSources(sources) {
  const settled = await Promise.allSettled(sources.map(source => source.load()));
  const items = [];
  const failed = [];
  settled.forEach((result, index) => {
    const { id } = sources[index];
    if (result.status === 'fulfilled') {
      items.push(...result.value);
      return;
    }
    console.warn(`[issues] ${id} 확인 실패`, result.reason);
    failed.push({ id, label: ISSUE_SOURCES.find(source => source.id === id)?.label || id });
  });
  return { items: sortIssues(items), failed, checkedAt: new Date().toISOString() };
}

function once(load) {
  let promise = null;
  return () => (promise ??= load());
}

export function createIssueSources({ isMain }) {
  const menus = once(getAllMenuMaster);
  const summaries = once(async () => loadMenuRecipeSummaryMap(await menus()));
  return [
    {
      id: 'system',
      load: async () =>
        systemItems({
          restore: restoreAttentionOf(readRestoreJournal()),
          sync: getServerStoreSyncStatus(),
          guardBlocked: isSyncGuardBlocked(),
        }),
    },
    {
      id: 'recipe',
      load: async () => recipeIssueItems(buildRecipeIssues(await menus(), await summaries())),
    },
    {
      id: 'refs',
      load: async () => {
        const [ingredients, menuRecipes, recipeGroups, edges, menuMasters] = await Promise.all([
          getAllIngredients(),
          getAllMenuRecipes(),
          getAllRecipeGroups(),
          getAllEdges(),
          menus(),
        ]);
        const data = { ingredients, menuRecipes, recipeGroups, edges, menuMasters };
        return [
          ...brokenRefItems(findBrokenRecipeRefs(data)),
          ...discontinuedRefItems(collectDiscontinuedIngredientRefs(data)),
        ];
      },
    },
    {
      id: 'quality',
      load: async () => {
        const rows = await menus();
        const summaryMap = await summaries();
        const readiness = await buildMenuReadinessMap(rows, summaryMap);
        return qualityItems(buildMenuDataQualityReport(rows, summaryMap, readiness));
      },
    },
    {
      id: 'ingredient',
      load: async () => ingredientIssueItems(await getIngredientIssueRows()),
    },
    {
      id: 'upload',
      load: async () => {
        // 업로드 시점 계산은 읽기 실패를 "이력 없음"으로 보므로, 먼저 직접 읽어 실패를 구분한다
        await Promise.all([
          getPriceFiles(),
          ...(isMain ? [getUploadedFiles(), getShipmentFiles()] : []),
        ]);
        const [freshness, unmatched] = await Promise.all([
          getUploadFreshness(),
          isMain ? getIssues({ status: 'open' }) : Promise.resolve([]),
        ]);
        return actionItems(
          buildAllActions({
            unmatchedCount: unmatched.length,
            // 판매량·출고량은 7번가에서만 올린다
            uploadFreshness: isMain ? freshness : { price: freshness.price },
            backupReminder: await loadBackupReminder(),
          })
        );
      },
    },
  ];
}

export async function collectIssues() {
  await initDB();
  return runIssueSources(createIssueSources({ isMain: getActiveBrandId() === 'main' }));
}
