import { describe, expect, test } from '@jest/globals';
import { createBackupBlobStreaming, parseBackupBlob } from '../../lib/backup/file-format.js';

async function* entriesOf(list) {
  for (const entry of list) yield entry;
}

describe('스트리밍 백업 파일', () => {
  test('저장소를 하나씩 압축해도 예전 형식과 같게 읽힌다', async () => {
    const blob = await createBackupBlobStreaming({
      info: { version: 'v3', exportedAt: '2026-12-16T00:00:00.000Z' },
      entries: entriesOf([
        [
          'menu_master',
          [
            { id: 1, menuName: '피자' },
            { id: 2, menuName: '콜라' },
          ],
        ],
        ['settings', []],
      ]),
    });
    const parsed = await parseBackupBlob(blob);
    expect(parsed.version).toBe('v3');
    expect(parsed.stores.menu_master).toHaveLength(2);
    expect(parsed.stores.settings).toEqual([]);
    expect(parsed.failedStores).toBeUndefined();
  });

  test('읽지 못한 저장소는 파일 끝에 남아 불러올 때 복원된다', async () => {
    const failed = [];
    async function* entries() {
      yield ['a', [{ id: 1 }]];
      failed.push({ store: 'b', error: '읽기 실패' });
    }
    const blob = await createBackupBlobStreaming({
      info: { version: 'v3' },
      entries: entries(),
      endExtras: () => ({ failedStores: failed }),
    });
    const parsed = await parseBackupBlob(blob);
    expect(parsed.failedStores).toEqual([{ store: 'b', error: '읽기 실패' }]);
    expect(Object.keys(parsed.stores)).toEqual(['a']);
  });
});
