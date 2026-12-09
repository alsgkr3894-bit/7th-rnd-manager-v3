'use client';
import { useEffect, useState } from 'react';

export function useJournalSelection(visibleEntries, { search, month, listFilter }) {
  const [checkedDates, setCheckedDates] = useState(() => new Set());
  // 안 보이는 날이 삭제되지 않게, 보는 범위가 바뀌면 선택을 비운다
  useEffect(() => setCheckedDates(new Set()), [search, month, listFilter]);

  const journalEntries = visibleEntries.filter(entry => entry.journal);
  const journalDateKey = journalEntries.map(entry => entry.date).join('|');
  // 삭제돼 목록에서 사라진 날은 선택에서도 뺀다 — 실행취소로 돌아왔을 때 체크된 채로 나오지 않게
  useEffect(() => {
    const present = new Set(journalDateKey ? journalDateKey.split('|') : []);
    setCheckedDates(prev => {
      const next = new Set([...prev].filter(d => present.has(d)));
      return next.size === prev.size ? prev : next;
    });
  }, [journalDateKey]);
  const checkedEntries = journalEntries.filter(entry => checkedDates.has(entry.date));
  const allChecked = journalEntries.length > 0 && checkedEntries.length === journalEntries.length;

  function toggleCheck(date) {
    setCheckedDates(prev => {
      const next = new Set(prev);
      if (next.has(date)) next.delete(date);
      else next.add(date);
      return next;
    });
  }
  function toggleAll() {
    setCheckedDates(new Set(allChecked ? [] : journalEntries.map(entry => entry.date)));
  }

  return { checkedDates, journalEntries, checkedEntries, allChecked, toggleCheck, toggleAll };
}

export function JournalSelectBar({ selection, deleting, onDeleteJournals }) {
  const { journalEntries, checkedEntries, allChecked, toggleAll } = selection;
  if (journalEntries.length === 0) return null;
  return (
    <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 10 }}>
      <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12 }}>
        <input type="checkbox" checked={allChecked} onChange={toggleAll} />
        일지 전체 선택
      </label>
      <button
        type="button"
        className="btn sm"
        disabled={deleting || checkedEntries.length === 0}
        onClick={() => onDeleteJournals(checkedEntries.map(entry => entry.journal))}
      >
        선택한 일지 삭제 ({checkedEntries.length})
      </button>
    </div>
  );
}
