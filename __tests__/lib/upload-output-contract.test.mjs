import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';

// 점검 7단계 4번: 업로드·출력·오류 화면이 같은 약속을 지키는지 고정한다.
const read = file => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const grep = pattern =>
  execFileSync('git', ['grep', '-lE', '--untracked', pattern, '--', 'app', 'components', 'hooks', 'lib'], { encoding: 'utf8' }) // prettier-ignore
    .split('\n')
    .filter(Boolean)
    .sort();

/** 파일을 고르는 화면 → 크기·형식을 검사하는 곳 */
const FILE_INPUTS = {
  'app/archive/documents/page.jsx': 'lib/archive/document-store.js',
  'app/ingredient/manage/IngredientPhotoSection.jsx':
    'app/ingredient/manage/useIngredientFormController.js',
  'app/note/_NotePhotoSection.jsx': 'app/note/_NotePhotoSection.jsx',
  'app/note/promo/_PromoFileSection.jsx': 'lib/note/promo-records.js',
  'app/note/sample/_SamplePhotoCard.jsx': 'app/note/sample/_SampleFormBody.jsx',
  'app/settings/backup/panels/BackupFileCheckButton.jsx': 'lib/backup/read-file.js',
  'app/settings/brands/page.jsx': 'app/settings/brands/useBrandActions.jsx',
  'app/settings/restore/page.jsx': 'hooks/useRestoreFile.js',
  'components/cost/menu-price/MenuPriceUploadCard.jsx':
    'components/cost/menu-price/MenuPriceUploadCard.jsx',
  'components/menu-master/MenuMasterPhotoField.jsx':
    'components/menu-master/MenuMasterPhotoField.jsx',
  'components/ui/UploadDropzone.jsx': 'components/ui/UploadDropzone.jsx',
};

describe('업로드 약속', () => {
  test('파일 선택 입력은 모두 목록에 있다 — 새로 만들면 검사하는 곳을 함께 적는다', () => {
    expect(grep('type="file"')).toEqual(Object.keys(FILE_INPUTS).sort());
  });

  test.each(Object.entries(FILE_INPUTS))('%s 의 파일은 크기를 검사한다', (_input, guard) => {
    expect(read(guard)).toMatch(/checkFileSize\(|imageFileError\(/);
  });

  test('백업 파일 확인 단추는 공통 백업 읽기를 거친다', () => {
    expect(read('app/settings/backup/useBackupFileCheck.js')).toContain('backup/read-file');
  });
});

describe('출력·오류 약속', () => {
  test('인쇄 창은 공통 함수로만 연다(팝업 차단 안내 포함)', () => {
    expect(grep('window\\.open\\(')).toEqual(['lib/print/window-print.js']);
  });

  test('보고서 화면의 엑셀·PDF 생성 실패는 공통 껍데기가 알린다', () => {
    const shell = read('components/report/ReportBuilderShell.jsx');
    expect(shell).toContain('await Promise.resolve(handleExcelExport())');
    expect(shell).toContain('보고서 생성 실패');
  });
});
