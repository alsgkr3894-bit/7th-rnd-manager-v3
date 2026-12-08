/** 브랜드별 피자 사이즈 최초 자료 — '피자 브랜드별 사이즈 정보_20261020.xls'를 그대로 옮김 */
export const PIZZA_SIZE_COLUMNS = [
  { key: 'sizeS', label: 'S' },
  { key: 'sizeR', label: 'R(M)' },
  { key: 'sizeL', label: 'L' },
  { key: 'sizeF', label: 'F' },
  { key: 'sizeP', label: 'P(XXL)' },
];

// 파일에 적힌 인치별 표기 cm(약)
const CM_BY_INCH = { 8: 21, 9: 23, 10: 25, 11: 28, 12: 30, 13: 33, 14: 35, 16: 40, 18: 45 };

// [브랜드, S, R, L, F, P] — 인치, 0은 판매 안 함
const ROWS = [
  ['도미노피자', 0, 10, 13, 0, 0],
  ['피자헛', 0, 10, 13, 0, 0],
  ['청년피자', 0, 9, 12, 0, 0],
  ['맘스터치 피자앤치킨', 0, 10, 12, 0, 0],
  ['빅스타피자', 0, 10, 12, 0, 18],
  ['파파존스', 0, 9, 12, 14, 16],
  ['피자알볼로', 0, 10, 13, 0, 0],
  ['반올림피자', 0, 10, 13, 0, 0],
  ['프레드피자', 0, 10, 13, 0, 0],
  ['피자에땅', 0, 8, 13, 0, 0],
  ['빽보이피자', 0, 10, 13, 0, 0],
  ['피자마루', 0, 0, 13, 0, 18],
  ['노모어피자', 8, 10, 13, 0, 0],
  ['잭슨피자', 0, 10, 13, 0, 0],
  ['7번가피자', 0, 11, 13, 0, 0],
  ['미스터피자', 0, 11, 14, 0, 0],
];

export function buildPizzaSizeSeed(now = new Date().toISOString()) {
  return ROWS.map(([brandName, ...inches], index) => ({
    id: `pzs-${String(index + 1).padStart(3, '0')}`,
    brandName,
    ...Object.fromEntries(
      PIZZA_SIZE_COLUMNS.map(({ key }, i) => [
        key,
        inches[i] ? `${inches[i]}inch (약 ${CM_BY_INCH[inches[i]]}cm)` : '',
      ])
    ),
    displayOrder: index + 1,
    createdAt: now,
    updatedAt: now,
  }));
}
