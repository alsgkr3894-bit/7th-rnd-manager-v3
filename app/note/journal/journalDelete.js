import { showToast } from '@/components/Toast';
import { deleteNote } from '@/lib/note';
import { restoreDeletedNotes } from '@/hooks/useNoteItemActions';
import { noteDayKey } from './journalDates';

export async function runJournalDelete(
  journals,
  {
    canEdit,
    saving,
    savingRef,
    setSaving,
    journalDirty,
    date,
    createdRef,
    reloadNotes,
    showConfirm,
  }
) {
  if (!canEdit || journals.length === 0 || saving || savingRef.current) return;
  const days = journals.map(noteDayKey);
  const single = journals.length === 1;
  const photoCount = journals.reduce(
    (sum, journal) => sum + (Array.isArray(journal.photos) ? journal.photos.length : 0),
    0
  );
  const lines = [
    single
      ? `${days[0]} 연구일지를 삭제할까요?`
      : `선택한 연구일지 ${journals.length}건을 삭제할까요?`,
  ];
  if (!single) lines.push(days.join(', '));
  if (photoCount > 0) lines.push(`사진 ${photoCount}장도 함께 삭제됩니다.`);
  if (journalDirty && days.includes(date)) lines.push('저장 안 한 변경사항도 사라집니다.');
  lines.push('메뉴노트·시장조사·일정·체크리스트는 남습니다.');
  const confirmed = await showConfirm({
    title: single ? '연구일지 삭제' : `연구일지 ${journals.length}건 삭제`,
    message: lines.join('\n'),
    confirmLabel: '삭제',
    danger: true,
  });
  if (!confirmed) return;
  savingRef.current = true;
  setSaving(true);
  const removed = [];
  let deletedCount = 0;
  let failure = null;
  try {
    for (const journal of journals) {
      removed.push(...((await deleteNote(journal.id)) || []));
      deletedCount++;
    }
  } catch (error) {
    console.error('[note/journal] delete failed', error);
    failure = error;
  } finally {
    savingRef.current = false;
    setSaving(false);
  }
  if (deletedCount === 0) {
    if (failure)
      showToast('연구일지 삭제 실패: ' + (failure.message || '알 수 없는 오류'), 'error');
    return;
  }
  createdRef.current = { date: null, id: null };
  reloadNotes();
  const label = failure
    ? `연구일지 ${journals.length}건 중 ${deletedCount}건만 삭제됨 — 나머지는 실패: ${failure.message || '알 수 없는 오류'}`
    : single
      ? `${days[0]} 연구일지 삭제됨`
      : `연구일지 ${deletedCount}건 삭제됨`;
  showToast(label, failure ? 'warn' : 'ok', 5000, {
    label: '실행취소',
    onClick: async () => {
      try {
        await restoreDeletedNotes(removed);
        showToast('삭제를 되돌렸습니다', 'ok');
      } catch (err) {
        console.error('[note/journal] undo delete failed', err);
        showToast('실행취소 실패: ' + err.message, 'error');
      }
      reloadNotes();
    },
  });
}
