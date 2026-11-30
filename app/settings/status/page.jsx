'use client';
import { useMemo } from 'react';
import { PageHeader } from '@/components/ui/PageHeader';
import { showToast } from '@/components/Toast';
import { downloadJson, makeFileName } from '@/lib/download';
import { buildStatusTiles } from '@/lib/ops/status-view';
import { buildDiagnostics } from '@/lib/ops/diagnostics';
import { readClientErrors } from '@/lib/ops/client-errors';
import { getServerStoreSyncDeadLetters } from '@/lib/db/server-sync';
import { useSystemStatus } from './useSystemStatus';
import { StatusDetails, StatusTileGrid } from './_StatusPanels';
import packageInfo from '../../../package.json';

export default function Page() {
  const { snapshot, loading, refresh } = useSystemStatus();
  const tiles = useMemo(() => buildStatusTiles(snapshot), [snapshot]);

  const downloadDiagnostics = () => {
    try {
      const report = buildDiagnostics({
        appVersion: packageInfo.version,
        browser: navigator.userAgent,
        tiles,
        status: snapshot.status,
        sync: snapshot.sync,
        guard: snapshot.guard,
        idb: snapshot.idb,
        clientErrors: readClientErrors(),
        deadLetters: getServerStoreSyncDeadLetters(),
      });
      downloadJson(report, makeFileName('시스템_진단', 'json'));
    } catch (error) {
      console.warn('[status] 진단 파일 생성 실패', error);
      showToast('진단 파일을 만들지 못했습니다', 'error');
    }
  };

  return (
    <main className="main">
      <PageHeader
        breadcrumb={['설정', '시스템 상태']}
        title="시스템 상태"
        sub="인터넷·앱 서버·DB·브라우저 저장소·미전송 작업·백업을 따로 확인합니다. 30초마다 새로 읽습니다."
        actions={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn" onClick={refresh} disabled={loading}>
              {loading ? '확인 중…' : '새로 확인'}
            </button>
            <button type="button" className="btn primary" onClick={downloadDiagnostics}>
              진단 파일 내려받기
            </button>
          </div>
        }
      />
      <StatusTileGrid tiles={tiles} />
      <StatusDetails status={snapshot.status} />
      <p style={{ fontSize: 11, color: 'var(--text-4)', marginTop: 12 }}>
        진단 파일에는 업무 데이터·계정 정보가 들어가지 않으며, 상태 요약과 오류 코드만 담습니다.
      </p>
    </main>
  );
}
