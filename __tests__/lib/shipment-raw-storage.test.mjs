/**
 * 출고 원본 전체 저장 — 대상 거르기는 읽을 때, 같은 파일 재업로드 규칙, 교체는 한 트랜잭션,
 * 부가세포함가는 그 달 실제 출고 단가(합계÷수량, 수량 가중).
 */
import { beforeEach, describe, expect, jest, test } from '@jest/globals';
import { aggregateShipmentRows } from '../../lib/shipment/aggregate.js';
import { filterTargetRows } from '../../lib/shipment/parse.js';
import { decideSameHashUpload, planSameMonthReplace } from '../../lib/shipment/replace-plan.js';
import {
  describeShipmentMonthCoverage,
  shipmentFileRowCounts,
} from '../../lib/shipment/target-match.js';
import { buildShipmentTrendSeries } from '../../lib/report/build-shipment-report.js';

// ── 작은 트랜잭션 DB: 커밋 전 작업은 따로 두고, abort·예외면 통째로 버린다 ──
const db = { stores: {}, counters: {}, transactions: 0 };

function resetDb(initial) {
  db.stores = {};
  db.counters = {};
  db.transactions = 0;
  for (const [name, rows] of Object.entries(initial)) {
    db.stores[name] = new Map(rows.map(row => [row.id, { ...row }]));
    db.counters[name] = Math.max(0, ...rows.map(row => row.id));
  }
}

function fakeRunTransaction(storeNames, mode, work) {
  db.transactions += 1;
  const staged = Object.fromEntries(
    storeNames.map(name => [name, new Map([...db.stores[name]].map(([k, v]) => [k, { ...v }]))])
  );
  const counters = { ...db.counters };
  const pending = [];
  let aborted = false;
  const request = run => {
    const req = { result: undefined, onsuccess: null, onerror: null };
    pending.push(() => {
      try {
        req.result = run();
        req.onsuccess?.();
      } catch {
        aborted = true;
      }
    });
    return req;
  };
  const tx = {
    abort: () => {
      aborted = true;
    },
    objectStore(name) {
      const store = staged[name];
      const byIndex = field => value => [...store.values()].filter(row => row[field] === value);
      return {
        add: record =>
          request(() => {
            if (record.failOnSave) throw new Error('저장 실패');
            counters[name] += 1;
            store.set(counters[name], { ...record, id: counters[name] });
            return counters[name];
          }),
        delete: key => request(() => store.delete(key)),
        index: field => ({
          getAll: value => request(() => byIndex(field)(value)),
          getAllKeys: value => request(() => byIndex(field)(value).map(row => row.id)),
        }),
      };
    },
  };
  work(tx);
  while (pending.length > 0 && !aborted) pending.shift()();
  if (aborted) return Promise.reject(new Error('Transaction aborted'));
  Object.assign(db.stores, staged);
  Object.assign(db.counters, counters);
  return Promise.resolve();
}

const rowsOf = name => [...db.stores[name].values()];

jest.unstable_mockModule('../../lib/db/index.js', () => ({
  hasStore: name => name in db.stores,
  getAll: async name => rowsOf(name),
  getByIndex: async (name, field, value) => rowsOf(name).filter(row => row[field] === value),
  runTransaction: (...args) => fakeRunTransaction(...args),
  checkUploadHash: async (hash, module) =>
    rowsOf('upload_log').some(log => log.fileHash === hash && log.module === module),
  deleteFileWithLog: async () => {},
}));
jest.unstable_mockModule('@/lib/auth/guard', () => ({ assertActiveAdmin: async () => {} }));

const { saveShipmentUpload, getShipmentFilesByHash } =
  await import('../../lib/shipment/store-files.js');

const row = (productCode, quantity, amount, extra = {}) => ({
  productCode,
  productName: `제품${productCode}`,
  normalizedProductName: `제품${productCode}`,
  quantity,
  amount,
  ...extra,
});

describe('대상 거르기는 읽을 때 — 공유 규칙', () => {
  const managed = [
    { productCode: ' cc9 ', productName: '치즈', productType: 'exclusive' },
    { productCode: 'B1', productName: '소스' },
  ];

  test('대상 아닌 행이 섞여도 집계는 대상 행만 있을 때와 같다', () => {
    const target = [row('CC9', 2, 2000), row('B1', 1, 500)];
    const mixed = [...target, row('ZZ', 100, 999_999), row('YY', 3, 3000)];
    expect(aggregateShipmentRows(filterTargetRows(mixed, managed), managed)).toEqual(
      aggregateShipmentRows(target, managed)
    );
    expect(buildShipmentTrendSeries([filterTargetRows(mixed, managed)], managed)).toEqual({
      exclusiveData: [2],
      genericData: [1],
    });
  });

  test('코드 대소문자·공백 차이를 거르기와 집계가 똑같이 본다', () => {
    const rows = [row('cc9', 1, 100), row(' CC9', 2, 200), row('Cc9 ', 3, 300)];
    const filtered = filterTargetRows(rows, managed);
    expect(filtered).toHaveLength(3);
    const agg = aggregateShipmentRows(filtered, managed);
    expect(agg.every(item => item.productType === 'exclusive')).toBe(true);
  });

  test('코드가 안 맞으면 정규화 이름으로 연결한다', () => {
    const rows = [{ productCode: 'NEW', productName: '치즈', normalizedProductName: '치즈' }];
    expect(filterTargetRows(rows, managed)).toHaveLength(1);
    expect(aggregateShipmentRows(rows, managed)[0].productType).toBe('exclusive');
  });

  test('대상 제품을 추가하면 원본 전체 보관 달은 바로 반영, 이전 방식 달은 안내만', () => {
    const before = [{ productCode: 'A', productName: '가', createdAt: '2026-01-01T00:00:00Z' }];
    const after = [
      ...before,
      { productCode: 'N', productName: '새제품', createdAt: '2026-12-10T00:00:00Z' },
    ];
    const rawMonthRows = [row('A', 1, 100), row('N', 5, 500)];
    const legacyMonthRows = [row('A', 1, 100)];
    expect(filterTargetRows(rawMonthRows, before)).toHaveLength(1);
    expect(filterTargetRows(rawMonthRows, after)).toHaveLength(2);
    expect(filterTargetRows(legacyMonthRows, after)).toHaveLength(1);

    const rawFile = { rawComplete: true, uploadedAt: '2026-12-01T00:00:00Z' };
    const legacyFile = { uploadedAt: '2026-12-01T00:00:00Z' };
    expect(describeShipmentMonthCoverage([rawFile], after)).toEqual({
      legacyFileCount: 0,
      missedProductCount: 0,
    });
    expect(describeShipmentMonthCoverage([legacyFile], after)).toEqual({
      legacyFileCount: 1,
      missedProductCount: 1,
    });
    expect(describeShipmentMonthCoverage([legacyFile], before)).toEqual({
      legacyFileCount: 1,
      missedProductCount: 0,
    });
  });

  test('파일 행 수: 원본 전체 보관은 totalRows=원본, 이전 방식은 totalRows=대상', () => {
    expect(
      shipmentFileRowCounts({ rawComplete: true, totalRows: 30004, targetRowsAtUpload: 29834 })
    ).toEqual({ targetAtUpload: 29834, source: 30004 });
    expect(shipmentFileRowCounts({ totalRows: 29703, sourceTotalRows: 30004 })).toEqual({
      targetAtUpload: 29703,
      source: 30004,
    });
    expect(shipmentFileRowCounts({ totalRows: 10 })).toEqual({ targetAtUpload: 10, source: null });
  });
});

describe('같은 달 교체 범위 — 나눠 올린 파일 보존', () => {
  const file = id => ({ id, year: 2026, month: 11 });
  test('원본 행 기준으로 품목이 겹치는 파일만 교체, 대소문자 차이도 같은 품목', () => {
    const plan = planSameMonthReplace(
      [
        { file: file(1), rows: [row('aa1', 1, 1)] },
        { file: file(2), rows: [row('CC1', 1, 1)] },
      ],
      [row('AA1', 1, 1), row('ZZ', 1, 1)]
    );
    expect(plan.replace.map(f => f.id)).toEqual([1]);
    expect(plan.keep.map(f => f.id)).toEqual([2]);
  });
});

describe('같은 파일(해시) 재업로드', () => {
  const nov = { year: 2026, month: 11 };
  const legacyNov = { id: 1, year: 2026, month: 11 };
  const log = id => ({ module: 'shipment', linkedFileId: id });

  test('처음 올리는 파일은 그대로 저장', () => {
    expect(decideSameHashUpload({ logs: [], files: [] }, nov)).toBe('new');
  });
  test('같은 달·대상만 보관된 파일이면 확인 후 원본 전체로 다시 저장', () => {
    expect(decideSameHashUpload({ logs: [log(1)], files: [legacyNov] }, nov)).toBe('restore-raw');
  });
  test('이미 원본 전체로 저장된 파일이면 막는다', () => {
    expect(
      decideSameHashUpload({ logs: [log(1)], files: [{ ...legacyNov, rawComplete: true }] }, nov)
    ).toBe('blocked');
  });
  test('다른 달로 올라간 파일이면 막는다', () => {
    expect(
      decideSameHashUpload({ logs: [log(1)], files: [legacyNov] }, { ...nov, month: 10 })
    ).toBe('blocked');
  });
  test('기록만 있고 파일이 없거나 일부가 다른 달이면 막는다', () => {
    expect(decideSameHashUpload({ logs: [log(9)], files: [] }, nov)).toBe('blocked');
    expect(
      decideSameHashUpload(
        { logs: [log(1), log(2)], files: [legacyNov, { id: 2, year: 2026, month: 10 }] },
        nov
      )
    ).toBe('blocked');
  });
});

describe('교체 저장은 한 트랜잭션 — 실패하면 모두 되돌린다', () => {
  const legacy = () => ({
    shipment_files: [{ id: 1, year: 2026, month: 11, fileName: 'old.xlsx', totalRows: 2 }],
    shipment_rows: [
      { id: 1, fileId: 1, ...row('A', 1, 100) },
      { id: 2, fileId: 1, ...row('B', 2, 200) },
    ],
    upload_log: [{ id: 1, module: 'shipment', fileHash: 'H', linkedFileId: 1 }],
  });
  const payload = rows => ({
    meta: {
      year: 2026,
      month: 11,
      fileName: 'new.xlsx',
      rawComplete: true,
      totalRows: rows.length,
    },
    rows,
    log: { module: 'shipment', fileHash: 'H' },
    replaceFileIds: [1],
  });

  beforeEach(() => resetDb(legacy()));

  test('같은 해시의 교체 대상 기록은 중복으로 보지 않고, 삭제·저장이 한 번에 끝난다', async () => {
    const newRows = [row('A', 1, 100), row('B', 2, 200), row('X', 9, 900)];
    const fileId = await saveShipmentUpload(payload(newRows));
    expect(db.transactions).toBe(1);
    expect(rowsOf('shipment_files').map(f => f.id)).toEqual([fileId]);
    expect(rowsOf('shipment_rows')).toHaveLength(3);
    expect(rowsOf('shipment_rows').every(r => r.fileId === fileId)).toBe(true);
    expect(rowsOf('upload_log')).toEqual([
      expect.objectContaining({ fileHash: 'H', linkedFileId: fileId }),
    ]);
    expect((await getShipmentFilesByHash('H')).files.map(f => f.id)).toEqual([fileId]);
  });

  test('새 행 저장 중 실패하면 기존 파일·행·기록 삭제까지 모두 되돌린다', async () => {
    const before = JSON.stringify(db.stores, (k, v) => (v instanceof Map ? [...v] : v));
    await expect(
      saveShipmentUpload(payload([row('A', 1, 100), row('B', 2, 200, { failOnSave: true })]))
    ).rejects.toThrow();
    expect(JSON.stringify(db.stores, (k, v) => (v instanceof Map ? [...v] : v))).toBe(before);
  });

  test('교체 대상이 아닌 파일이 같은 해시를 갖고 있으면 막는다', async () => {
    db.stores.upload_log.set(2, { id: 2, module: 'shipment', fileHash: 'H', linkedFileId: 5 });
    await expect(saveShipmentUpload(payload([row('A', 1, 100)]))).rejects.toThrow('DUPLICATE_HASH');
    expect(db.transactions).toBe(0);
    expect(rowsOf('shipment_rows')).toHaveLength(2);
  });

  test('교체 없이 같은 해시를 다시 올리면 지금처럼 막는다', async () => {
    await expect(
      saveShipmentUpload({ ...payload([row('A', 1, 100)]), replaceFileIds: [] })
    ).rejects.toThrow('DUPLICATE_HASH');
  });
});

describe('부가세포함가 = 그 달 실제 출고 단가', () => {
  test('단가가 달라진 달은 수량 가중 평균(합계÷수량)', () => {
    const [agg] = aggregateShipmentRows([row('A', 10, 11_000), row('A', 30, 36_300)], [], null);
    expect(agg.actualUnitPrice).toBeCloseTo(47_300 / 40, 6);
    expect(agg.totalAmount).toBe(47_300);
  });

  test('최신 가격 파일 단가로 대신하지 않는다', () => {
    const [agg] = aggregateShipmentRows([row('A', 2, 2200)], [], new Map([['A', 9999]]));
    expect(agg.actualUnitPrice).toBe(1100);
  });

  test('수량 0 행은 단가 계산에서 빼고, 수량 합이 0이면 미확인(null)', () => {
    const [mixed] = aggregateShipmentRows([row('A', 0, 500), row('A', 4, 4400)]);
    expect(mixed.actualUnitPrice).toBe(1100);
    expect(mixed.totalAmount).toBe(4900);
    const [zero] = aggregateShipmentRows([row('B', 0, 0)]);
    expect(zero.actualUnitPrice).toBeNull();
    const [returned] = aggregateShipmentRows([row('C', 5, 5000), row('C', -5, -5000)]);
    expect(returned.actualUnitPrice).toBeNull();
  });
});
