/** 엣지·도우 원가표 모듈 진입점 */

export {
  EDGE_TYPES,
  EXPAND_EDGE_TYPES,
  NON_EXPAND_EDGE_TYPES,
  EDGE_CODE_PREFIX,
  EDGE_MARGIN_SUFFIX,
  edgeCodeOf,
  edgeSeedKey,
  defaultExpandInMargin,
  defaultMarginSuffix,
  normalizeMarginSuffix,
  EDGE_DOUGH_SEED,
  missingEdgeSeedRows,
  seedPlaceholderEdges,
} from './template';

export { componentSubtotal, edgeCostResult, edgeTotalCost, edgeIssues } from './calc';

export { getAllEdges, upsertEdge, deleteEdge, resetAllEdges, seedEdges } from './store';
