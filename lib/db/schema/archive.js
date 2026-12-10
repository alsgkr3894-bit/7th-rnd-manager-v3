/**
 * lib/db/schema/archive.js — 아카이브(가격 추이 등 보관 자료) store
 *
 * - archive_price_menus : 가격 추이 표의 메뉴(행). 구분·메뉴명·표시 순서·강조 여부
 * - archive_price_points: 메뉴 × 시점 × 사이즈별 가격 한 칸. 빈 칸은 행을 만들지 않는다(판매 안 함)
 * - archive_pizza_sizes : 브랜드별 피자 사이즈 표의 행(브랜드)
 * - archive_documents  : 보관 서류(PDF·이미지)
 * - archive_channel_info: 배달 플랫폼·주문 채널 연락처와 수수료 메모
 * id는 문자열(메뉴 `pzm-…`, 가격 `<메뉴id>|<YYYY-MM>|<사이즈>`)이라 같은 칸을 덮어쓰면 중복이 생기지 않는다.
 */

export function createArchiveStores(idb) {
  if (!idb.objectStoreNames.contains('archive_price_menus')) {
    const s = idb.createObjectStore('archive_price_menus', { keyPath: 'id' });
    s.createIndex('seriesKey', 'seriesKey');
    s.createIndex('displayOrder', 'displayOrder');
  }
  if (!idb.objectStoreNames.contains('archive_pizza_sizes')) {
    const s = idb.createObjectStore('archive_pizza_sizes', { keyPath: 'id' });
    s.createIndex('displayOrder', 'displayOrder');
  }
  if (!idb.objectStoreNames.contains('archive_documents')) {
    const s = idb.createObjectStore('archive_documents', { keyPath: 'id' });
    s.createIndex('createdAt', 'createdAt');
  }
  if (!idb.objectStoreNames.contains('archive_channel_info')) {
    const s = idb.createObjectStore('archive_channel_info', { keyPath: 'id' });
    s.createIndex('displayOrder', 'displayOrder');
  }
  if (!idb.objectStoreNames.contains('archive_price_points')) {
    const s = idb.createObjectStore('archive_price_points', { keyPath: 'id' });
    s.createIndex('seriesKey', 'seriesKey');
    s.createIndex('menuId', 'menuId');
    s.createIndex('effectiveMonth', 'effectiveMonth');
  }
}
