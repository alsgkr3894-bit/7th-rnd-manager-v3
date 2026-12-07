/**
 * lib/ops/status-view.js — 상태 요약을 화면 타일·알림 문제 목록으로 바꾼다 (순수)
 *
 * tone: ok · warn · error · unknown
 */
const tile = (id, label, tone, summary, action = '') => ({ id, label, tone, summary, action });

export function formatAge(hours) {
  if (hours == null || !Number.isFinite(hours)) return '알 수 없음';
  if (hours < 1) return '1시간 이내';
  if (hours < 48) return `${Math.floor(hours)}시간 전`;
  return `${Math.floor(hours / 24)}일 전`;
}

function internetTile(online) {
  if (online === false) {
    return tile(
      'internet',
      '인터넷',
      'warn',
      '연결 안 됨',
      '이 PC의 업무 저장에는 인터넷이 필요 없습니다. 제때 내려받기 등 외부 작업만 영향을 받습니다.'
    );
  }
  return tile('internet', '인터넷', online ? 'ok' : 'unknown', online ? '연결됨' : '확인 중');
}

function appTile(app) {
  if (app == null) return tile('app', '앱 서버', 'unknown', '확인 중');
  return app.ok
    ? tile('app', '앱 서버', 'ok', `응답 ${app.latencyMs}ms`)
    : tile(
        'app',
        '앱 서버',
        'error',
        '응답 없음',
        '바탕화면의 사이트 시작 파일로 다시 켠 뒤 새로고침해 주세요.'
      );
}

function dbTile(status, statusError) {
  if (statusError) {
    return tile('db', 'DB', 'unknown', '확인하지 못함', statusError.action || '');
  }
  if (!status) return tile('db', 'DB', 'unknown', '확인 중');
  return status.db?.ok
    ? tile('db', 'DB', 'ok', `응답 ${status.db.latencyMs}ms`)
    : tile('db', 'DB', 'error', '연결 실패', 'PC의 PostgreSQL이 켜져 있는지 확인해 주세요.');
}

function idbTile(idb) {
  if (!idb) return tile('idb', '브라우저 저장소', 'unknown', '확인 중');
  if (!idb.ok) {
    return tile(
      'idb',
      '브라우저 저장소',
      'error',
      idb.error?.title || '열기 실패',
      idb.error?.action
    );
  }
  const parts = [`열기 ${idb.openMs}ms`];
  if (idb.usagePercent != null) parts.push(`사용 ${idb.usagePercent}%`);
  if (idb.slowReads) parts.push(`느린 읽기 ${idb.slowReads}회`);
  const full = idb.usagePercent != null && idb.usagePercent >= 80;
  return tile(
    'idb',
    '브라우저 저장소',
    full ? 'warn' : 'ok',
    parts.join(' · '),
    full ? '저장 공간이 부족해지기 전에 디스크를 정리해 주세요.' : ''
  );
}

function syncTile(sync, guard) {
  if (!sync) return tile('sync', '미전송 작업', 'unknown', '확인 중');
  if (guard?.blocked) {
    return tile(
      'sync',
      '미전송 작업',
      'error',
      '서버 저장이 막혀 있음',
      '설정 > 서버 데이터 불러오기에서 먼저 불러와 주세요.'
    );
  }
  if (!sync.enabled) {
    return tile('sync', '미전송 작업', 'ok', '조회 전용 브라우저(서버로 보내지 않음)');
  }
  if (sync.deadLetters > 0) {
    return tile(
      'sync',
      '미전송 작업',
      'warn',
      `대기 ${sync.pending}건 · 거절 ${sync.deadLetters}건`,
      '설정 > 서버 데이터 불러오기에서 거절된 작업을 확인해 주세요.'
    );
  }
  if (sync.consecutiveFailures > 0) {
    return tile(
      'sync',
      '미전송 작업',
      sync.consecutiveFailures >= 3 ? 'error' : 'warn',
      `대기 ${sync.pending}건 · 연속 실패 ${sync.consecutiveFailures}회`,
      '앱 서버와 DB 상태를 확인해 주세요. 작업은 지워지지 않고 다시 보냅니다.'
    );
  }
  return tile('sync', '미전송 작업', 'ok', sync.pending ? `대기 ${sync.pending}건` : '모두 전송됨');
}

function backupTile(backup) {
  if (!backup) return tile('backup', '최근 백업', 'unknown', '확인 중');
  if (!backup.latestAt) {
    return tile(
      'backup',
      '최근 백업',
      'error',
      '백업 없음',
      '설정 > 데이터 백업에서 만들어 주세요.'
    );
  }
  const summary = formatAge(backup.latestAgeHours);
  return backup.stale
    ? tile('backup', '최근 백업', 'error', summary, '설정 > 데이터 백업에서 지금 만들어 주세요.')
    : tile('backup', '최근 백업', 'ok', summary);
}

function verifyTile(backup, scheduler) {
  if (!backup) return tile('verify', '복원 검증', 'unknown', '확인 중');
  const latest = backup.latestVerification;
  if (latest && !latest.ok) {
    return tile(
      'verify',
      '복원 검증',
      'error',
      '최신 백업 검증 실패',
      '새 백업을 만들고, 계속 실패하면 docs/RECOVERY.md를 확인해 주세요.'
    );
  }
  if (latest?.ok) return tile('verify', '복원 검증', 'ok', '최신 백업 검증 성공');
  const failures = scheduler?.verify?.failures || 0;
  if (failures > 0) {
    return tile(
      'verify',
      '복원 검증',
      'error',
      `검증 실행 실패 ${failures}회 (${scheduler.verify.lastErrorCode || '원인 미상'})`,
      'PowerShell에서 npm run db:restore:verify를 실행해 원인을 확인해 주세요.'
    );
  }
  const tone = backup.lastVerified ? 'warn' : 'unknown';
  return tile('verify', '복원 검증', tone, '최신 백업은 아직 검증 전');
}

function copyTile(backup) {
  const copy = backup?.copy;
  if (!copy) return null;
  return copy.ok
    ? tile(
        'copy',
        '다른 드라이브 사본',
        'ok',
        copy.fallback ? '예비 드라이브에 최신 사본 있음' : '최신 사본 있음'
      )
    : tile(
        'copy',
        '다른 드라이브 사본',
        'warn',
        // 백업 쪽(prisma/backup-copy.mjs)은 폴더를 못 찾으면 'unavailable'로 기록한다
        copy.reason === 'disconnected' || copy.reason === 'unavailable'
          ? '드라이브 연결 안 됨'
          : '사본 실패',
        'USB 외장 드라이브 연결을 확인해 주세요.'
      );
}

function diskTiles(disk) {
  return (disk?.disks || []).map(item => {
    const id = `disk-${item.role}`;
    if (!item.connected) {
      return tile(id, `${item.label} (${item.drive})`, 'warn', '연결 안 됨');
    }
    return tile(
      id,
      `${item.label} (${item.drive})`,
      item.low ? 'error' : 'ok',
      `남은 공간 ${item.freeGb}GB`,
      item.low ? `${disk.minFreeGb}GB 아래입니다. 드라이브를 정리해 주세요.` : ''
    );
  });
}

function schedulerTile(scheduler) {
  if (!scheduler) return tile('scheduler', '자동 백업·검증', 'unknown', '확인 중');
  if (!scheduler.enabled) {
    return tile(
      'scheduler',
      '자동 백업·검증',
      'warn',
      '이 서버에서는 꺼져 있음',
      '바탕화면의 사이트 시작 파일로 켠 서버에서만 자동으로 돕니다.'
    );
  }
  const failures = scheduler.backup?.failures || 0;
  if (failures > 0) {
    return tile(
      'scheduler',
      '자동 백업·검증',
      failures >= 3 ? 'error' : 'warn',
      `백업 연속 실패 ${failures}회 (${scheduler.backup.lastErrorCode || '원인 미상'})`,
      '디스크 공간과 PostgreSQL 상태를 확인해 주세요.'
    );
  }
  return tile(
    'scheduler',
    '자동 백업·검증',
    'ok',
    scheduler.lastTickAt ? '작동 중' : '켜짐 (첫 점검 대기)'
  );
}

/**
 * @param {{ online?: boolean, app?: object, status?: object, statusError?: object,
 *           idb?: object, sync?: object, guard?: object }} input
 */
export function buildStatusTiles({ online, app, status, statusError, idb, sync, guard } = {}) {
  return [
    internetTile(online),
    appTile(app),
    dbTile(status, statusError),
    idbTile(idb),
    syncTile(sync, guard),
    backupTile(status?.backup),
    verifyTile(status?.backup, status?.scheduler),
    copyTile(status?.backup),
    ...diskTiles(status?.disk),
    schedulerTile(status?.scheduler),
  ].filter(Boolean);
}

/**
 * 알림 배너에 올릴 문제 — 서버 요약만으로 알 수 있는 항목.
 * 대부분은 오류(error)만 올리지만, USB 외장 드라이브(사본 백업 드라이브·사본 상태)는
 * 연결이 빠지는 것(warn)도 올린다 — 모르고 지나치면 사본 없이 지내게 된다(2026-12-04 주임님:
 * USB를 빼도 알림이 안 났다).
 */
export function listOpsProblems(status) {
  if (!status?.ok) return [];
  const isProblem = item => item.tone === 'error';
  const isDriveProblem = item => item.tone === 'error' || item.tone === 'warn';
  return [dbTile(status), backupTile(status.backup), verifyTile(status.backup, status.scheduler)]
    .filter(isProblem)
    .concat(
      [copyTile(status.backup), ...diskTiles(status.disk)].filter(
        item => item && isDriveProblem(item)
      )
    )
    .concat([schedulerTile(status.scheduler)].filter(isProblem));
}

export const problemSignature = problems =>
  problems.map(item => `${item.id}:${item.summary}`).join('|');

/** 닫아 둔 기록은 문제 목록이 그대로인 동안만 남긴다 — 해결됐다가 다시 생기면 또 알린다 */
export const nextDismissed = (dismissed, problems) =>
  dismissed === problemSignature(problems) ? dismissed : '';
