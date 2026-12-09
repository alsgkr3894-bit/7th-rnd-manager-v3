import { readFileSync } from 'fs';
import { resolve } from 'path';

const pageSource = readFileSync(resolve('app/note/sample/page.jsx'), 'utf8');
const legacyWritePageSource = readFileSync(resolve('app/note/sample/write/page.jsx'), 'utf8');
// page.jsx는 조립만 담당하도록 분리됐다 — 기존 검증 의도(문자열 포함 여부)는 그대로 유지하기
// 위해 분리된 구현 파일(useNoteWriteController 등)까지 합쳐서 검사한다.
const noteWritePageSource = [
  'app/note/write/page.jsx',
  'app/note/write/useNoteWriteController.js',
  'app/note/write/useNoteWriteSourceLoad.js',
  'app/note/write/useNoteWriteDraftAutosave.js',
  'app/note/write/_NoteWriteBanners.jsx',
]
  .map(p => readFileSync(resolve(p), 'utf8'))
  .join('\n');
const detailPageSource = readFileSync(resolve('app/note/sample/[id]/page.jsx'), 'utf8');
const actionsSource = readFileSync(resolve('app/note/sample/_SamplePageActions.jsx'), 'utf8');
const filtersSource = readFileSync(resolve('app/note/sample/_SampleFilterControls.jsx'), 'utf8');
const categoryFilterSource = readFileSync(
  resolve('app/note/sample/_SampleCategoryFilter.jsx'),
  'utf8'
);
const ratingViewSource = readFileSync(
  resolve('app/note/sample/_SampleRatingViewControls.jsx'),
  'utf8'
);
const chipOptionGroupSource = readFileSync(
  resolve('app/note/sample/_SampleChipOptionGroup.jsx'),
  'utf8'
);
const ratingFilterGroupSource = readFileSync(
  resolve('app/note/sample/_SampleRatingFilterGroup.jsx'),
  'utf8'
);
const searchFieldSource = readFileSync(resolve('app/note/sample/_SampleSearchField.jsx'), 'utf8');
const basicInfoSource = readFileSync(resolve('app/note/sample/_SampleBasicInfoCard.jsx'), 'utf8');
const calendarSource = readFileSync(resolve('app/note/sample/_SampleCalendarView.jsx'), 'utf8');
const compareBarSource = readFileSync(resolve('app/note/sample/_SampleCompareBar.jsx'), 'utf8');
const pageDialogsSource = readFileSync(resolve('app/note/sample/_SamplePageDialogs.jsx'), 'utf8');
const recordsSource = readFileSync(resolve('app/note/sample/_SampleRecordsView.jsx'), 'utf8');
const loadingGridSource = readFileSync(resolve('app/note/sample/_SampleLoadingGrid.jsx'), 'utf8');
const emptyStateSource = readFileSync(resolve('app/note/sample/_SampleEmptyState.jsx'), 'utf8');
const gridViewSource = readFileSync(resolve('app/note/sample/_SampleGridView.jsx'), 'utf8');
const listViewSource = readFileSync(resolve('app/note/sample/_SampleListView.jsx'), 'utf8');
const sampleCardSource = readFileSync(resolve('components/note/SampleCard.jsx'), 'utf8');
const sampleCardBodySource = readFileSync(
  resolve('components/note/sample-card/SampleCardBody.jsx'),
  'utf8'
);
const sampleCardMediaSource = readFileSync(
  resolve('components/note/sample-card/SampleCardMedia.jsx'),
  'utf8'
);
const sampleCardSelectionSource = readFileSync(
  resolve('components/note/sample-card/SampleCardSelectionOverlay.jsx'),
  'utf8'
);
const sampleCardHeaderSource = readFileSync(
  resolve('components/note/sample-card/SampleCardHeader.jsx'),
  'utf8'
);
const sampleRatingStarsSource = readFileSync(
  resolve('components/note/sample-card/SampleRatingStars.jsx'),
  'utf8'
);
const sampleCardMetaSource = readFileSync(
  resolve('components/note/sample-card/SampleCardMeta.jsx'),
  'utf8'
);
const sampleCardTagsSource = readFileSync(
  resolve('components/note/sample-card/SampleCardTags.jsx'),
  'utf8'
);
const sampleCardActionsSource = readFileSync(
  resolve('components/note/sample-card/SampleCardActions.jsx'),
  'utf8'
);
const sampleListRowSource = readFileSync(resolve('components/note/SampleListRow.jsx'), 'utf8');
const sampleDetailModalSource = readFileSync(
  resolve('app/note/sample/_SampleDetailModal.jsx'),
  'utf8'
);
const sampleDetailHeaderSource = readFileSync(
  resolve('app/note/sample/detail-modal/SampleDetailHeader.jsx'),
  'utf8'
);
const sampleCardUtilsSource = readFileSync(
  resolve('components/note/sample-card/sampleCardUtils.js'),
  'utf8'
);
const controllerSource = readFileSync(
  resolve('app/note/sample/useSamplePageController.js'),
  'utf8'
);
const controllerPropsSource = readFileSync(
  resolve('app/note/sample/samplePageControllerProps.js'),
  'utf8'
);
const controllerTopPropsSource = readFileSync(
  resolve('app/note/sample/samplePageControllerTopProps.js'),
  'utf8'
);
const controllerViewPropsSource = readFileSync(
  resolve('app/note/sample/samplePageControllerViewProps.js'),
  'utf8'
);
const controllerFilterPropsSource = readFileSync(
  resolve('app/note/sample/samplePageControllerFilterProps.js'),
  'utf8'
);
const controllerCalendarPropsSource = readFileSync(
  resolve('app/note/sample/samplePageControllerCalendarProps.js'),
  'utf8'
);
const controllerRecordsPropsSource = readFileSync(
  resolve('app/note/sample/samplePageControllerRecordsProps.js'),
  'utf8'
);
const controllerDialogPropsSource = readFileSync(
  resolve('app/note/sample/samplePageControllerDialogProps.js'),
  'utf8'
);
const stateHookSource = readFileSync(resolve('app/note/sample/useSamplePageState.js'), 'utf8');
const filterStateHookSource = readFileSync(
  resolve('app/note/sample/useSamplePageFilterState.js'),
  'utf8'
);
const filterStateUtilsSource = readFileSync(
  resolve('app/note/sample/samplePageFilterStateUtils.js'),
  'utf8'
);
const stateUtilsSource = readFileSync(resolve('app/note/sample/samplePageStateUtils.js'), 'utf8');
const actionsHookSource = readFileSync(
  resolve('app/note/sample/useSampleRecordActions.js'),
  'utf8'
);
const batchHookSource = readFileSync(resolve('hooks/useSampleBatchMode.js'), 'utf8');

describe('sample page structure', () => {
  test('sample page delegates major rendering sections to focused components', () => {
    expect(pageSource).toContain("import { SamplePageActions } from './_SamplePageActions'");
    expect(pageSource).toContain("import { SampleFilterControls } from './_SampleFilterControls'");
    expect(pageSource).toContain("import { SampleCalendarView } from './_SampleCalendarView'");
    expect(pageSource).toContain("import { SampleCompareBar } from './_SampleCompareBar'");
    expect(pageSource).toContain("import { SamplePageDialogs } from './_SamplePageDialogs'");
    expect(pageSource).toContain("import { SampleRecordsView } from './_SampleRecordsView'");
    expect(pageSource).toContain(
      "import { useSamplePageController } from './useSamplePageController'"
    );
    expect(pageSource).toContain('<SamplePageActions');
    expect(pageSource).toContain('<SampleFilterControls');
    expect(pageSource).toContain('<SampleCalendarView');
    expect(pageSource).toContain('<SampleCompareBar');
    expect(pageSource).toContain('<SamplePageDialogs');
    expect(pageSource).toContain('<SampleRecordsView');
    expect(pageSource).toContain('useSamplePageController()');
    expect(pageSource).toContain('actions={<SamplePageActions {...actionsProps} />}');
    expect(pageSource).toContain('<SampleFilterControls {...filterProps} />');
    expect(pageSource).toContain('<SampleRecordsView {...recordsProps} />');
    expect(pageSource).toContain('<SamplePageDialogs {...dialogsProps} />');
    expect(pageSource).not.toContain('downloadCsv');
    expect(pageSource).not.toContain('printCurrentPageWithDownloadDate');
    expect(pageSource).not.toContain('useRouter');
    expect(pageSource).not.toContain('useSearchParams');
    expect(pageSource).not.toContain('usePathname');
    expect(pageSource).not.toContain('useSamplePageState({ searchParams, pathname })');
    expect(pageSource).not.toContain('useSampleRecordActions({');
    expect(pageSource).not.toContain('useSampleBatchMode');
    expect(pageSource).not.toContain('useSampleCompareMode');
    expect(pageSource).not.toContain('useConfirmDialog');
    expect(pageSource).not.toContain('SAMPLE_CATEGORIES');
    expect(pageSource).not.toContain('SAMPLE_SORT_OPTIONS');
    expect(pageSource).not.toContain('<ConfirmDialog');
    expect(pageSource).not.toContain('<CompareModal');
    expect(pageSource).not.toContain('<SampleDetailModal');
    expect(pageSource).not.toContain("position: 'fixed'");
    expect(pageSource).not.toContain('SampleCardSkeleton');
    expect(pageSource).not.toContain('<SampleCard');
    expect(pageSource).not.toContain('<SampleListRow');
    expect(pageSource).not.toContain('className="sample-filter-row"');
    expect(pageSource).not.toContain('className="cal-grid"');
    expect(pageSource).not.toContain('첫 샘플 작성하기');
    expect(pageSource).not.toContain('엑셀로 내보내기');
    expect(pageSource).not.toContain('getAllSamples');
    expect(pageSource).not.toContain('useDBLoad');
    expect(pageSource).not.toContain('useVisibilityRefresh');
    expect(pageSource).not.toContain('useSearchHistory');
    expect(pageSource).not.toContain('sampleNamesText');
    expect(pageSource).not.toContain('buildCalendarDays');
    expect(pageSource).not.toContain('addSample');
    expect(pageSource).not.toContain('updateSample');
    expect(pageSource).not.toContain('deleteSample');
    expect(pageSource).not.toContain('initDB');
  });

  test('extracted components own their sample page rendering responsibilities', () => {
    expect(actionsSource).toContain('export function SamplePageActions');
    expect(actionsSource).toContain('downloadCsv');
    expect(actionsSource).toContain('SAMPLE_RECORD_FILE_LABEL');
    expect(actionsSource).toContain('SAMPLE_RECORD_REPORT_TITLE');
    expect(actionsSource).toContain('buildSampleRecordsReportHtml');
    expect(actionsSource).toContain('PDF 출력');
    expect(actionsSource).toContain('엑셀로 내보내기');
    expect(filtersSource).toContain('export function SampleFilterControls');
    expect(filtersSource).toContain('<SampleCategoryFilter');
    expect(filtersSource).toContain('<SampleRatingViewControls');
    expect(filtersSource).toContain('<SampleSearchField');
    expect(filtersSource).not.toContain('className="sample-filter-row"');
    expect(filtersSource).not.toContain('제목, 식자재 묶음, 기록 구분, 내용, 태그 검색');
    expect(categoryFilterSource).toContain('export function SampleCategoryFilter');
    expect(categoryFilterSource).toContain(
      "className={'chip' + (catFilter === key ? ' active' : '')}"
    );
    expect(ratingViewSource).toContain('export function SampleRatingViewControls');
    expect(ratingViewSource).toContain('className="sample-filter-row"');
    expect(ratingViewSource).toContain('<SampleRatingFilterGroup');
    expect(ratingViewSource).toContain('<SampleChipOptionGroup');
    expect(ratingViewSource).toContain('const VIEW_OPTIONS = [');
    expect(ratingViewSource).not.toContain('const RATING_FILTERS = [');
    expect(chipOptionGroupSource).toContain('export function SampleChipOptionButtons');
    expect(chipOptionGroupSource).toContain('export function SampleChipOptionGroup');
    expect(chipOptionGroupSource).toContain(
      "className={'chip' + (activeValue === value ? ' active' : '')}"
    );
    expect(ratingFilterGroupSource).toContain('export function SampleRatingFilterGroup');
    expect(ratingFilterGroupSource).toContain('const RATING_FILTERS = [');
    expect(ratingFilterGroupSource).toContain('className="sample-rating-row"');
    expect(ratingFilterGroupSource).toContain('className="sample-rating-dist"');
    expect(searchFieldSource).toContain('export function SampleSearchField');
    expect(searchFieldSource).toContain('제목, 식자재 묶음, 기록 구분, 내용, 태그 검색');
    expect(searchFieldSource).toContain('<Icon.search');
    expect(calendarSource).toContain('export function SampleCalendarView');
    expect(calendarSource).toContain('className="cal-grid"');
    expect(calendarSource).toContain('RATING_COLOR');
    expect(compareBarSource).toContain('export function SampleCompareBar');
    expect(compareBarSource).toContain("position: 'fixed'");
    expect(compareBarSource).toContain('개 비교하기');
    expect(pageDialogsSource).toContain('export function SamplePageDialogs');
    expect(pageDialogsSource).toContain('<SampleDetailModal');
    expect(pageDialogsSource).toContain('<CompareModal');
    expect(pageDialogsSource).toContain('<ConfirmDialog');
    expect(pageDialogsSource).toContain('샘플 ${selectedCount}개를 삭제할까요?');
    expect(recordsSource).toContain('export function SampleRecordsView');
    expect(recordsSource).toContain("from '@/hooks/usePagination'");
    expect(recordsSource).toContain("from '@/components/ui/Pagination'");
    expect(recordsSource).toContain('const SAMPLE_PAGE_SIZE = 24');
    expect(recordsSource).toContain(
      'const { page, goTo, totalPages, paged, total } = usePagination'
    );
    expect(recordsSource).toContain('rows={paged}');
    expect(recordsSource).toContain('<Pagination');
    expect(recordsSource).toContain('<SampleLoadingGrid');
    expect(recordsSource).toContain('<SampleEmptyState');
    expect(recordsSource).toContain('<SampleGridView');
    expect(recordsSource).toContain('<SampleListView');
    expect(recordsSource).not.toContain('SampleCardSkeleton');
    expect(recordsSource).not.toContain('<SampleCard');
    expect(recordsSource).not.toContain('<SampleListRow');
    expect(recordsSource).not.toContain('첫 샘플 작성하기');
    expect(recordsSource).not.toContain('className="data-table"');
    expect(loadingGridSource).toContain('export function SampleLoadingGrid');
    expect(loadingGridSource).toContain('SampleCardSkeleton');
    expect(emptyStateSource).toContain('export function SampleEmptyState');
    expect(emptyStateSource).toContain('첫 샘플 작성하기');
    expect(emptyStateSource).toContain('SAMPLE_RECORD_LABEL');
    expect(gridViewSource).toContain('export function SampleGridView');
    expect(gridViewSource).toContain('buildSampleIngredientGroups');
    // 그룹 헤더 건수는 현재 페이지가 아니라 전체 filtered 집합(countsOf) 기준으로 계산한다.
    expect(gridViewSource).toContain('countsOf(group.name)');
    expect(gridViewSource).toContain('샘플테스트');
    expect(gridViewSource).toContain('<SampleCard');
    expect(gridViewSource).toContain('animDelay={Math.min(index, 8) * 40}');
    expect(listViewSource).toContain('export function SampleListView');
    expect(listViewSource).toContain('buildSampleIngredientGroups');
    expect(listViewSource).toContain('countsOf(group.name)');
    expect(listViewSource).toContain('샘플테스트');
    expect(listViewSource).toContain('<SampleListRow');
    expect(listViewSource).toContain('className="data-table"');
    expect(sampleCardSource).toContain('export const SampleCard');
    expect(sampleCardSource).toContain('buildSampleCardViewModel');
    expect(sampleCardSource).toContain('<SampleCardSelectionOverlay');
    expect(sampleCardSource).toContain('<SampleCardMedia');
    expect(sampleCardSource).toContain('photos={model.photos}');
    expect(sampleCardSource).toContain('<SampleCardBody');
    expect(sampleCardSource).not.toContain('function asText');
    expect(sampleCardSource).not.toContain('className="inline-stars"');
    expect(sampleCardSource).not.toContain('batch-checkbox-wrap');
    expect(sampleCardBodySource).toContain('export function SampleCardBody');
    expect(sampleCardBodySource).toContain('<SampleCardHeader');
    expect(sampleCardBodySource).toContain('<SampleCardMeta');
    expect(sampleCardBodySource).toContain('<SampleCardTags');
    expect(sampleCardBodySource).toContain('<SampleCardActions');
    expect(sampleCardMediaSource).toContain('export function SampleCardMedia');
    expect(sampleCardMediaSource).toContain(
      "import { PhotoCarousel } from '@/components/note/PhotoCarousel'"
    );
    expect(sampleCardMediaSource).toContain('<PhotoCarousel');
    expect(sampleCardMediaSource).toContain('photosCount > 1');
    expect(sampleCardMediaSource).toContain('height={230}');
    expect(sampleCardSelectionSource).toContain('export function SampleCardSelectionOverlay');
    expect(sampleCardSelectionSource).toContain('batch-checkbox-wrap');
    expect(sampleCardSelectionSource).toContain('CompareSelectionBadge');
    expect(sampleCardHeaderSource).toContain('export function SampleCardHeader');
    expect(sampleCardHeaderSource).toContain('<SampleRatingStars');
    expect(sampleRatingStarsSource).toContain('export function SampleRatingStars');
    expect(sampleRatingStarsSource).toContain('className="inline-stars"');
    expect(sampleCardMetaSource).toContain('export function SampleCardMeta');
    expect(sampleCardMetaSource).toContain('recordType');
    expect(sampleCardMetaSource).toContain('ingredientGroupName');
    // 단가 포맷(원/별도)은 공통 formatSamplePrice로 이동 — 여기선 사전 포맷된 price를 표시만 한다.
    expect(sampleCardMetaSource).toContain('price');
    expect(sampleCardMetaSource).toContain('roundLabel');
    expect(sampleCardMetaSource).toContain('isChained');
    expect(sampleCardTagsSource).toContain('export function SampleCardTags');
    expect(sampleCardTagsSource).toContain('tags.slice(0, 4)');
    expect(sampleCardActionsSource).toContain('export function SampleCardActions');
    expect(sampleCardActionsSource).toContain('onNextRound');
    expect(sampleCardActionsSource).toContain('다음 차수');
    expect(sampleCardActionsSource).toContain('event.stopPropagation()');
    expect(sampleCardUtilsSource).toContain('export function buildSampleCardViewModel');
    expect(sampleCardUtilsSource).toContain('sampleIngredientGroupName(rec)');
    expect(sampleCardUtilsSource).toContain('sampleNamesText(rec)');
    expect(sampleCardUtilsSource).toContain('formatTestRound(rec.testRound)');
    expect(sampleCardUtilsSource).toContain('isChained: rec.parentId != null');
    expect(basicInfoSource).toContain('SAMPLE_RECORD_TYPE_OPTIONS');
    expect(basicInfoSource).toContain('기록 구분');
    expect(basicInfoSource).toContain('식자재 묶음');
    expect(basicInfoSource).toContain('테스트 차수');
    expect(basicInfoSource).toContain("onUpdate('testRound'");
    expect(sampleListRowSource).toContain('formatTestRound(rec.testRound)');
    expect(sampleListRowSource).toContain('차수 연결');
    expect(sampleListRowSource).toContain('onNextRound');
    expect(sampleDetailHeaderSource).toContain('onNextRound');
    expect(sampleDetailHeaderSource).toContain('다음 차수');
    expect(sampleDetailHeaderSource).toContain('model.roundLabel');
    expect(sampleDetailHeaderSource).toContain('model.isChained');
  });

  test('sample export filenames use the shared record label', () => {
    expect(actionsSource).toContain('`${SAMPLE_RECORD_FILE_LABEL}.csv`');
    expect(actionsSource).toContain('sampleIngredientGroupName(sample)');
    expect(actionsSource).toContain("'기록 구분'");
    expect(actionsSource).toContain("'식자재 묶음'");
    expect(detailPageSource).toContain('SAMPLE_RECORD_FILE_LABEL');
    expect(detailPageSource).toContain('`${SAMPLE_RECORD_FILE_LABEL}_상세_${sampleId ||');
    expect(detailPageSource).toContain('printCurrentPageWithDownloadDate');
  });

  test('sample hooks own page data state and record mutations', () => {
    expect(controllerSource).toContain('export function useSamplePageController');
    expect(controllerSource).toContain('useRouter()');
    expect(controllerSource).toContain('useSearchParams()');
    expect(controllerSource).toContain('usePathname()');
    expect(controllerSource).toContain('useSamplePageState({ searchParams, pathname })');
    expect(controllerSource).toContain('useSampleBatchMode(');
    expect(controllerSource).toContain('useConfirmDialog()');
    expect(controllerSource).toContain('useSampleRecordActions({');
    expect(controllerSource).toContain('useSampleCompareMode(samples)');
    expect(controllerSource).toContain(
      "import { buildSamplePageControllerProps } from './samplePageControllerProps'"
    );
    expect(controllerSource).toContain('return buildSamplePageControllerProps({');
    expect(controllerSource).not.toContain('loadErrorProps');
    expect(controllerSource).not.toContain("router.push('/note/sample/write')");
    expect(controllerPropsSource).toContain('export function buildSamplePageControllerProps');
    expect(controllerPropsSource).toContain("import { setSampleFrom } from '@/lib/note/keys'");
    expect(controllerPropsSource).toContain('loadErrorProps');
    expect(controllerPropsSource).toContain('actionsProps');
    expect(controllerPropsSource).toContain('filterProps');
    expect(controllerPropsSource).toContain('recordsProps');
    expect(controllerPropsSource).toContain('dialogsProps');
    expect(controllerPropsSource).toContain("from './samplePageControllerTopProps'");
    expect(controllerPropsSource).toContain("from './samplePageControllerViewProps'");
    expect(controllerPropsSource).toContain("from './samplePageControllerDialogProps'");
    expect(controllerPropsSource).toContain('buildSampleActionsProps(context)');
    expect(controllerPropsSource).toContain('buildSampleFilterProps(context)');
    expect(controllerPropsSource).toContain('buildSampleDialogsProps(context)');
    expect(controllerPropsSource).toContain("router.push('/note/write?type=sample&from=sample')");
    expect(controllerPropsSource).toContain('if (!canEdit) return');
    expect(controllerPropsSource).toContain('if (!canEdit || sample?.id == null) return');
    expect(controllerPropsSource).toContain('router.push(`/note/sample/${sample.id}`)');
    expect(controllerPropsSource).toContain('setSampleFrom(sample.id)');
    expect(controllerPropsSource).toContain('openSampleNextRound');
    expect(controllerPropsSource).not.toContain("from '@/lib/sample/constants'");
    expect(controllerPropsSource).not.toContain("from './samplePageStateUtils'");
    expect(controllerTopPropsSource).toContain('export function buildSampleLoadErrorProps');
    expect(controllerTopPropsSource).toContain('export function buildSampleHeaderProps');
    expect(controllerTopPropsSource).toContain('export function buildSampleActionsProps');
    expect(controllerTopPropsSource).toContain('if (canEdit) batch.setBatchMode(true)');
    expect(controllerViewPropsSource).toContain(
      "export { buildSampleFilterProps } from './samplePageControllerFilterProps'"
    );
    expect(controllerViewPropsSource).toContain(
      "export { buildSampleCalendarProps } from './samplePageControllerCalendarProps'"
    );
    expect(controllerViewPropsSource).toContain(
      "export { buildSampleRecordsProps } from './samplePageControllerRecordsProps'"
    );
    expect(controllerViewPropsSource).not.toContain("from '@/lib/sample/constants'");
    expect(controllerViewPropsSource).not.toContain("from './samplePageStateUtils'");
    expect(controllerViewPropsSource).not.toContain('onSearchBlur: closeSearchHistorySoon');
    expect(controllerFilterPropsSource).toContain('export function buildSampleFilterProps');
    expect(controllerFilterPropsSource).toContain("from '@/lib/sample/constants'");
    expect(controllerFilterPropsSource).toContain("from './samplePageStateUtils'");
    expect(controllerFilterPropsSource).toContain('onSearchBlur: closeSearchHistorySoon');
    expect(controllerCalendarPropsSource).toContain('export function buildSampleCalendarProps');
    expect(controllerCalendarPropsSource).toContain('onOpenSample: setDetailRec');
    expect(controllerRecordsPropsSource).toContain('export function buildSampleRecordsProps');
    expect(controllerRecordsPropsSource).toContain('if (canEdit) openWrite()');
    expect(controllerRecordsPropsSource).toContain('onNextRoundSample');
    expect(controllerDialogPropsSource).toContain('export function buildSampleCompareBarProps');
    expect(controllerDialogPropsSource).toContain('export function buildSampleDialogsProps');
    expect(controllerDialogPropsSource).toContain('onNextRoundDetail');
    expect(controllerDialogPropsSource).toContain(
      'onDeleteDetail: () => canEdit && detailRec && recordActions.handleDelete(detailRec)'
    );
    expect(stateHookSource).toContain('export function useSamplePageState');
    expect(stateHookSource).toContain('export { SAMPLE_SORT_OPTIONS }');
    expect(stateHookSource).toContain('useSamplePageFilterState({ searchParams, pathname })');
    expect(stateHookSource).toContain('getAllSamples');
    expect(stateHookSource).toContain('useDBLoad(() => getAllSamples())');
    expect(stateHookSource).toContain('useVisibilityRefresh(reload)');
    expect(stateHookSource).toContain('filterSortSamples(samples');
    expect(stateHookSource).toContain('buildSampleCategoryCounts(samples)');
    expect(stateHookSource).toContain('buildSampleRatingDist(samples)');
    expect(stateHookSource).toContain('buildSampleCalendarDays(calMonth)');
    // 캘린더도 활성 필터를 반영해야 하므로 filtered 기준으로 빌드한다.
    expect(stateHookSource).toContain('buildSamplesByDate(filtered)');
    expect(stateHookSource).not.toContain('sampleNamesText(sample)');
    expect(stateHookSource).not.toContain('buildCalendarDays(calMonth, CALENDAR_CELLS)');
    expect(stateHookSource).not.toContain('useSearchHistory(KEYS.SAMPLE_SEARCH_HISTORY)');
    expect(stateHookSource).not.toContain('setLS(KEYS.SAMPLE_SORT, key)');
    expect(stateHookSource).not.toContain('setLS(KEYS.SAMPLE_VIEW, mode)');
    expect(filterStateHookSource).toContain('export function useSamplePageFilterState');
    expect(filterStateHookSource).toContain('useSearchHistory(KEYS.SAMPLE_SEARCH_HISTORY)');
    expect(filterStateHookSource).toContain("from './samplePageFilterStateUtils'");
    expect(filterStateHookSource).toContain('window.history.replaceState');
    expect(filterStateHookSource).toContain(
      'buildSampleFilterPath({ pathname, catFilter, ratingMin })'
    );
    expect(filterStateHookSource).toContain('persistSampleSortBy(key)');
    expect(filterStateHookSource).toContain('persistSampleViewMode(mode)');
    expect(filterStateHookSource).toContain('closeSearchHistorySoon');
    expect(filterStateHookSource).toContain('selectSearchHistory');
    expect(filterStateHookSource).not.toContain('new URLSearchParams');
    expect(filterStateHookSource).not.toContain('setLS(KEYS.SAMPLE_SORT, key)');
    expect(filterStateHookSource).not.toContain('setLS(KEYS.SAMPLE_VIEW, mode)');
    expect(filterStateUtilsSource).toContain('export function buildSampleFilterPath');
    expect(filterStateUtilsSource).toContain('export function readSampleRatingMin');
    expect(filterStateUtilsSource).toContain('setLS(KEYS.SAMPLE_SORT, key)');
    expect(filterStateUtilsSource).toContain('setLS(KEYS.SAMPLE_VIEW, mode)');
    expect(filterStateHookSource).not.toContain('getAllSamples');
    expect(filterStateHookSource).not.toContain('filterSortSamples(samples');
    expect(stateUtilsSource).toContain('export function filterSortSamples');
    expect(stateUtilsSource).toContain('export function buildSampleCategoryCounts');
    expect(stateUtilsSource).toContain('export function buildSampleRatingDist');
    expect(stateUtilsSource).toContain('export function buildSampleCalendarDays');
    expect(stateUtilsSource).toContain('export function buildSamplesByDate');
    expect(stateUtilsSource).toContain('export const SAMPLE_SORT_OPTIONS');
    expect(stateUtilsSource).toContain('sampleNamesText(sample)');
    expect(stateUtilsSource).toContain("(sample.testRound || '').toLowerCase().includes(query)");
    expect(stateUtilsSource).toContain('buildCalendarDays(calMonth, CALENDAR_CELLS)');
    expect(actionsHookSource).toContain('export function useSampleRecordActions');
    expect(actionsHookSource).toContain('await deleteSample(sample.id)');
    expect(actionsHookSource).toContain('await addSample({ ...sample');
    expect(actionsHookSource).toContain('parentId: null');
    expect(actionsHookSource).toContain('await updateSample(sampleId');
    expect(actionsHookSource).toContain('await initDB()');
    expect(actionsHookSource).toContain("showToast('샘플을 복사했어요', 'ok')");
  });

  test('sample write controls follow current role state', () => {
    expect(controllerSource).toContain("from '@/hooks/useCurrentRole'");
    expect(controllerSource).toContain('const canEdit = roleReady && isAdmin');
    expect(controllerSource).toContain('useSampleBatchMode(');
    expect(controllerSource).toContain('canEdit');
    expect(controllerPropsSource).toContain('canEdit = false');
    expect(controllerTopPropsSource).toContain('canEdit = false');
    expect(controllerRecordsPropsSource).toContain('canEdit = false');
    expect(controllerDialogPropsSource).toContain('canEdit = false');
    expect(batchHookSource).toContain('canEdit = false');
    expect(batchHookSource).toContain('if (!canEdit)');
    expect(actionsHookSource).toContain('canEdit = false');
    expect(actionsHookSource).toContain('if (!canEdit) return');
    expect(actionsSource).toContain('canEdit = false');
    expect(actionsSource).toContain('disabled={!canEdit}');
    expect(recordsSource).toContain('canEdit = false');
    expect(gridViewSource).toContain('canEdit = false');
    expect(listViewSource).toContain('canEdit = false');
    expect(sampleCardSource).toContain('canEdit = false');
    expect(sampleCardBodySource).toContain('canEdit={canEdit}');
    expect(sampleCardHeaderSource).toContain('canEdit = false');
    expect(sampleRatingStarsSource).toContain('disabled={!canEdit}');
    expect(sampleCardActionsSource).toContain('disabled={!canEdit}');
    expect(sampleListRowSource).toContain('disabled={!canEdit}');
    expect(pageDialogsSource).toContain('canEdit = false');
    expect(sampleDetailModalSource).toContain('canEdit = false');
    expect(sampleDetailHeaderSource).toContain('disabled={!canEdit}');
    expect(legacyWritePageSource).toContain(
      "router.replace('/note/write?type=sample&from=sample')"
    );
    expect(noteWritePageSource).toContain('consumeSampleFrom');
    expect(noteWritePageSource).toContain('buildNextSampleRoundDraft');
    expect(noteWritePageSource).toContain('getSampleById');
    expect(noteWritePageSource).toContain('const fromSampleId = Number(consumeSampleFrom())');
    expect(noteWritePageSource).toContain('const sampleDraft = consumeSampleFromNote()');
    expect(
      noteWritePageSource.indexOf('const fromSampleId = Number(consumeSampleFrom())')
    ).toBeLessThan(noteWritePageSource.indexOf('const sampleDraft = consumeSampleFromNote()'));
    expect(noteWritePageSource.indexOf('getSampleById(fromSampleId)')).toBeLessThan(
      noteWritePageSource.indexOf('const sampleDraft = consumeSampleFromNote()')
    );
    expect(noteWritePageSource).toContain("from '@/hooks/useCurrentRole'");
    expect(noteWritePageSource).toContain('if (!roleReady) return');
    expect(noteWritePageSource).toContain('}, [canEdit, roleReady]);');
    expect(noteWritePageSource).toContain('if (!canEdit) return');
    // 저장/취소 버튼은 StickySaveBar(스크롤 고정)로 이동 — canEdit는 canSave prop으로 전달된다.
    expect(noteWritePageSource).toContain('saving={saving}');
    expect(noteWritePageSource).toContain('canSave={canEdit}');
    expect(noteWritePageSource).toContain('readOnly={!canEdit}');
    expect(detailPageSource).toContain("from '@/hooks/useCurrentRole'");
    expect(detailPageSource).toContain('if (!canEdit) return');
    // 저장/취소 버튼은 StickySaveBar(스크롤 고정)로 이동 — canEdit는 canSave prop으로 전달된다.
    expect(detailPageSource).toContain('saving={saving}');
    expect(detailPageSource).toContain('canSave={canEdit}');
    expect(detailPageSource).toContain('readOnly={!canEdit}');
  });
});
