/** 배달 플랫폼·주문 채널 연락처와 수수료 메모 (공유 main DB). 쓰기는 관리자만 한다. */
import {
  initSharedDB,
  sharedBulkPut,
  sharedDeleteById,
  sharedGetAll,
  sharedHasStore,
  sharedPut,
} from '@/lib/db/shared';
import { assertActiveAdmin } from '@/lib/auth/guard';

const STORE = 'archive_channel_info';

export const CHANNEL_GROUPS = ['주문채널', '기타 연락처'];

const ORDER_CHANNELS = [
  [
    '배달의민족(오픈리스트)',
    '1600-0987',
    '중개수수료 6.8%\n외부결제수수료 3%\n영중소가맹점 수수료율(1.5~3%) 적용',
  ],
  [
    '배달의민족(포장)',
    '',
    '중개수수료 6.8%\n외부결제수수료 3%\n영중소가맹점 수수료율(1.5~3%) 적용',
  ],
  ['배민1 플러스', '', '중개수수료 7.8%\n외부결제수수료 3%\n영중소가맹점 수수료율(1.5~3%) 적용'],
  [
    '쿠팡이츠',
    '1600-9827',
    '주문중개 수수료 7.8%\n포장 6.8% (2026.04.01부터), 포장 0% (~2026.03.31)\n외부결제수수료 3%\n영중소가맹점 수수료율(1.5~3%) 적용',
  ],
  [
    '요기요 / 요기요(테이크아웃)',
    '1661-5270 / 1800-5252(프랜차이즈전용)',
    '건당 수수료 상품\n중개수수료 8%\n외부결제수수료 3%',
  ],
  [
    '위메프오 / 공식앱',
    '',
    "공통: 결제수수료 3%\n배달: 중계수수료 0.9%\n포장: 0%\n유선번호 없음, 카톡 '위메프오파트너즈' 친추 후 채팅",
  ],
  ['땡겨요', '1661-5489', '중개수수료 2%'],
  ['슈퍼콘(카톡 선물하기)', '02-6956-3905', '자체 수수료 10% (VAT별도)\n판매처 다양'],
  [
    '네이버 주문',
    '1644-5690',
    '주문중개요금(수수료): 없음\n결제수수료: 매출규모에 따라 다르게 적용',
  ],
  [
    '앱인토스',
    '공식앱 동일',
    '제휴수수료 1년간 면제 (2027년 2월부터 1.2%)\n제휴 0% + 공식앱 중계수수료 0.9% + 결제수수료 3%',
  ],
];

const OTHER_CONTACTS = [
  ['토더', '1533-6577', ''],
  ['제때', '1668-3631', 'https://ebiz.jette.co.kr/'],
  ['푸드테크', '1600-0096', ''],
];

function clean(value) {
  return String(value ?? '').trim();
}

async function ready() {
  await initSharedDB();
  if (!sharedHasStore(STORE)) {
    throw new Error('아카이브 저장소를 찾을 수 없습니다. 페이지를 새로고침해 주세요.');
  }
}

export function buildChannelSeed(now = new Date().toISOString()) {
  const rows = [
    ...ORDER_CHANNELS.map(row => ['주문채널', ...row]),
    ...OTHER_CONTACTS.map(row => ['기타 연락처', ...row]),
  ];
  return rows.map(([group, name, phone, fees], index) => ({
    id: `chn-${String(index + 1).padStart(3, '0')}`,
    group,
    name,
    phone,
    fees,
    displayOrder: index + 1,
    createdAt: now,
    updatedAt: now,
  }));
}

export async function loadChannelInfo() {
  await initSharedDB();
  if (!sharedHasStore(STORE)) return [];
  return (await sharedGetAll(STORE)).sort(
    (a, b) => (Number(a.displayOrder) || 0) - (Number(b.displayOrder) || 0)
  );
}

/** 비어 있을 때만 최초 자료를 넣는다. 이미 있으면 덮어쓰지 않는다. */
export async function importChannelSeed() {
  await assertActiveAdmin('주문채널 자료 불러오기');
  await ready();
  if ((await loadChannelInfo()).length > 0) {
    throw new Error('이미 자료가 있어 불러오지 않았습니다.');
  }
  const rows = buildChannelSeed();
  await sharedBulkPut(STORE, rows);
  return rows.length;
}

export async function saveChannelInfo(data) {
  await assertActiveAdmin('주문채널 저장');
  await ready();
  const name = clean(data.name);
  if (!name) throw new Error('이름을 입력해 주세요.');
  const rows = await loadChannelInfo();
  const now = new Date().toISOString();
  const previous = rows.find(row => row.id === data.id);
  await sharedPut(STORE, {
    ...previous,
    id: previous?.id ?? `chn-${globalThis.crypto.randomUUID().slice(0, 8)}`,
    group: CHANNEL_GROUPS.includes(data.group) ? data.group : CHANNEL_GROUPS[0],
    name,
    phone: clean(data.phone),
    fees: clean(data.fees),
    displayOrder:
      previous?.displayOrder ??
      rows.reduce((max, row) => Math.max(max, Number(row.displayOrder) || 0), 0) + 1,
    createdAt: previous?.createdAt ?? now,
    updatedAt: now,
  });
}

export async function removeChannelInfo(id) {
  await assertActiveAdmin('주문채널 삭제');
  await ready();
  return sharedDeleteById(STORE, id);
}
