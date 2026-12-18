'use client';
import { useState, useEffect } from 'react';
import { initDB } from '@/lib/db';
import { TempCostCalculator } from '@/components/note/TempCostCalculator';
import {
  CATEGORIES,
  MENU_DEVELOPMENT_NOTE_TYPES,
  STATUSES,
  normalizeNoteCategoryForBrand,
  getAllNotesCached,
  normalizeNoteStatus,
  normalizeNoteType,
} from '@/lib/note';
import { JOURNAL_NOTE_TYPE } from '@/lib/note/constants';
import { generateNextNoteMenuCode, normalizeNoteMenuCode } from '@/lib/note/evaluation';
import { makeFieldUpdater } from '@/lib/ui/form-state';
import { noop } from '@/lib/ui/prop-guards';
import { NoteClonePreviousCard } from '@/app/note/_NoteClonePreviousCard';
import { NoteDetailFields } from '@/app/note/_NoteDetailFields';
import { NoteEvaluationFields } from '@/app/note/_NoteEvaluationFields';
import { NotePhotoSection } from '@/app/note/_NotePhotoSection';
import { NoteRequiredFields } from '@/app/note/_NoteRequiredFields';
import { NoteContentFields } from '@/app/note/_NoteContentFields';
import { NoteFormLayout, NoteWriteProgressCard, hasFormText } from '@/app/note/_NoteFormFrame';

// SSR 안전 초기값 — brand와 category는 SSR에서 항상 기본값으로 두고
// 마운트 후 실제 브랜드/저장값으로 교정한다(hydration 불일치 방지).
export const INIT = {
  brand: 'main',
  menuTestMode: 'new',
  menuCode: '',
  title: '',
  menuName: '',
  category: CATEGORIES[0],
  noteType: MENU_DEVELOPMENT_NOTE_TYPES[0],
  status: STATUSES[0],
  testContent: '',
  testDate: '',
  testRound: '',
  materials: '',
  tasteEval: '',
  tasteRating: 0,
  textureRating: 0,
  appearanceRating: 0,
  managerEval: '',
  costNote: '',
  improvements: '',
  issues: '',
  nextAction: '',
  reportSummary: '',
  tags: '',
  tempCostCalc: null,
  photos: [],
};

export function normalizeNoteFormForSave(form, options = {}) {
  const existingNotes = Array.isArray(options.existingNotes) ? options.existingNotes : [];
  const manualCode = normalizeNoteMenuCode(form?.menuCode);
  const menuCode =
    manualCode ||
    generateNextNoteMenuCode(existingNotes, {
      date: form?.testDate,
    });
  const title = String(form?.title || form?.menuName || menuCode || '').trim();
  const noteType = normalizeNoteType(form?.noteType);
  return {
    ...form,
    menuCode,
    title,
    menuName: title,
    category: normalizeNoteCategoryForBrand(form?.category, form?.brand),
    // 연구일지는 메뉴개발 유형으로 바꾸지 않는다(연구일지 화면·캘린더 체크리스트가 유형으로 찾는다)
    noteType:
      MENU_DEVELOPMENT_NOTE_TYPES.includes(noteType) || noteType === JOURNAL_NOTE_TYPE
        ? noteType
        : MENU_DEVELOPMENT_NOTE_TYPES[0],
    status: normalizeNoteStatus(form?.status),
  };
}

export function NoteFormBody({ form, setForm, onCategoryChange = noop }) {
  const updateField = makeFieldUpdater(setForm);
  const [allTags, setAllTags] = useState([]);
  const [sourceNotes, setSourceNotes] = useState([]);
  const [touched, setTouched] = useState({});
  const [openRightPanel, setOpenRightPanel] = useState('progress');

  function markTouched(key) {
    setTouched(value => ({ ...value, [key]: true }));
  }

  function updateTitle(value) {
    setForm(prev => ({ ...prev, title: value, menuName: value }));
  }

  function generateMenuCode() {
    setForm(prev => ({
      ...prev,
      menuTestMode: 'new',
      menuCode: generateNextNoteMenuCode([...sourceNotes, prev], { date: prev.testDate }),
    }));
  }

  useEffect(() => {
    let alive = true;
    initDB()
      .then(() => getAllNotesCached())
      .then(notes => {
        if (!alive) return;
        setSourceNotes(notes);
        const tagSet = new Set();
        notes.forEach(note => {
          (note.tags || '')
            .split(',')
            .map(tag => tag.trim())
            .filter(Boolean)
            .forEach(tag => tagSet.add(tag));
        });
        setAllTags([...tagSet]);
      })
      .catch(err => {
        if (alive) console.warn('[NoteFormBody]', err);
      });
    return () => {
      alive = false;
    };
  }, []);

  const progressItems = [
    {
      label: '메뉴',
      done: hasFormText(form?.title) || hasFormText(form?.menuName) || hasFormText(form?.menuCode),
    },
    { label: '테스트 내용', done: hasFormText(form?.testContent) },
    { label: '일자', done: hasFormText(form?.testDate) },
    { label: '차수', done: hasFormText(form?.testRound) },
  ];

  return (
    <NoteFormLayout
      main={
        <>
          <NoteRequiredFields
            form={form}
            touched={touched}
            updateTitle={updateTitle}
            updateField={updateField}
            markTouched={markTouched}
            onCategoryChange={onCategoryChange}
            onGenerateMenuCode={generateMenuCode}
          />
          <NoteClonePreviousCard form={form} notes={sourceNotes} setForm={setForm} />
          <NoteContentFields form={form} updateField={updateField} markTouched={markTouched} />
          <NoteEvaluationFields form={form} allTags={allTags} updateField={updateField} />
          <NoteDetailFields form={form} updateField={updateField} />
          <TempCostCalculator
            value={form.tempCostCalc}
            onChange={value => updateField('tempCostCalc', value)}
          />
        </>
      }
      side={
        <>
          <NoteWriteProgressCard
            items={progressItems}
            contentText={form?.testContent}
            open={openRightPanel === 'progress'}
            onOpenChange={next => setOpenRightPanel(next ? 'progress' : '')}
          />
          <NotePhotoSection
            photos={form.photos || []}
            onChange={value => updateField('photos', value)}
            ownerStore="menu_dev_notes"
          />
        </>
      }
    />
  );
}
