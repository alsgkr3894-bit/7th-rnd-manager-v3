/**
 * lib/report/print.js — 보고서 PDF/인쇄 출력 헬퍼
 *
 * 브라우저 print dialog를 사용하되, 앱 전체가 아니라 전달받은 report-paper만
 * 임시 print root로 복제해 출력한다.
 */

import { getActiveBrand } from '@/lib/active-brand';
import { pad } from '@/lib/format';
import { asDisplayText } from '@/lib/ui/prop-guards';

const PRINT_ROOT_ID = '__report-print-root';
const CLEANUP_DELAY_MS = 5000;

function compactTitlePart(value) {
  return asDisplayText(value)
    .replace(/[\\/:*?"<>|]/g, '')
    .trim()
    .replace(/\s+/g, ' ');
}

function formatPeriodForTitle(period) {
  const raw = asDisplayText(period).trim();
  if (!raw) return '';
  return raw.replace(
    /(\d{4})년\s*(\d{1,2})월/,
    (_, year, month) => `${year}년${String(month).padStart(2, '0')}월`
  );
}

function asPlainObject(value) {
  return value && typeof value === 'object' ? value : {};
}

function asValidDate(value) {
  return value instanceof Date && Number.isFinite(value.getTime()) ? value : new Date();
}

function getCleanupDelayMs(value) {
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : CLEANUP_DELAY_MS;
}

function getPrintableElements(elements) {
  const list =
    elements &&
    (typeof elements[Symbol.iterator] === 'function' || typeof elements.length === 'number')
      ? elements
      : [elements];
  return Array.from(list || []).filter(item => item && typeof item.cloneNode === 'function');
}

export function makeReportPrintTitle(reportMeta = {}, options = {}) {
  const safeReportMeta = asPlainObject(reportMeta);
  const safeOptions = asPlainObject(options);
  const now = asValidDate(safeOptions.now);
  const activeBrand = getActiveBrand();
  const brandName = compactTitlePart(safeOptions.brandName || activeBrand?.name);
  const dateStr = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
  const rawPeriod = asDisplayText(safeReportMeta.period).trim();
  const periodPart = compactTitlePart(formatPeriodForTitle(rawPeriod));
  const nameWithoutPeriod = (asDisplayText(safeReportMeta.name) || '보고서')
    .replace(rawPeriod, '')
    .replace(/\s*\(\s*\)/g, '')
    .trim();
  const namePart = compactTitlePart(nameWithoutPeriod) || '보고서';
  const middle = [periodPart, namePart].filter(Boolean).join(' ');

  return [brandName, middle, dateStr].filter(Boolean).join('_');
}

export function printReportElements(elements, reportMeta = {}, options = {}) {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    throw new Error('브라우저에서만 출력할 수 있습니다.');
  }

  const safeOptions = asPlainObject(options);
  const papers = getPrintableElements(elements);
  if (papers.length === 0) {
    throw new Error('출력할 보고서 미리보기가 없습니다.');
  }

  document.getElementById(PRINT_ROOT_ID)?.remove();

  const title = makeReportPrintTitle(reportMeta, safeOptions);
  const prevTitle = document.title;
  document.title = title;

  const printRoot = document.createElement('div');
  printRoot.id = PRINT_ROOT_ID;
  papers.forEach(paper => {
    const clone = paper.cloneNode(true);
    clone.classList?.add('report-print-page');
    printRoot.appendChild(clone);
  });
  document.body.appendChild(printRoot);

  const style = document.createElement('style');
  style.textContent = `
    @media print {
      @page { margin: 10mm 12mm; size: A4 portrait; }
      * { -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
      body > *:not(#${PRINT_ROOT_ID}) { display: none !important; }
      #${PRINT_ROOT_ID} {
        display: block !important;
        background: #fff !important;
        width: 100% !important;
      }
      #${PRINT_ROOT_ID} .report-paper {
        box-shadow: none !important;
        min-height: unset !important;
        border-radius: 0 !important;
        border: none !important;
        padding: 0 !important;
        margin: 0 !important;
        width: 100% !important;
        /* 768px 이하 모바일 미디어쿼리(app/styles/features/settings.css)가 A4 인쇄 폭
           (10mm/12mm 여백 기준 약 703px)에서도 함께 매치돼 overflow:hidden을 건다.
           페이지 분할 대신 잘림이 나므로 인쇄 중에는 항상 visible로 강제한다. */
        overflow: visible !important;
      }
      #${PRINT_ROOT_ID} .report-paper::before { display: none !important; }
      #${PRINT_ROOT_ID} .report-print-page + .report-print-page {
        break-before: page;
        page-break-before: always;
      }
      #${PRINT_ROOT_ID} .paper-section {
        /* 구획(요약·비중·순위 등 항목)을 쪽 사이에서 자르지 않는다(2026-10-19). 한 쪽보다 긴
           구획만 브라우저가 나누고, 그때도 표 행은 온전하다(아래 tr 규칙) */
        break-inside: avoid !important;
        page-break-inside: avoid !important;
        /* 위와 같은 이유 — 모바일 미디어쿼리의 overflow-x:auto를 인쇄 중에는 무효화 */
        overflow: visible !important;
      }
      /* 원가 보고서: 카테고리 표를 페이지 사이에서 자르지 않는다(2026-09-30 주임님 요청).
         위 .paper-section 규칙보다 구체적이어야 이긴다. 한 페이지보다 긴 카테고리는 브라우저가
         어쩔 수 없이 나누지만, 그때도 제목만 홀로 남지 않고 행은 반쪽으로 잘리지 않으며(아래 tr 규칙)
         다음 페이지에 표 머리글이 다시 찍힌다(thead 규칙). */
      #${PRINT_ROOT_ID} .paper-section.print-keep-together {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      /* 막대 순위처럼 한 덩어리로 보여야 하는 블록 — 구획이 한 페이지보다 길어 나뉘더라도 이 블록 안에서는
         끊기지 않고 블록 사이(예: 막대와 표 사이)에서만 나뉜다. */
      #${PRINT_ROOT_ID} .print-keep-block {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      #${PRINT_ROOT_ID} .print-keep-together .paper-section-title {
        break-after: avoid !important;
        page-break-after: avoid !important;
      }
      #${PRINT_ROOT_ID} .paper-cat-section + .paper-cat-section {
        break-before: auto !important;
        page-break-before: auto !important;
        margin-top: 16px !important;
      }
      #${PRINT_ROOT_ID} .paper-table-scroll {
        overflow: visible !important;
        width: 100% !important;
      }
      #${PRINT_ROOT_ID} .paper-table {
        width: 100% !important;
        border-collapse: collapse !important;
        font-size: 10.5px !important;
      }
      #${PRINT_ROOT_ID} .paper-table th,
      #${PRINT_ROOT_ID} .paper-table td {
        padding: 5px 6px !important;
        overflow-wrap: anywhere !important;
        word-break: keep-all !important;
      }
      /* 원가마진표: 열 너비를 화면용 픽셀 값으로 고정해 두면 열이 많은 표가 쪽 오른쪽에서 잘린다.
         인쇄 중에는 쪽 너비에 맞춰 열을 나누고 글자는 줄바꿈한다. */
      #${PRINT_ROOT_ID} .margin-print-table {
        table-layout: auto !important;
        width: 100% !important;
        font-size: 8.5px !important;
      }
      #${PRINT_ROOT_ID} .margin-print-table col { width: auto !important; }
      #${PRINT_ROOT_ID} .margin-print-table th,
      #${PRINT_ROOT_ID} .margin-print-table td {
        padding: 3px 3px !important;
        white-space: normal !important;
        overflow: visible !important;
        text-overflow: clip !important;
        word-break: keep-all !important;
      }
      /* 숫자·카테고리 칸은 줄바꿈하지 않는다("33,5/00"처럼 숫자가 끊기지 않게). 메뉴명(2열)만 줄바꿈 */
      #${PRINT_ROOT_ID} .margin-print-table td:not(:nth-child(2)) {
        white-space: nowrap !important;
        overflow-wrap: normal !important;
      }
      #${PRINT_ROOT_ID} .paper-table thead {
        display: table-header-group !important;
      }
      #${PRINT_ROOT_ID} .paper-table tr {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      /* 단종/비정규메뉴 배지는 var(--text-3) 등 다크모드 테마 색을 쓴다. 인쇄는 배경을
         강제로 흰색 처리하는 프린터/PDF 드라이버가 많아(-webkit-print-color-adjust를
         지키지 않는 경우 포함), 다크모드에서 쓰던 밝은 회색·주황 글자가 흰 배경 위에서
         거의 안 보이게 되는 문제가 있었다 — 인쇄 중에는 테마와 무관한 고정 고대비 색으로
         덮어써 항상 읽히게 한다. 해제(×) 버튼은 인쇄물에서 의미가 없으므로 숨긴다. */
      /* 전역 .chip(min-height 36px, padding 8px 12px)이 배지를 큰 알약으로 키운다 — 인쇄물에서는
         메뉴명 옆에 붙는 작은 태그 크기로 눌러 준다. */
      #${PRINT_ROOT_ID} .discontinued-badge,
      #${PRINT_ROOT_ID} .irregular-menu-badge,
      #${PRINT_ROOT_ID} .unregistered-badge {
        min-height: 0 !important;
        padding: 0 4px !important;
        margin-left: 4px !important;
        font-size: 8px !important;
        line-height: 1.5 !important;
        border-radius: 3px !important;
        vertical-align: middle !important;
      }
      #${PRINT_ROOT_ID} .discontinued-badge {
        background: #eceef1 !important;
        color: #333333 !important;
        border: 1px solid #9aa0a8 !important;
      }
      #${PRINT_ROOT_ID} .irregular-menu-badge {
        /* 관리자 화면에서는 print-only(화면 숨김)라 인쇄 중 다시 인라인으로 펴 준다 —
           .print-only의 인쇄 규칙은 display:block이라 칩이 줄바꿈되는 것을 막는다. */
        display: inline-flex !important;
        background: #fff3e0 !important;
        color: #7a4a00 !important;
        border: 1px solid #a85800 !important;
      }
      #${PRINT_ROOT_ID} .discontinued-badge button,
      #${PRINT_ROOT_ID} .irregular-menu-badge button {
        display: none !important;
      }
      /* "+ 단종" 마크 버튼은 no-print라 인쇄에서 사라진다 — 아직 단종 등록 전(미등록) 항목이
         PDF에서 아무 표시도 없던 문제를 막기 위해, 화면에서는 print-only로 숨겨뒀던 "미등록"
         배지를 인쇄 중에는 고정 고대비 색으로 보여준다. */
      #${PRINT_ROOT_ID} .unregistered-badge {
        display: inline-flex !important;
        background: #f4f4f5 !important;
        color: #555555 !important;
        border: 1px dashed #8a8f98 !important;
      }
      .recipe-print-overview { display: none !important; }
      #${PRINT_ROOT_ID} .recipe-print-menu-page {
        /* .recipe-print-menu-page는 paper-section을 겸한다(RecipeMenuBlock.jsx).
           위 .paper-section { break-inside: auto !important }가 이 규칙을 덮어쓰지
           않도록 반드시 !important를 유지한다 — 레시피 한 장은 페이지 중간에서 잘리면 안 된다. */
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      #${PRINT_ROOT_ID} .recipe-print-menu-page + .recipe-print-menu-page {
        break-before: page;
        page-break-before: always;
      }
      /* "메뉴당 1페이지"가 꺼진 카테고리(세트박스·사이드·추가토핑)의 메뉴 블록 — 마찬가지로
         paper-section을 겸하므로 !important가 필요하다. 다만 이 블록끼리는 페이지를
         나누지 않고 카테고리 섹션 안에서 이어붙인다(break-before 규칙 없음). */
      #${PRINT_ROOT_ID} .recipe-print-menu-block {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
      }
      #${PRINT_ROOT_ID} .recipe-print-cat-section {
        break-inside: auto !important;
        overflow: visible !important;
      }
      /* 카테고리의 첫 메뉴 블록이 한 쪽에 다 안 들어가면(제목 아래 남는 자리보다 길면) 제목만 덩그러니
         한 쪽을 차지한다 — 첫 블록은 필요하면 쪽을 넘어 이어지게 한다. */
      #${PRINT_ROOT_ID} .recipe-print-cat-section > .paper-section-title + .recipe-print-menu-block {
        break-inside: auto !important;
        page-break-inside: auto !important;
      }
      #${PRINT_ROOT_ID} .recipe-print-cat-section + .recipe-print-cat-section {
        break-before: page;
        page-break-before: always;
      }
      /* 원가계산 보고서 PDF 뒤에 레시피를 부록으로 붙일 때(opts.recipeAppendix) — 본문과
         분리되도록 항상 새 페이지에서 시작한다. */
      #${PRINT_ROOT_ID} .recipe-print-appendix {
        break-before: page;
        page-break-before: always;
      }
      #${PRINT_ROOT_ID} .recipe-print-appendix-head {
        display: none !important;
      }
    }
  `;
  document.head.appendChild(style);

  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    document.title = prevTitle;
    printRoot.remove();
    style.remove();
  };

  window.addEventListener('afterprint', cleanup, { once: true });
  window.print();
  setTimeout(cleanup, getCleanupDelayMs(safeOptions.cleanupDelayMs));
}

export function printReportElement(element, reportMeta = {}, options = {}) {
  printReportElements(element ? [element] : [], reportMeta, options);
}
