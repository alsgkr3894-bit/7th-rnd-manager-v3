import { formatNumber } from '@/lib/format';
import { StatRow } from './_StatRow';

export function LastHydrateCard({ journal }) {
  return (
    <section className="card" style={{ marginTop: 16 }}>
      <div className="card-title">마지막 불러오기</div>
      {journal ? (
        <div style={{ display: 'grid', gap: 6, fontSize: 13, marginTop: 8 }}>
          <StatRow label="시각" value={journal.finishedAt || '—'} />
          <StatRow label="브랜드" value={journal.brandId || '—'} />
          <StatRow label="적용 행" value={formatNumber(journal.totalRows || 0)} />
          <StatRow
            label="결과"
            value={journal.ok ? '성공' : `실패 ${journal.failed?.length || 0}건`}
          />
          {journal.failed?.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--negative)' }}>
              실패: {journal.failed.map(f => f.storeName).join(', ')}
            </div>
          )}
          {journal.skipped?.length > 0 && (
            <div style={{ fontSize: 12, color: 'var(--text-3)' }}>
              건너뜀: {journal.skipped.map(s => s.storeName).join(', ')}
            </div>
          )}
        </div>
      ) : (
        <div style={{ color: 'var(--text-3)', fontSize: 13, marginTop: 8 }}>
          아직 불러온 적이 없습니다.
        </div>
      )}
    </section>
  );
}

export function SyncNotesCard() {
  return (
    <section className="card" style={{ marginTop: 16 }}>
      <div className="card-title">알아두기</div>
      <ul
        style={{
          margin: '8px 0 0',
          paddingLeft: 18,
          fontSize: 12,
          color: 'var(--text-3)',
          lineHeight: 1.8,
        }}
      >
        <li>
          불러오기는 이 PC의 로컬 데이터를 서버 내용으로 <b>덮어씁니다</b>.
        </li>
        <li>서버 데이터는 그 시점의 사본입니다. 최신 내용을 보려면 다시 불러와야 합니다.</li>
        <li>
          브랜드 목록과 화면 설정(테마·필터·출력 옵션 등)은 브라우저에만 저장되어 함께 내려오지
          않습니다. 이 PC에서 처음 보는 화면은 기본값으로 표시될 수 있습니다.
        </li>
        <li>
          &quot;무시된 중복&quot;은 과거에 여러 브라우저가 같은 항목을 각자 올려서 서버가 갈라 놓은
          행입니다. 불러올 때 제외됩니다.
        </li>
        <li>
          <b>사이트 로그인정보와 법인카드 내역서는 내려오지 않습니다.</b> 비밀번호·결제 내역이라
          네트워크로 내보내지 않으며, 운영 PC에서만 볼 수 있습니다.
        </li>
      </ul>
    </section>
  );
}
