import { describe, expect, test } from '@jest/globals';
import { buildNutritionLabelPrintHtml } from '../../lib/nutrition/label/print.js';

describe('buildNutritionLabelPrintHtml', () => {
  test('통합 인쇄 HTML에 포스터형 피자 표와 음료 용량 헤더를 포함한다', () => {
    const html = buildNutritionLabelPrintHtml({
      pizzaSheet: [
        {
          menuName: '테스트 피자 L',
          rows: [
            {
              crustLabel: '석쇠',
              side: 'L',
              weight: 150,
              kcal: 333,
              sugar: 12,
              protein: 21,
              fat: 5,
              sodium: 410,
              allergen: '밀',
            },
            {
              crustLabel: '씬',
              side: 'L',
              weight: 150,
              kcal: 300,
              sugar: 10,
              protein: 18,
              fat: 4,
              sodium: 350,
              allergen: '밀',
            },
          ],
        },
      ],
      pizzaSliceSheet: [
        {
          menuName: '테스트 피자 L',
          rows: [
            {
              crustLabel: '석쇠',
              side: 'L',
              slice: 8,
              servingLabel: '1조각',
              weight: 100,
              kcal: 200,
              sugar: 10,
              protein: 20,
              fat: 4,
              sodium: 300,
              allergen: '밀',
            },
            {
              crustLabel: '씬',
              side: 'L',
              slice: 8,
              servingLabel: '1조각',
              weight: 90,
              kcal: 180,
              sugar: 8,
              protein: 17,
              fat: 3,
              sodium: 280,
              allergen: '밀',
            },
          ],
        },
      ],
      toppingSheet: [],
      sideSheet: [],
      setHalfSheet: [],
      beverageSheet: [
        {
          menuName: '콜라',
          weight: 355,
          kcal: 140,
          sugar: 35,
          protein: 0,
          fat: 0,
          sodium: 15,
          allergen: '',
        },
      ],
    });

    expect(html).not.toContain('Nutritive components &amp; Origin');
    expect(html).not.toContain('제품 영양성분 &amp; 원산지 정보');
    expect(html).not.toContain('background: #d21922');
    expect(html).toContain('<th colspan="12">150g 기준</th>');
    expect(html).toContain('<th colspan="16">조각 기준</th>');
    expect(html).toContain('<th rowspan="2" class="poster-pizza-label">메뉴명</th>');
    expect(html).toContain('기준중량 L');
    expect(html).not.toContain('총중량 L');
    expect(html).not.toContain('중량단위');
    expect(html).toContain('열량(kcal/150g) L');
    expect(html).toContain('1회 조각수 L');
    expect(html).toContain('<th>총량(ml)</th>');
    expect(html).toContain('333');
    expect(html).toContain('포화지방');
    expect(html).not.toContain('조지방');
    expect(html).toContain('테스트 피자');
    expect(html).not.toContain('테스트 피자 L</td>');
    expect(html.match(/<td class="poster-menu-name">테스트 피자<\/td>/g)).toHaveLength(4);
  });

  test('메뉴명과 알레르기 텍스트를 HTML escape한다', () => {
    const html = buildNutritionLabelPrintHtml({
      pizzaSheet: [],
      pizzaSliceSheet: [
        {
          menuName: '피자 <script>',
          rows: [
            {
              crustLabel: '석쇠',
              side: 'L',
              slice: 8,
              servingLabel: '1조각',
              weight: 150,
              kcal: 250,
              sugar: 10,
              protein: 12,
              fat: 5,
              sodium: 400,
              allergen: '밀 & 우유',
            },
          ],
        },
      ],
      toppingSheet: [],
      sideSheet: [],
      setHalfSheet: [],
      beverageSheet: [],
    });

    expect(html).toContain('피자 &lt;script&gt;');
    expect(html).toContain('밀 &amp; 우유');
    expect(html).not.toContain('피자 <script>');
  });

  test('통합 인쇄의 세트·하프앤하프 표는 알레르기 안내 문구를 표마다 한 칸으로 넣는다', () => {
    const row = (kind, menuName, side) => ({
      kind,
      menuName,
      side,
      weight: 299,
      minKcal: 100,
      maxKcal: 200,
      allergen: '개별 메뉴 표시 참조',
    });
    const html = buildNutritionLabelPrintHtml({
      setHalfSheet: [
        row('set', '패밀리박스 L세트', 'L'),
        row('set', '패밀리박스 R세트', 'R'),
        row('half', '하프앤하프 L', 'L'),
        row('half', '하프앤하프 R', 'R'),
      ],
    });

    const count = text => html.split(text).length - 1;
    expect(count('<th>함유알레르기</th>')).toBe(2);
    expect(count('<td rowspan="2" class="poster-allergen">개별 메뉴 표시 참조</td>')).toBe(2);
  });

  test('사이드·파스타·원산지는 행 수 제한 없이 전부 출력하고, 구획 제목은 표와 떨어지지 않는다', () => {
    const simple = (name, i) => ({ menuName: `${name}${i}`, weight: 100, kcal: 200 + i });
    const html = buildNutritionLabelPrintHtml({
      sideSheet: [
        ...Array.from({ length: 30 }, (_, i) => simple('사이드메뉴', i + 1)),
        ...Array.from({ length: 10 }, (_, i) => simple('크림파스타', i + 1)),
      ],
      originStatementSheet: Array.from({ length: 40 }, (_, i) => ({
        names: `원산지식자재${i + 1}`,
        breakdown: '국내산',
      })),
    });

    expect(html).toContain('사이드메뉴30</td>');
    expect(html).toContain('크림파스타10</td>');
    expect(html).toContain('<strong>원산지식자재40</strong>');
    expect(html.match(/<td class="poster-menu-name small">사이드메뉴\d+<\/td>/g)).toHaveLength(30);
    expect(html.match(/<td class="poster-menu-name small">크림파스타\d+<\/td>/g)).toHaveLength(10);
    expect(html.match(/<strong>원산지식자재\d+<\/strong>/g)).toHaveLength(40);
    expect(html).not.toContain('poster-more-cell');
    expect(html).not.toMatch(/외 \d+건/);
    expect(html).toMatch(/\.nutrition-poster-section-title \{[^}]*break-after:avoid/);
    expect(html).toContain('thead { display: table-header-group; }');
  });

  test('배열이 아닌 시트와 잘못된 행은 빈 본문으로 안전하게 처리한다', () => {
    const html = buildNutritionLabelPrintHtml({
      pizzaSheet: null,
      pizzaSliceSheet: [{ menuName: '행 없음', rows: null }, 'bad'],
      toppingSheet: {},
      sideSheet: [],
      setHalfSheet: null,
      beverageSheet: [{ menuName: '콜라', weight: null, kcal: '', allergen: null }],
    });

    expect(html).not.toContain('Nutritive components &amp; Origin');
    expect(html).toContain('콜라');
    expect(html).toContain('>—</td>');
    expect(html).not.toContain('행 없음</td>');
  });
});
