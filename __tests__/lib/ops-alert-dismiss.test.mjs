import { describe, expect, test } from '@jest/globals';
import { nextDismissed, problemSignature } from '../../lib/ops/status-view.js';

const unplugged = [{ id: 'disk-copy', summary: '연결 안 됨' }];

describe('알림 배너 닫기 기록', () => {
  test('문제가 그대로면 닫힌 상태를 유지한다', () => {
    const closed = problemSignature(unplugged);
    expect(nextDismissed(closed, unplugged)).toBe(closed);
  });

  test('다시 연결했다가 또 빼면 알림이 다시 나온다', () => {
    const reconnected = nextDismissed(problemSignature(unplugged), []);
    expect(reconnected).toBe('');
    expect(nextDismissed(reconnected, unplugged)).not.toBe(problemSignature(unplugged));
  });
});
