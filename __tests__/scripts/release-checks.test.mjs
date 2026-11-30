import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from '@jest/globals';
import { assetRefs, compareBudget } from '../../scripts/bundle-budget-core.mjs';
import { releaseSteps, summarizeSteps } from '../../scripts/check-release-core.mjs';
import {
  VIEWS,
  compareStyleSnapshots,
  findProblems,
  screenRoutes,
} from '../../scripts/qa-screens-core.mjs';

const KB = 1024;

describe('화면 크기 예산', () => {
  test('HTML이 받는 JS·CSS만 중복 없이 센다', () => {
    const html =
      '<script src="/_next/static/chunks/a.js"></script>' +
      '<link href="/_next/static/chunks/b.css?x=1"/>' +
      '\\"/_next/static/chunks/a.js\\"' +
      '<img src="/_next/static/media/c.png">';
    expect(assetRefs(html)).toEqual(['static/chunks/a.js', 'static/chunks/b.css']);
  });

  const base = { '/': { js: 100 * KB, css: 40 * KB } };
  test('20% 이상이면 실패, 10% 이상이면 경고', () => {
    expect(compareBudget({ '/': { js: 121 * KB, css: 40 * KB } }, base).failures).toHaveLength(1);
    const warned = compareBudget({ '/': { js: 112 * KB, css: 40 * KB } }, base);
    expect(warned.failures).toEqual([]);
    expect(warned.warnings).toHaveLength(1);
  });

  test('줄었거나 아주 조금 늘면 조용하다', () => {
    const small = { '/': { js: 5 * KB, css: 1 * KB } };
    expect(compareBudget({ '/': { js: 7 * KB, css: 1 * KB } }, small)).toEqual({
      failures: [],
      warnings: [],
    });
    expect(compareBudget({ '/': { js: 50 * KB, css: 10 * KB } }, base).warnings).toEqual([]);
  });

  test('새 화면과 사라진 화면을 알려준다', () => {
    const { warnings } = compareBudget({ '/new': { js: 1, css: 1 } }, base);
    expect(warnings).toHaveLength(2);
  });

  test('저장한 기준에 모든 검사 대상 화면이 있다', () => {
    const saved = JSON.parse(
      readFileSync(new URL('../../scripts/bundle-budget.json', import.meta.url), 'utf8')
    );
    for (const route of screenRoutes()) expect(saved).toHaveProperty([route]);
  });
});

describe('화면 검사 판정', () => {
  const view = name => VIEWS.find(item => item.name === name);
  const clean = {
    overflowX: 0,
    status: 200,
    pageErrors: [],
    hasMain: true,
    hasHeading: true,
    unlabeled: [],
    duplicateIds: [],
    keyboard: { moved: 20, hidden: [], noIndicator: [] },
  };

  test('정상 화면은 문제가 없다', () => {
    expect(findProblems(view('pc'), clean)).toEqual([]);
  });

  test('PC에서는 오류·이름 없는 버튼·초점 표시를 본다', () => {
    const problems = findProblems(view('pc'), {
      ...clean,
      pageErrors: ['x is undefined'],
      unlabeled: ['button.btn'],
      keyboard: { moved: 1, hidden: ['a.x'], noIndicator: ['button.y'] },
    });
    expect(problems).toHaveLength(5);
  });

  test('휴대폰 크기와 확대 화면은 가로 넘침만 본다', () => {
    for (const name of ['zoom200', 'w390', 'w320']) {
      expect(findProblems(view(name), { ...clean, unlabeled: ['button.btn'] })).toEqual([]);
      expect(findProblems(view(name), { ...clean, overflowX: 12 })).toEqual(['가로로 12px 넘침']);
    }
  });

  test('열지 못한 화면은 그 사실만 알린다', () => {
    expect(findProblems(view('pc'), { fatal: 'timeout' })).toEqual(['화면을 열지 못함: timeout']);
  });

  test('모든 검사 대상 화면의 파일이 있고 이동 전용·상세 화면은 뺀다', () => {
    const routes = screenRoutes();
    expect(routes).toContain('/');
    expect(routes).not.toContain('/cost/pizza');
    for (const route of routes) {
      const file = `../../app${route === '/' ? '' : route}/page.jsx`;
      expect(existsSync(new URL(file, import.meta.url))).toBe(true);
    }
  });

  test('스타일 비교는 바뀐 속성과 사라진 요소를 보고한다', () => {
    const before = { '/': { body: ['block', 'red'], 'body>div:0': ['flex', 'blue'] } };
    expect(compareStyleSnapshots(before, before, ['display', 'color'])).toEqual([]);
    const [diff] = compareStyleSnapshots(before, { '/': { body: ['block', 'black'] } }, [
      'display',
      'color',
    ]);
    expect(diff).toMatchObject({ route: '/', changed: 1, missing: 1, added: 0 });
    expect(diff.samples[0]).toBe('body color: red → black');
  });
});

describe('배포 전 검사', () => {
  test('형식·lint·테스트·문서·크기·원가·복원을 차례로, 화면 검사는 요청할 때만', () => {
    const names = releaseSteps().map(step => step.name);
    expect(names).toEqual([
      '코드 형식',
      'lint',
      '테스트',
      '문서 수치',
      '화면 크기 예산',
      '화면 간 원가 일치',
      '최신 백업 복원',
    ]);
    expect(releaseSteps({ screens: true }).at(-1).name).toBe('화면 자동 검사');
  });

  test('단계마다 실행할 파일이 있다', () => {
    for (const step of releaseSteps({ screens: true })) {
      const file = step.args.find(arg => /\.(m?js|cjs)$/.test(arg));
      expect(existsSync(new URL(`../../${file}`, import.meta.url))).toBe(true);
    }
  });

  test('하나라도 실패하면 이름을 모아 실패로 끝낸다', () => {
    expect(summarizeSteps([{ name: 'a', ok: true, seconds: 1 }]).ok).toBe(true);
    const result = summarizeSteps([
      { name: 'a', ok: true, seconds: 1 },
      { name: 'b', ok: false, seconds: 2 },
    ]);
    expect(result.ok).toBe(false);
    expect(result.lines.at(-1)).toBe('실패 1건: b');
  });
});
