import { describe, expect, test } from '@jest/globals';
import { CHANNEL_GROUPS, buildChannelSeed } from '../../lib/archive/channel-info.js';

describe('주문채널·연락처 기본 자료', () => {
  const rows = buildChannelSeed('2026-12-10T00:00:00.000Z');

  test('주문채널 10건과 기타 연락처 3건, 번호는 겹치지 않는다', () => {
    expect(rows).toHaveLength(13);
    expect(rows.filter(row => row.group === '주문채널')).toHaveLength(10);
    expect(rows.filter(row => row.group === '기타 연락처')).toHaveLength(3);
    expect(new Set(rows.map(row => row.id)).size).toBe(13);
    expect(rows.every(row => CHANNEL_GROUPS.includes(row.group) && row.name)).toBe(true);
  });

  test('원본 문서의 수수료와 전화번호를 그대로 담는다', () => {
    const byName = Object.fromEntries(rows.map(row => [row.name, row]));
    expect(byName['배달의민족(오픈리스트)'].phone).toBe('1600-0987');
    expect(byName['배달의민족(오픈리스트)'].fees).toContain('중개수수료 6.8%');
    expect(byName['배민1 플러스'].fees).toContain('중개수수료 7.8%');
    expect(byName['땡겨요'].fees).toBe('중개수수료 2%');
    expect(byName['제때'].phone).toBe('1668-3631');
  });
});
