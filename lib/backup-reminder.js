/**
 * lib/backup-reminder.js — 서버 자동 백업까지 센 백업 리마인더
 *
 * 자동 백업이 돌고 있으면 파일을 따로 내려받지 않아도 백업하라고 알리지 않는다.
 * 복원 검증에 실패한 자동 백업은 세지 않는다. 서버 상태를 못 읽으면 내려받은 파일 이력만 본다.
 */
import { fetchAppJson } from '@/lib/session';
import { getBackupReminder } from '@/lib/backup-history';

async function readServerBackupAt() {
  try {
    const backup = (await fetchAppJson('/api/db/status'))?.backup;
    return backup?.latestAt && backup.latestVerification?.ok !== false ? backup.latestAt : null;
  } catch (error) {
    console.warn('[backup-reminder] 자동 백업 상태 확인 실패:', error?.status || error?.name);
    return null;
  }
}

export async function loadBackupReminder() {
  return getBackupReminder(14, await readServerBackupAt());
}
