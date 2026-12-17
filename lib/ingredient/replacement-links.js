/**
 * lib/ingredient/replacement-links.js — 식자재 대체 연결(이전 → 현재) 공용 계산. DB 접근 없는 순수 함수.
 *
 * 저장 형태(cost_ingredients):
 *  - 현재 식자재.replacedFromProductCode = 바로 앞 이전 식자재 코드(하나)
 *  - 이전 식자재.replacedByProductCode = 지금 쓰는 마지막 식자재 코드(대체가 이어지면 위쪽도 마지막 코드로 바뀐다)
 * 읽는 곳: 과거 원가 비교(buildPredecessorLookup), 레시피 복구(followReplacedBy), 식자재 관리 › 대체 연결 탭.
 */
import { normalizeCostBaseUnit } from '@/lib/cost/unit-policy';
import { asDisplayText } from '@/lib/ui/prop-guards';

export const REPLACEMENT_LINK_EFFECT =
  '과거 원가 비교에서 현재 식자재의 그날 단가가 없으면 이전 식자재 단가를 씁니다. 레시피 이력 복구 때 이전 식자재 코드는 현재 식자재로 바뀝니다.';

function text(value) {
  return String(value ?? '').trim();
}

export function replacementCodeKey(value) {
  return text(value).toUpperCase();
}

export function isActiveIngredient(row) {
  return row?.discontinued !== true && row?.excluded !== true;
}

export function ingredientLabel(row) {
  return text(row?.ingredientName) || text(row?.displayName) || text(row?.productName);
}

/** 같은 코드 행이 여럿이면 대체 표시가 있는 행 → 사용 중인 행 → 첫 행 순으로 고른다. */
export function pickReplacementRows(ingredients) {
  const rowsByCode = new Map();
  for (const row of Array.isArray(ingredients) ? ingredients : []) {
    const code = replacementCodeKey(row?.productCode);
    if (!code) continue;
    if (!rowsByCode.has(code)) rowsByCode.set(code, []);
    rowsByCode.get(code).push(row);
  }
  const byCode = new Map();
  for (const [code, rows] of rowsByCode) {
    byCode.set(
      code,
      rows.find(r => text(r?.replacedByProductCode)) ||
        rows.find(r => r?.discontinued !== true && r?.excluded !== true) ||
        rows[0]
    );
  }
  return byCode;
}

/** replacedByProductCode를 끝까지 따라가 지금 쓰는 코드를 돌려준다. 순환이면 오류. */
export function followReplacedBy(productCode, byCode) {
  const startKey = replacementCodeKey(productCode);
  const seen = new Set([startKey]);
  let row = byCode.get(startKey) || null;
  let code = text(productCode);
  while (row && text(row.replacedByProductCode)) {
    const nextKey = replacementCodeKey(row.replacedByProductCode);
    if (seen.has(nextKey)) {
      throw new Error(`식자재 대체 연결이 순환합니다 (${text(productCode)}) — 복구할 수 없습니다`);
    }
    seen.add(nextKey);
    code = text(row.replacedByProductCode);
    row = byCode.get(nextKey) || null;
  }
  return { code: row ? text(row.productCode) : code, row };
}

/**
 * 대체 연결(구 replacedByProductCode → 신, 신 replacedFromProductCode ← 구)을 거꾸로 따라
 * 가까운 대체 전 식자재부터 돌려주는 함수를 만든다.
 */
export function buildPredecessorLookup(list) {
  const byCode = new Map();
  const pointedBy = new Map();
  for (const meta of list) {
    const code = replacementCodeKey(meta.productCode);
    if (!code) continue;
    if (!byCode.has(code)) byCode.set(code, meta);
    const target = replacementCodeKey(meta.replacedByProductCode);
    if (!target || target === code) continue;
    if (!pointedBy.has(target)) pointedBy.set(target, []);
    pointedBy.get(target).push(meta);
  }
  for (const metas of pointedBy.values()) {
    metas.sort((a, b) =>
      asDisplayText(b.replacementAppliedAt).localeCompare(asDisplayText(a.replacementAppliedAt))
    );
  }
  const directOf = meta => {
    const out = [];
    const from = byCode.get(replacementCodeKey(meta.replacedFromProductCode));
    if (from) out.push(from);
    for (const other of pointedBy.get(replacementCodeKey(meta.productCode)) || []) {
      if (!out.includes(other)) out.push(other);
    }
    return out;
  };
  return meta => {
    const seen = new Set([replacementCodeKey(meta.productCode)]);
    const ordered = [];
    let generation = [meta];
    while (generation.length > 0) {
      const next = [];
      for (const current of generation) {
        for (const pred of directOf(current)) {
          const code = replacementCodeKey(pred.productCode);
          if (seen.has(code)) continue;
          seen.add(code);
          ordered.push(pred);
          next.push(pred);
        }
      }
      generation = next;
    }
    return ordered;
  };
}

/** 코드 → { from, by } 필드만 뽑은 그래프. 수정 계획은 이 사본을 바꿔 가며 검사한다. */
function linkFieldsOf(byCode) {
  const fields = new Map();
  for (const [code, row] of byCode) {
    fields.set(code, {
      from: replacementCodeKey(row.replacedFromProductCode),
      by: replacementCodeKey(row.replacedByProductCode),
    });
  }
  return fields;
}

/** replacedFrom을 거슬러 올라간 이전 식자재 코드들(가까운 순). 순환이면 cyclic=true. */
function fromAncestors(code, fields) {
  const out = [];
  const seen = new Set([code]);
  let cursor = fields.get(code)?.from || '';
  while (cursor) {
    if (seen.has(cursor)) return { codes: out, cyclic: true };
    seen.add(cursor);
    out.push(cursor);
    cursor = fields.get(cursor)?.from || '';
  }
  return { codes: out, cyclic: false };
}

/** code와 code를 replacedFrom으로 이어받은 뒤쪽 식자재 전부(replacedBy 끝 포함). */
function forwardSet(code, fields) {
  const out = new Set([code]);
  const queue = [code];
  while (queue.length) {
    const current = queue.shift();
    for (const [other, f] of fields) {
      if (f.from === current && !out.has(other)) {
        out.add(other);
        queue.push(other);
      }
    }
    const by = fields.get(current)?.by;
    if (by && !out.has(by)) {
      out.add(by);
      queue.push(by);
    }
  }
  return out;
}

function summaryOf(code, row) {
  return {
    productCode: row ? text(row.productCode) : code,
    name: row ? ingredientLabel(row) : '',
    exists: !!row,
    active: row ? isActiveIngredient(row) : false,
  };
}

/**
 * 대체 연결 목록(이전 → 현재 한 쌍씩)과 이상 사유.
 * replacedBy가 연결 사슬의 마지막 코드를 가리키는 것(위쪽 재지정)은 따로 세지 않는다.
 * @returns {{ from: object, to: object, chain: object[], sources: string[], anomalies: string[] }[]}
 */
export function buildReplacementLinks(ingredients) {
  const byCode = pickReplacementRows(ingredients);
  const fields = linkFieldsOf(byCode);
  const edges = new Map();
  const addEdge = (from, to, source) => {
    const key = `${from}>${to}`;
    if (!edges.has(key)) edges.set(key, { from, to, sources: new Set() });
    edges.get(key).sources.add(source);
  };
  for (const [code, f] of fields) {
    if (f.from) addEdge(f.from, code, 'from');
  }
  for (const [code, f] of fields) {
    if (!f.by) continue;
    if (edges.has(`${code}>${f.by}`)) {
      edges.get(`${code}>${f.by}`).sources.add('by');
      continue;
    }
    if (fromAncestors(f.by, fields).codes.includes(code)) continue;
    addEdge(code, f.by, 'by');
  }

  const links = [];
  for (const edge of edges.values()) {
    const fromRow = byCode.get(edge.from) || null;
    const toRow = byCode.get(edge.to) || null;
    const ancestors = fromAncestors(edge.to, fields);
    const chainCodes = edge.sources.has('from')
      ? [...ancestors.codes].reverse().concat(edge.to)
      : [edge.from, edge.to];
    const anomalies = [];
    if (edge.from === edge.to) anomalies.push('자기 자신과 연결됨');
    if (!fromRow) anomalies.push(`이전 식자재 코드 ${edge.from}가 식자재 목록에 없음`);
    if (!toRow) anomalies.push(`현재 식자재 코드 ${edge.to}가 식자재 목록에 없음`);
    if (edge.from !== edge.to) {
      const byCycle = fields.get(edge.to)?.by === edge.from;
      if (ancestors.cyclic || byCycle) {
        anomalies.push(
          fields.get(edge.from)?.from === edge.to || byCycle
            ? '서로를 가리킴(순환 연결)'
            : '연결이 한 바퀴 돌아 제자리로 옴(순환 연결)'
        );
      }
    }
    if (fromRow && toRow && edge.from !== edge.to) {
      if (isActiveIngredient(fromRow) && isActiveIngredient(toRow)) {
        anomalies.push('이전·현재 식자재가 모두 사용 중(단종 안 됨)');
      } else if (isActiveIngredient(fromRow) && !isActiveIngredient(toRow)) {
        anomalies.push('이전 식자재는 사용 중인데 현재 식자재가 단종·숨김(방향 확인)');
      }
      if (isActiveIngredient(toRow) && fields.get(edge.to).by) {
        anomalies.push(
          `현재 식자재가 사용 중인데 ${fields.get(edge.to).by}(으)로 대체됐다고 표시됨`
        );
      }
      if (edge.sources.has('from')) {
        const fromBy = fields.get(edge.from).by;
        if (!fromBy) anomalies.push('이전 식자재에 대체 대상 표시가 없음');
        else if (!forwardSet(edge.to, fields).has(fromBy)) {
          anomalies.push(`이전 식자재는 ${fromBy}(으)로 대체됐다고 표시됨(짝이 안 맞음)`);
        }
      } else {
        anomalies.push(
          `현재 식자재의 이전 식자재 기록은 ${fields.get(edge.to).from || '없음'}(짝이 안 맞음)`
        );
      }
    }
    links.push({
      from: summaryOf(edge.from, fromRow),
      to: summaryOf(edge.to, toRow),
      chain: chainCodes.map(code => summaryOf(code, byCode.get(code) || null)),
      sources: [...edge.sources],
      anomalies,
    });
  }
  return links.sort(
    (a, b) =>
      (b.anomalies.length > 0) - (a.anomalies.length > 0) ||
      (a.to.name || a.to.productCode).localeCompare(b.to.name || b.to.productCode, 'ko')
  );
}

/**
 * 현재 식자재(productCode)의 이전 식자재를 predecessorCode로 바꾸거나, 빈 값이면 연결을 해제하는
 * 변경 계획. unlinkFrom을 주면 그 이전 식자재와의 연결을 푼다(replacedBy만 남은 연결 포함).
 * 양쪽 필드와 위쪽(더 이전) 식자재의 replacedBy까지 함께 고친다. 레시피는 건드리지 않는다.
 * @returns {{ changes: object[], rows: object[], previousRows: object[], warnings: string[] }}
 */
export function planReplacementLinkChange(
  ingredients,
  { productCode, predecessorCode, unlinkFrom },
  now
) {
  const list = Array.isArray(ingredients) ? ingredients : [];
  const target = replacementCodeKey(productCode);
  const pred = replacementCodeKey(predecessorCode);
  const byCode = pickReplacementRows(list);
  const targetRow = byCode.get(target) || null;
  if (!target || (!targetRow && pred)) {
    throw new Error(`식자재를 찾을 수 없습니다: ${text(productCode)}`);
  }
  const predRow = pred ? byCode.get(pred) : null;
  if (pred && !predRow) throw new Error(`이전 식자재를 찾을 수 없습니다: ${text(predecessorCode)}`);
  if (pred && pred === target) throw new Error('자기 자신을 이전 식자재로 지정할 수 없습니다.');

  const original = linkFieldsOf(byCode);
  const fields = linkFieldsOf(byCode);
  const appliedAt = new Set();
  const oldPred = fields.get(target)?.from || '';
  if (pred && pred === oldPred) throw new Error('이미 같은 이전 식자재로 연결돼 있습니다.');
  const removeCode = pred ? oldPred : replacementCodeKey(unlinkFrom) || oldPred;
  if (!pred && !removeCode) throw new Error('해제할 연결이 없습니다.');

  if (removeCode) {
    const forward = forwardSet(target, fields);
    if (fields.get(target)?.from === removeCode) fields.get(target).from = '';
    if (fields.has(removeCode)) {
      for (const code of [removeCode, ...fromAncestors(removeCode, fields).codes]) {
        if (forward.has(code) && code !== removeCode) continue;
        const f = fields.get(code);
        if (!f || !forward.has(f.by)) continue;
        f.by = code === removeCode ? '' : removeCode;
      }
    }
  }

  const warnings = [];
  if (pred) {
    const unitA = text(predRow.baseUnitType) ? normalizeCostBaseUnit(predRow.baseUnitType) : '';
    const unitB = text(targetRow.baseUnitType) ? normalizeCostBaseUnit(targetRow.baseUnitType) : '';
    if (unitA && unitB && unitA !== unitB) {
      throw new Error(
        `단가 단위가 다른 식자재(${unitA} → ${unitB})는 연결할 수 없습니다. 과거 원가 비교 단가가 틀어집니다.`
      );
    }
    const predName = ingredientLabel(predRow) || pred;
    const forward = forwardSet(target, fields);
    if (forward.has(pred) || fromAncestors(pred, fields).codes.includes(target)) {
      throw new Error(
        `${predName}은(는) 이미 ${ingredientLabel(targetRow) || target} 뒤에 이어진 식자재라 순환 연결이 됩니다.`
      );
    }
    const predBy = fields.get(pred).by;
    if (predBy && !forward.has(predBy)) {
      throw new Error(
        `${predName}은(는) 이미 ${predBy}(으)로 대체 연결돼 있습니다 — 그 연결을 먼저 해제하세요.`
      );
    }
    const otherSuccessor = [...fields].find(([code, f]) => f.from === pred && code !== target);
    if (otherSuccessor) {
      throw new Error(
        `${predName}은(는) 이미 ${otherSuccessor[0]}의 이전 식자재입니다 — 그 연결을 먼저 해제하세요.`
      );
    }
    fields.get(target).from = pred;
    appliedAt.add(target);
    let head = target;
    const seen = new Set([target]);
    while (fields.get(head)?.by && !seen.has(fields.get(head).by)) {
      head = fields.get(head).by;
      seen.add(head);
    }
    for (const code of [pred, ...fromAncestors(pred, fields).codes]) {
      const f = fields.get(code);
      if (!f || (code !== pred && f.by !== pred)) continue;
      f.by = head;
      if (code === pred) appliedAt.add(code);
    }
    if (isActiveIngredient(predRow)) warnings.push('이전 식자재가 아직 사용 중입니다(단종 안 됨).');
    if (!isActiveIngredient(targetRow)) warnings.push('현재 식자재가 단종·숨김 상태입니다.');
  }

  const changes = [];
  const rows = [];
  const previousRows = [];
  for (const [code, f] of fields) {
    const before = original.get(code);
    if (before.from === f.from && before.by === f.by) continue;
    const row = byCode.get(code);
    changes.push({
      productCode: text(row.productCode),
      name: ingredientLabel(row),
      before: { ...before },
      after: { ...f },
    });
    for (const raw of list) {
      if (replacementCodeKey(raw?.productCode) !== code) continue;
      previousRows.push(raw);
      rows.push({
        ...raw,
        replacedFromProductCode: f.from || null,
        replacedByProductCode: f.by || null,
        ...(appliedAt.has(code) ? { replacementAppliedAt: now } : {}),
        updatedAt: now,
      });
    }
  }
  if (!changes.length) throw new Error('해제할 연결이 없습니다.');
  return { changes, rows, previousRows, warnings };
}

/** 확인창에 보여 줄 변경 전/후 문장 */
export function describeReplacementLinkChanges(plan) {
  const show = code => code || '없음';
  return plan.changes.map(
    change =>
      `${change.name || change.productCode}(${change.productCode}): 이전 식자재 ${show(change.before.from)} → ${show(change.after.from)} · 대체 대상 ${show(change.before.by)} → ${show(change.after.by)}`
  );
}
