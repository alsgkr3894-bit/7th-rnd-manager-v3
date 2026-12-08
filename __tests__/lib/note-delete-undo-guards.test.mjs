import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const controllerSource = readFileSync(resolve('hooks/useNoteContentController.js'), 'utf8');
const actionHookSource = readFileSync(resolve('hooks/useNoteItemActions.js'), 'utf8');

describe('note delete undo guards', () => {
  test('삭제 실행취소는 restoreRecord 실패를 숨기지 않는다', () => {
    expect(controllerSource).toContain(
      "import { useNoteItemActions } from '@/hooks/useNoteItemActions'"
    );
    expect(actionHookSource).not.toContain("restoreRecord('menu_dev_notes', rec).catch(() => {})");
    expect(actionHookSource).toContain('restoreDeletedNotes');
    expect(actionHookSource).toContain('invalidateNotesCache();');
    expect(actionHookSource).toContain("console.error('[useNoteItemActions] undo delete failed'");
    expect(actionHookSource).toContain("showToast('실행취소 실패: ' + err.message, 'error')");
  });

  test('삭제 직후 UI state는 삭제된 하위 노트까지 제거한다', () => {
    expect(actionHookSource).toContain(
      'const removedIds = new Set((removed || []).map(rec => rec.id))'
    );
    expect(actionHookSource).toContain('setNotes(prev => prev.filter(n => !removedIds.has(n.id)))');
  });

  test('연구일지 하루 삭제는 확인을 받고, 같은 복구 함수로 실행취소한다', () => {
    const formSource = readFileSync(resolve('app/note/journal/useJournalForm.js'), 'utf8');
    const barSource = readFileSync(resolve('app/note/journal/_JournalSaveBar.jsx'), 'utf8');
    expect(formSource).toContain(
      "import { restoreDeletedNotes } from '@/hooks/useNoteItemActions'"
    );
    expect(formSource).toContain('window.confirm(lines.join');
    expect(formSource).toContain('await deleteNote(journalEntry.id)');
    expect(formSource).toContain('await restoreDeletedNotes(removed || [])');
    expect(formSource).toContain('createdRef.current = { date: null, id: null }');
    expect(barSource).toContain('canEdit && journalEntry &&');
    expect(barSource).toContain('onClick={form.deleteJournalEntry}');
  });
});
