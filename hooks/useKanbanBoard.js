import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import { useVisibilityRefresh } from '@/hooks/useVisibilityRefresh';
import { useMounted } from '@/hooks/useMounted';
import { showToast } from '@/components/Toast';
import { initDB } from '@/lib/db';
import {
  STATUSES,
  getAllNotesCached,
  updateNoteChainStatus,
  bulkUpdateBoardOrder,
} from '@/lib/note';
import { filterKanbanNotes } from '@/lib/note/filter';
import { buildKanbanBoardCards } from '@/lib/note/kanban';

export function useKanbanBoard({ canEdit = false } = {}) {
  const [notes, setNotes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [dragId, setDragId] = useState(null);
  const [dragOverStatus, setDragOverStatus] = useState(null);
  const [dropTarget, setDropTarget] = useState(null);
  const [bouncingIds, setBouncingIds] = useState(new Set());
  const [search, setSearch] = useState('');
  const [loadError, setLoadError] = useState(null);
  const mountedRef = useMounted();
  const loadSeqRef = useRef(0);
  const bounceTimersRef = useRef(new Set());
  const searchActive = search.trim().length > 0;

  const load = useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      await initDB();
      const nextNotes = filterKanbanNotes(await getAllNotesCached());
      if (!mountedRef.current || seq !== loadSeqRef.current) return false;
      setNotes(nextNotes);
      setLoadError(null);
      return true;
    } catch (err) {
      if (!mountedRef.current || seq !== loadSeqRef.current) return false;
      throw err;
    }
  }, [mountedRef]);

  const refreshNotes = useCallback(
    async ({ toast = false, finishLoading = false } = {}) => {
      let shouldFinishLoading = false;
      try {
        const applied = await load();
        if (!applied) return;
        shouldFinishLoading = true;
      } catch (err) {
        if (!mountedRef.current) return;
        shouldFinishLoading = true;
        console.error('[useKanbanBoard] load failed', err);
        const message = err?.message || '노트 데이터를 불러오지 못했습니다.';
        setLoadError(message);
        if (toast) showToast(`칸반 데이터 로드 실패: ${message}`, 'error');
      } finally {
        if (finishLoading && shouldFinishLoading && mountedRef.current) setLoading(false);
      }
    },
    [load, mountedRef]
  );

  useEffect(() => {
    refreshNotes({ toast: true, finishLoading: true });
  }, [refreshNotes]);

  useVisibilityRefresh(() => {
    refreshNotes();
  });

  const retryLoad = useCallback(() => {
    setLoading(true);
    refreshNotes({ toast: true, finishLoading: true });
  }, [refreshNotes]);

  const pulseNote = useCallback(
    noteId => {
      if (!mountedRef.current) return;
      setBouncingIds(s => new Set([...s, noteId]));
      const timer = setTimeout(() => {
        if (!mountedRef.current) return;
        setBouncingIds(s => {
          const n = new Set(s);
          n.delete(noteId);
          return n;
        });
        bounceTimersRef.current.delete(timer);
      }, 400);
      bounceTimersRef.current.add(timer);
    },
    [mountedRef]
  );

  useEffect(
    () => () => {
      bounceTimersRef.current.forEach(timer => clearTimeout(timer));
      bounceTimersRef.current.clear();
    },
    []
  );

  const applyStatusChange = useCallback(
    async (note, newStatus, { bounce = true } = {}) => {
      if (!canEdit) return;
      const optimisticIds = new Set(note._kanbanGroupIds || [note.id]);
      setNotes(prev => prev.map(n => (optimisticIds.has(n.id) ? { ...n, status: newStatus } : n)));
      try {
        // 같은 제목으로 묶인 카드는 체인이 각각 따로라, 화면의 모든 노트(_kanbanGroupIds)를
        // 저장해야 한다. 대표 노트만 저장하면 나머지가 옛 열에 남아 드롭이 실패한 것처럼 보였다.
        const groupIds = [
          ...new Set(note._kanbanGroupIds?.length ? note._kanbanGroupIds : [note.id]),
        ];
        for (const id of groupIds) await updateNoteChainStatus(id, newStatus);
        showToast(`메뉴 상태 → ${newStatus}`, 'ok');
        await refreshNotes();
        if (bounce) pulseNote(note.id);
      } catch {
        showToast('상태 변경 실패', 'error');
        await refreshNotes();
      }
    },
    [canEdit, pulseNote, refreshNotes]
  );

  const moveStatus = useCallback(
    (note, direction) => {
      const newIdx = STATUSES.indexOf(note.status) + direction;
      if (newIdx < 0 || newIdx >= STATUSES.length) return;
      return applyStatusChange(note, STATUSES[newIdx]);
    },
    [applyStatusChange]
  );

  const changeStatus = useCallback(
    (note, newStatus) => {
      if (note.status === newStatus) return;
      return applyStatusChange(note, newStatus);
    },
    [applyStatusChange]
  );

  const boardNotes = useMemo(() => buildKanbanBoardCards(notes), [notes]);
  const filteredNotes = useMemo(() => buildKanbanBoardCards(notes, search), [notes, search]);

  const groupedNotes = useMemo(
    () =>
      STATUSES.map(st => ({
        status: st,
        notes: filteredNotes
          .filter(n => n.status === st)
          .sort((a, b) =>
            a.boardOrder != null && b.boardOrder != null
              ? a.boardOrder - b.boardOrder
              : a.boardOrder != null
                ? -1
                : b.boardOrder != null
                  ? 1
                  : 0
          ),
      })),
    [filteredNotes]
  );

  async function handleDrop(e, status) {
    e.preventDefault();
    setDragOverStatus(null);
    if (!canEdit) {
      setDragId(null);
      setDropTarget(null);
      return;
    }
    if (searchActive) {
      setDragId(null);
      setDropTarget(null);
      return;
    }
    const noteId = e.dataTransfer.getData('noteId');
    if (!noteId) {
      setDropTarget(null);
      return;
    }
    const note = notes.find(n => String(n.id) === String(noteId));
    if (!note) {
      setDropTarget(null);
      return;
    }

    const colNotes = groupedNotes.find(g => g.status === status)?.notes ?? [];
    const beforeIdx =
      dropTarget?.status === status ? (dropTarget.beforeIdx ?? colNotes.length) : colNotes.length;
    setDropTarget(null);

    try {
      if (note.status === status) {
        const without = colNotes.filter(n => n.id !== note.id);
        const origIdx = colNotes.findIndex(n => n.id === note.id);
        const insertAt = origIdx < beforeIdx ? beforeIdx - 1 : beforeIdx;
        without.splice(Math.max(0, Math.min(insertAt, without.length)), 0, note);
        await bulkUpdateBoardOrder(without.map((n, i) => ({ id: n.id, boardOrder: i * 10 })));
        await refreshNotes();
      } else {
        const newCol = [...colNotes];
        newCol.splice(Math.min(beforeIdx, newCol.length), 0, note);
        const targetOrder = Math.min(beforeIdx, newCol.length - 1) * 10;
        await updateNoteChainStatus(note.id, status, { boardOrder: targetOrder });
        const card = boardNotes.find(n => String(n.id) === String(note.id));
        for (const id of new Set(card?._kanbanGroupIds || [])) {
          if (String(id) !== String(note.id)) await updateNoteChainStatus(id, status);
        }
        const siblingUpdates = newCol
          .filter(n => n.id !== note.id)
          .map((n, i) => ({
            id: n.id,
            boardOrder: (i >= Math.min(beforeIdx, newCol.length - 1) ? i + 1 : i) * 10,
          }));
        await bulkUpdateBoardOrder(siblingUpdates);
        showToast(`메뉴 상태 → ${status}`, 'ok');
        await refreshNotes();
        pulseNote(note.id);
      }
    } catch (err) {
      console.error('[useKanbanBoard] handleDrop failed', err);
      showToast('칸반 순서 저장 실패', 'error');
      await refreshNotes();
    } finally {
      setDragId(null);
    }
  }

  return {
    notes,
    loading,
    loadError,
    retryLoad,
    search,
    setSearch,
    searchActive,
    filteredNotes,
    totalBoardCount: boardNotes.length,
    groupedNotes,
    dragId,
    setDragId,
    dragOverStatus,
    setDragOverStatus,
    dropTarget,
    setDropTarget,
    bouncingIds,
    handleDrop,
    moveStatus,
    changeStatus,
  };
}
