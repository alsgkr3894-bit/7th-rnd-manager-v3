/**
 * lib/issues/build.js — 여러 화면의 경고를 통합 이슈함의 항목으로 바꾼다 (순수 함수).
 * 판정은 각 화면이 쓰는 함수의 결과를 그대로 받고, 여기서는 설명과 바로가기만 붙인다.
 */
import { COST_COMMON_EDGES_ROUTE, COST_COMMON_GROUPS_ROUTE } from '@/lib/cost/routes';
import { ingredientManageHref } from '@/lib/ingredient/links';
import { menuMasterHref } from '@/lib/menu-master/links';
import { formatLocalDateInput } from '@/lib/date/local-date';
import { QUALITY_KINDS } from '@/lib/menu-master/data-quality';
import { ISSUE_KINDS, ISSUE_LABELS } from '@/lib/menu-master/recipe-issues';

export const ISSUE_SOURCES = [
  { id: 'system', label: '복원·서버 저장' },
  { id: 'recipe', label: '메뉴 레시피' },
  { id: 'refs', label: '식자재 연결' },
  { id: 'quality', label: '메뉴 품질' },
  { id: 'ingredient', label: '식자재' },
  { id: 'upload', label: '업로드·백업' },
];

export const SEVERITY_LABELS = { critical: '긴급', warn: '확인', info: '참고' };
const SEVERITY_ORDER = { critical: 0, warn: 1, info: 2 };

export const INGREDIENT_ISSUE_LABELS = {
  'price-up': '단가 인상',
  'price-down': '단가 인하',
  uncategorized: '미분류',
  'no-unit': '포장수량 없음',
  'no-price-link': '단가 미연동',
  'no-scope': '전용/범용 미지정',
  'missing-origin': '원산지 미표기',
  'missing-allergen': '알레르기 미표기',
};

const RECIPE_FOCUS = {
  [ISSUE_KINDS.NO_RECIPE]: 'recipe',
  [ISSUE_KINDS.NEEDS_QUANTITY]: 'missing-quantity',
  [ISSUE_KINDS.NEEDS_PRICE]: 'missing-price',
  [ISSUE_KINDS.NO_PRICE]: 'price',
};

// 품질 점검 중 다른 출처와 겹치지 않는 종류만 낸다
const QUALITY_ITEM_KINDS = new Set([
  QUALITY_KINDS.DUPLICATE_CODE,
  QUALITY_KINDS.MISSING_EDGE_COST,
  QUALITY_KINDS.MISSING_NUTRITION,
  QUALITY_KINDS.MISSING_ORIGIN,
  QUALITY_KINDS.MISSING_ALLERGEN,
]);

const menuTitle = menu =>
  [menu?.menuName || menu?.menuCode || '이름 없는 메뉴', menu?.size].filter(Boolean).join(' · ');

export function recipeIssueItems(issues) {
  return issues.map(({ menu, kind }) => ({
    id: `recipe:${kind}:${menu.id ?? menu.menuCode}`,
    source: 'recipe',
    severity: kind === ISSUE_KINDS.NO_PRICE ? 'critical' : 'warn',
    title: menuTitle(menu),
    detail: `${ISSUE_LABELS[kind] || kind} · ${menu.menuCode}`,
    href: menuMasterHref(menu.menuCode, RECIPE_FOCUS[kind]),
  }));
}

function brokenHref(ref) {
  if (ref.type === 'group') return COST_COMMON_GROUPS_ROUTE;
  if (ref.type === 'edge') return COST_COMMON_EDGES_ROUTE;
  // 메뉴마스터에 없는 코드의 레시피는 메뉴 화면 위쪽의 정리 안내에서 처리한다
  return ref.menuCode ? menuMasterHref(ref.menuCode, 'recipe') : '/menu-master';
}

export function brokenRefItems(refs) {
  return refs.map(ref => ({
    id: `refs:broken:${ref.key}`,
    source: 'refs',
    severity: 'critical',
    title: ref.name,
    detail: `식자재에 없는 제품코드: ${ref.missing.join(', ')}`,
    href: brokenHref(ref),
  }));
}

export function discontinuedRefItems(refs) {
  return refs.map(ref => {
    const uses = [
      ref.menuRecipeCount && `메뉴 레시피 ${ref.menuRecipeCount}`,
      ref.recipeGroupCount && `공통묶음 ${ref.recipeGroupCount}`,
      ref.edgeCount && `엣지 ${ref.edgeCount}`,
    ].filter(Boolean);
    const state = ref.discontinued ? '단종' : '제외';
    return {
      id: `refs:discontinued:${ref.productCode}`,
      source: 'refs',
      severity: 'warn',
      title: ref.ingredientName || ref.productCode,
      detail: `${state} 식자재를 아직 사용 — ${uses.join(', ')} (${ref.sampleMenuNames.join(', ')})`,
      href: ingredientManageHref(ref, {
        catFilter: ref.discontinued ? '__discontinued__' : '__excluded__',
      }),
    };
  });
}

function qualityHref(issue) {
  if (!issue.menuCode) return '/menu-master';
  if (issue.kind === QUALITY_KINDS.MISSING_NUTRITION) {
    return `/nutrition/menu?${new URLSearchParams({ menuCode: issue.menuCode })}`;
  }
  if (issue.kind === QUALITY_KINDS.MISSING_EDGE_COST) return COST_COMMON_EDGES_ROUTE;
  return menuMasterHref(
    issue.menuCode,
    issue.kind === QUALITY_KINDS.DUPLICATE_CODE ? undefined : 'recipe'
  );
}

export function qualityItems(report) {
  return report.issues
    .filter(issue => QUALITY_ITEM_KINDS.has(issue.kind))
    .map((issue, index) => ({
      id: `quality:${issue.kind}:${issue.menuCode || index}:${index}`,
      source: 'quality',
      severity: issue.kind === QUALITY_KINDS.DUPLICATE_CODE ? 'critical' : 'warn',
      title: menuTitle(issue.menu),
      detail: [
        issue.label,
        issue.menuCode,
        issue.detail,
        issue.kind === QUALITY_KINDS.MISSING_NUTRITION &&
          '영양 목록에 없으면 영양성분 화면의 + 버튼으로 추가',
      ]
        .filter(Boolean)
        .join(' · '),
      href: qualityHref(issue),
    }));
}

/** 식자재 한 건당 한 항목 — 상단 배지의 건수와 같다 */
export function ingredientIssueItems(rows) {
  return rows.map((row, index) => {
    const priceOnly = row.issues.every(issue => issue === 'price-up' || issue === 'price-down');
    return {
      id: `ingredient:${row.id ?? row.productCode ?? index}:${index}`,
      source: 'ingredient',
      severity: priceOnly ? 'info' : 'warn',
      title: row.ingredientName || row.displayName || row.productName || row.productCode,
      detail: row.issues.map(issue => INGREDIENT_ISSUE_LABELS[issue] || issue).join(', '),
      href: ingredientManageHref(row),
    };
  });
}

/** 홈 '할 일'과 같은 항목(판매 미매칭·업로드 시점·백업) */
export function actionItems(actions) {
  return actions.map(action => ({
    id: `upload:${action.id}`,
    source: 'upload',
    severity: action.severity,
    title: action.title,
    detail: action.desc || '',
    href: action.href,
    requiresEdit: action.requiresEdit,
  }));
}

export function systemItems({ restore = null, sync = null, guardBlocked = false } = {}) {
  const items = [];
  const add = (id, severity, title, detail, href) =>
    items.push({ id: `system:${id}`, source: 'system', severity, title, detail, href });
  if (restore) {
    add(
      'restore',
      'critical',
      '확인이 필요한 복원 기록',
      [restore.fileName, restore.startedAt ? formatLocalDateInput(restore.startedAt) : '']
        .filter(Boolean)
        .join(' · '),
      '/settings/restore'
    );
  }
  if (guardBlocked) {
    add(
      'guard',
      'critical',
      '이 PC의 변경을 서버에 보내지 않고 있음',
      '서버 데이터와 어긋날 수 있어 보류 중입니다',
      '/settings/sync'
    );
  }
  if (sync?.deadLetters > 0) {
    add(
      'rejected',
      'critical',
      `서버가 거절한 변경 ${sync.deadLetters}건`,
      '시스템 상태에서 내용을 확인해 주세요',
      '/settings/status'
    );
  }
  // 방금 저장해 보내는 중인 것은 문제가 아니다 — 보내기에 실패하고 있을 때만 알린다
  if (sync?.pending > 0 && sync.consecutiveFailures > 0) {
    add(
      'pending',
      'warn',
      `서버에 아직 못 보낸 변경 ${sync.pending}건`,
      '서버 연결을 확인해 주세요',
      '/settings/status'
    );
  }
  return items;
}

export function sortIssues(items) {
  const sourceOrder = new Map(ISSUE_SOURCES.map((source, index) => [source.id, index]));
  return [...items].sort(
    (a, b) =>
      (SEVERITY_ORDER[a.severity] ?? 3) - (SEVERITY_ORDER[b.severity] ?? 3) ||
      (sourceOrder.get(a.source) ?? 99) - (sourceOrder.get(b.source) ?? 99) ||
      String(a.title).localeCompare(String(b.title), 'ko')
  );
}
