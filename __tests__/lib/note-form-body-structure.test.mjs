import { readFileSync } from 'fs';
import { resolve } from 'path';

const formSource = readFileSync(resolve('app/note/_NoteFormBody.jsx'), 'utf8');
// page.jsx는 조립만 담당하도록 분리됐다(useNoteWriteController 등) — 기존 검증 의도(문자열
// 포함 여부)는 그대로 유지하기 위해 분리된 구현 파일까지 합쳐서 검사한다.
const writePageSource = [
  'app/note/write/page.jsx',
  'app/note/write/useNoteWriteController.js',
  'app/note/write/useNoteWriteSourceLoad.js',
  'app/note/write/useNoteWriteDraftAutosave.js',
  'app/note/write/_NoteWriteBanners.jsx',
]
  .map(p => readFileSync(resolve(p), 'utf8'))
  .join('\n');
// 작성 유형 상수·변환과 유형 선택 단계는 별도 파일로 분리됐다.
const writeTypesSource = readFileSync(resolve('app/note/write/writeTypes.js'), 'utf8');
const writeTypeStepSource = readFileSync(resolve('app/note/write/_WriteTypeStep.jsx'), 'utf8');
const requiredSource = readFileSync(resolve('app/note/_NoteRequiredFields.jsx'), 'utf8');
const detailSource = readFileSync(resolve('app/note/_NoteDetailFields.jsx'), 'utf8');
const evaluationSource = readFileSync(resolve('app/note/_NoteEvaluationFields.jsx'), 'utf8');
const cloneSource = readFileSync(resolve('app/note/_NoteClonePreviousCard.jsx'), 'utf8');
const photoSource = readFileSync(resolve('app/note/_NotePhotoSection.jsx'), 'utf8');
const clipboardSource = readFileSync(resolve('lib/image/clipboard.js'), 'utf8');
const collapsibleSource = readFileSync(resolve('app/note/_CollapsibleCard.jsx'), 'utf8');
const tempCostSource = readFileSync(resolve('components/note/TempCostCalculator.jsx'), 'utf8');
const fieldSource = readFileSync(resolve('components/note/FormFields.jsx'), 'utf8');
// 4개 분류(메뉴개발·메뉴개선·샘플테스트·제품이슈)가 함께 쓰는 양식 틀
const frameSource = readFileSync(resolve('app/note/_NoteFormFrame.jsx'), 'utf8');
const contentSource = readFileSync(resolve('app/note/_NoteContentFields.jsx'), 'utf8');

describe('note form body structure', () => {
  test('NoteFormBody keeps form state orchestration and delegates sections', () => {
    expect(formSource).toContain('<NoteRequiredFields');
    expect(formSource).toContain('<NoteClonePreviousCard');
    expect(formSource).toContain('<NoteEvaluationFields');
    expect(formSource).toContain('<NoteDetailFields');
    expect(formSource).toContain('<NotePhotoSection');
    expect(formSource).toContain('<NoteWriteProgressCard');
    expect(formSource).toContain('<NoteContentFields');
    expect(frameSource).toContain('export function NoteWriteProgressCard');
    expect(formSource).toContain(
      "const [openRightPanel, setOpenRightPanel] = useState('progress')"
    );
    expect(formSource).toContain("open={openRightPanel === 'progress'}");
    expect(formSource).toContain("setOpenRightPanel(next ? 'progress' : '')");
    expect(formSource).toContain('<NoteFormLayout');
    expect(frameSource).toContain(
      "gridTemplateColumns: 'minmax(0, 1fr) clamp(320px, 27vw, 390px)'"
    );
    expect(formSource).toContain('makeFieldUpdater(setForm)');
    expect(formSource).toContain('normalizeNoteFormForSave');
    expect(formSource).toContain('menuName: title');
    expect(formSource).toContain(
      'category: normalizeNoteCategoryForBrand(form?.category, form?.brand)'
    );
    expect(formSource).toContain('MENU_DEVELOPMENT_NOTE_TYPES.includes(noteType)');
    expect(formSource).toContain(
      'const existingNotes = Array.isArray(options.existingNotes) ? options.existingNotes : []'
    );
    expect(formSource).toContain('generateNextNoteMenuCode(existingNotes');
    expect(formSource).toContain('function updateTitle(value)');
    expect(formSource).not.toContain('generateNoteReportText(form)');
    expect(formSource).not.toContain("from '@/lib/note/report'");
    expect(formSource).not.toContain("from '@/app/note/_NoteReportSummaryCard'");
    expect(formSource).toContain('getAllNotesCached');
    expect(formSource).toContain('setSourceNotes(notes)');
    expect(formSource).toContain('let alive = true;');
    expect(formSource).toContain('if (!alive) return;');
    expect(formSource).toContain('alive = false;');
    expect(formSource).not.toContain('getAllNotes }');
    expect(formSource).not.toContain('사진 첨부');
    expect(formSource).not.toContain('보고용 복사');
    expect(formSource).not.toContain('<TagInput');
  });

  test('note form section components own their presentation details', () => {
    expect(requiredSource).toContain('export function NoteRequiredFields');
    expect(requiredSource).toContain("from '@/app/note/_NoteFormFrame'");
    expect(frameSource).toContain('export function NoteFormSection');
    expect(requiredSource).toContain('FORM_FRAME_TITLES.basic');
    expect(requiredSource).not.toContain('필수 항목');
    expect(requiredSource).toContain('title="메뉴 정보"');
    expect(requiredSource).toContain('title="테스트 기본값"');
    expect(requiredSource).toContain('title="분류와 상태"');
    expect(requiredSource).not.toContain('title="테스트 내용"');
    expect(contentSource).toContain('FORM_FRAME_TITLES.content');
    expect(requiredSource).toContain('const titleValue = form.title || form.menuName ||');
    expect(requiredSource).toContain("gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))'");
    expect(contentSource).toContain('minHeight: 180');
    expect(requiredSource).toContain('testRound');
    expect(contentSource).toContain('시식 테스트 내용');
    expect(requiredSource).not.toContain('<ComboBox');
    expect(requiredSource).not.toContain('menuNames');
    expect(requiredSource).toContain('const [titleDraft, setTitleDraft] = useState(titleValue)');
    expect(requiredSource).toContain('titleComposingRef.current');
    expect(requiredSource).toContain('onCompositionStart');
    expect(requiredSource).toContain('onCompositionEnd');
    expect(requiredSource).toContain('onChange={handleTitleChange}');
    expect(requiredSource).toContain('commitTitle(titleDraft)');
    expect(requiredSource).toContain('placeholder="메뉴명 또는 테스트 제목"');
    expect(requiredSource).toContain('placeholder="차수"');
    expect(requiredSource).not.toContain('placeholder="예: 완성새우 떡라비마요 조합 테스트"');
    expect(requiredSource).not.toContain('placeholder="예: 1, 2차"');
    expect(requiredSource).toContain('activeBrand.name');
    expect(requiredSource).toContain('getNoteCategoryOptionsForBrand(form.brand)');
    expect(writeTypeStepSource).toContain('function WriteTypeStep');
    expect(writeTypeStepSource).toContain('WRITE_TYPE_OPTIONS');
    expect(writeTypesSource).toContain('메뉴개발');
    expect(writeTypesSource).toContain('메뉴개선');
    expect(writeTypesSource).toContain('샘플테스트');
    expect(writeTypesSource).toContain('제품이슈');
    expect(writeTypesSource).toContain('SAMPLE_RECORD_TYPE_BY_WRITE_TYPE');
    expect(requiredSource).not.toContain('<Field label="유형">');
    expect(requiredSource).toContain('function handleCategoryChange');
    expect(requiredSource).not.toContain('function handleNoteTypeChange');
    expect(requiredSource).not.toContain('function handleBrandChange');
    expect(requiredSource).not.toContain("updateField('brand', found ? found.id : 'main')");
    expect(requiredSource).toContain('<details');
    expect(requiredSource).toContain('메뉴코드 설정');
    expect(requiredSource).toContain("caption={menuCodeValue || '저장 시 자동 코드'}");
    expect(requiredSource).not.toContain("caption={menuCodeValue || '코드 미입력'}");
    expect(requiredSource).not.toContain('placeholder="예: RND-260702-1"');
    expect(requiredSource).toContain('placeholder="자동 생성"');
    expect(requiredSource).toContain('const [dateDraft, setDateDraft]');
    expect(requiredSource).toContain('value={dateDraft}');
    expect(requiredSource).not.toContain('quickDateDraft');
    expect(requiredSource).not.toContain('type="date"');
    expect(requiredSource).not.toContain('placeholder="240821"');
    expect(requiredSource).not.toContain('hint="YYMMDD · YYYYMMDD"');
    expect(requiredSource).not.toContain('STATUS_COLORS');
    expect(requiredSource).toContain('options={STATUSES}');
    expect(requiredSource).not.toContain(
      "caption={form.testContent ? `${form.testContent.length}자` : '필수'}"
    );
    expect(detailSource).toContain('export function NoteDetailFields');
    expect(detailSource).toContain('<CollapsibleCard');
    expect(detailSource).toContain('defaultOpen={false}');
    expect(detailSource).toContain('FORM_FRAME_TITLES.extra');
    expect(detailSource).not.toContain('<TagInput');
    expect(evaluationSource).toContain('export function NoteEvaluationFields');
    expect(evaluationSource).toContain('NOTE_EVALUATION_FIELDS.map');
    expect(evaluationSource).toContain('<NoteRatingPicker');
    expect(evaluationSource).toContain('<TagInput');
    expect(cloneSource).toContain('export function NoteClonePreviousCard');
    expect(cloneSource).toContain('buildPreviousRoundDraft(selected, current)');
    expect(cloneSource).toContain('복제 적용');
    expect(cloneSource).toContain('제목과 차수만');
    expect(photoSource).toContain('export function NotePhotoSection');
    expect(photoSource).toContain('MAX_NOTE_PHOTOS');
    expect(photoSource).toContain('usePhotoResize');
    expect(photoSource).toContain('clipboardImageFiles');
    expect(photoSource).toContain('UPLOAD_MAX_MB.photo');
    expect(photoSource).toContain('checkFileSize(file, UPLOAD_MAX_MB.photo)');
    expect(photoSource).toContain('event.clipboardData');
    expect(photoSource).toContain("document.addEventListener('paste'");
    expect(photoSource).toContain('Ctrl+V 붙여넣기');
    expect(photoSource).toContain('function makePrimary(idx)');
    expect(photoSource).toContain('대표로');
    expect(tempCostSource).toContain('<CollapsibleCard');
    expect(tempCostSource).toContain('defaultOpen={false}');
  });

  test('4개 분류 작성 양식은 같은 틀(기본 정보→내용→평가·결과→추가 기록, 작성 진행·사진)을 쓴다', () => {
    const sampleBody = readFileSync(resolve('app/note/sample/_SampleFormBody.jsx'), 'utf8');
    const sampleBasic = readFileSync(resolve('app/note/sample/_SampleBasicInfoCard.jsx'), 'utf8');
    const sampleDetail = readFileSync(
      resolve('app/note/sample/_SampleDetailRecordCard.jsx'),
      'utf8'
    );
    for (const source of [formSource, sampleBody]) {
      expect(source).toContain('<NoteFormLayout');
      expect(source).toContain('<NoteWriteProgressCard');
    }
    expect(sampleBasic).toContain('FORM_FRAME_TITLES.basic');
    expect(sampleDetail).toContain('FORM_FRAME_TITLES.content');
    expect(sampleDetail).toContain('FORM_FRAME_TITLES.evaluation');
    expect(sampleDetail).toContain('FORM_FRAME_TITLES.extra');
    expect(evaluationSource).toContain('FORM_FRAME_TITLES.evaluation');
    // 저장 항목 이름은 분류별 기존 그대로 — 기존 데이터가 같은 칸에 그대로 보인다
    for (const key of ['description', 'result', 'rating', 'improvements', 'nextAction', 'tags']) {
      expect(sampleDetail).toContain(`onUpdate('${key}'`);
    }
    for (const key of ['tasteEval', 'managerEval', 'tags']) {
      expect(evaluationSource).toContain(`updateField('${key}'`);
    }
    expect(contentSource).toContain("updateField('testContent'");
  });

  test('note field wrapper does not turn segment whitespace clicks into first option clicks', () => {
    expect(fieldSource).toContain('export function Field');
    expect(fieldSource).toContain('<div style={{ display:');
    expect(fieldSource).not.toContain('<label style={{ display:');
    expect(fieldSource).toContain('type="button"');
    expect(fieldSource).toContain('aria-pressed={value === o}');
    expect(fieldSource).toContain('event.stopPropagation()');
    expect(fieldSource).toContain('!disabled && value !== o');
  });

  test('note write page defaults a fresh note to first test round', () => {
    expect(writeTypesSource).toContain("export const DEFAULT_FIRST_TEST_ROUND = '1';");
    expect(writeTypesSource).toContain('function withDefaultFirstTestRound');
    expect(writeTypesSource).toContain(
      "String(value.testRound || '').trim() || DEFAULT_FIRST_TEST_ROUND"
    );
    expect(writePageSource).toContain('withDefaultFirstTestRound({');
  });

  test('optional note sections use closed collapsible cards by default', () => {
    expect(collapsibleSource).toContain('defaultOpen = false');
    expect(collapsibleSource).toContain('open: controlledOpen');
    expect(collapsibleSource).toContain('const controlled = typeof controlledOpen ===');
    expect(collapsibleSource).toContain('aria-expanded={open}');
    expect(collapsibleSource).toContain('gridTemplateRows: open ?');
    expect(collapsibleSource).toContain('color: open ?');
    expect(collapsibleSource).toContain('setOpen(!open)');
  });

  test('note photo upload keeps unsupported files out before resize', () => {
    expect(photoSource).toContain('import { isSupportedImageFile }');
    expect(photoSource).toContain('accept="image/*"');
    expect(photoSource).toContain('allFiles.filter(isSupportedImageFile)');
    expect(photoSource).toContain("showToast('지원하지 않는 이미지 파일은 제외했어요', 'warn')");
    expect(photoSource).toContain('await resize(targets)');
    expect(photoSource).toContain("event.target.value = '';");
    expect(clipboardSource).toContain('item.getAsFile()');
    expect(clipboardSource).toContain('new File([file]');
  });

  test('note write draft state is not consumed or cleared for viewer', () => {
    expect(writePageSource).toContain('if (!roleReady) return;');
    expect(writePageSource).toContain('if (!canEdit) return;');
    expect(writePageSource).toContain('}, [canEdit, roleReady]);');
    expect(writePageSource).toContain('getAllNotesCached');
    expect(writePageSource).toContain('normalizeNoteFormForSave(form, { existingNotes })');
    expect(writePageSource).toContain('if (canEdit) clearDraft(KEYS.NOTE_DRAFT_WRITE);');
    expect(writePageSource).toContain('isDirtyRef.current = false;');
    // 출처가 없을 때의 기본값 — 출처가 있으면 afterWriteDestination이 그 화면으로 보낸다
    expect(writePageSource).toContain("afterWriteDestination('/note')");
    expect(writePageSource).toContain('{canEdit && showDraftBanner && !fromTitle && (');
  });
});
