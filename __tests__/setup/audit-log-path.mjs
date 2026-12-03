import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 테스트가 저장소 루트의 실제 감사 이력(.audit-log.jsonl)에 쓰지 않도록 임시 경로로 돌린다.
process.env.RND_AUDIT_LOG_PATH = join(
  tmpdir(),
  `rnd-audit-log-test-${process.pid}-${process.env.JEST_WORKER_ID || '0'}.jsonl`
);
