/**
 * scripts/qa-screens.mjs — 실제 데이터 크기로 모든 화면을 자동 검사한다.
 *
 *   npm run qa:screens                      # 화면 검사. 결과 .baseline/qa-screens.json
 *   npm run qa:screens -- --routes /,/note  # 일부 화면만
 *   npm run qa:screens -- --styles before   # 계산된 스타일 저장(.baseline/styles-before.json)
 *   npm run qa:screens -- --compare before after   # 저장한 두 스타일 비교(서버 불필요)
 *
 * 검사: PC(오류·제목·이름 없는 버튼·키보드 초점), 200% 확대·320px·390px 가로 넘침, 인쇄 화면.
 * 운영 DB를 쓰지 않는다 — scripts/isolated-site.mjs 참고. 불러온 데이터는 .baseline/qa-profile에 남겨 재사용한다.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { hydrateBrowser, startIsolatedSite } from './isolated-site.mjs';
import { chromium, loginQaContext } from './qa-browser-utils.mjs';
import {
  PRINT_ROUTES,
  VIEWS,
  compareStyleSnapshots,
  findProblems,
  screenRoutes,
} from './qa-screens-core.mjs';

const PORT = 3103;
const DIST = '.next-qa';
const OUT = resolve('.baseline');
const PROFILE = resolve(OUT, 'qa-profile');
const FIXED_TIME = new Date('2026-06-15T10:00:00+09:00');
const TAB_STEPS = 25;
const STYLE_PROPS = [
  'display', 'position', 'width', 'height', 'top', 'left', 'margin', 'padding', 'color',
  'background-color', 'background-image', 'border', 'border-radius', 'outline', 'box-shadow',
  'opacity', 'transform', 'font-family', 'font-size', 'font-weight', 'line-height',
  'letter-spacing', 'text-align', 'text-decoration', 'white-space', 'overflow', 'z-index',
  'flex', 'flex-direction', 'align-items', 'justify-content', 'grid-template-columns', 'gap',
  'visibility', 'cursor', 'animation-name', 'animation-duration', 'transition', 'content',
]; // prettier-ignore

const argv = process.argv.slice(2);
const option = name => {
  const i = argv.indexOf(name);
  return i < 0 ? null : argv[i + 1];
};
const log = message => console.log(message);

if (argv.includes('--compare')) {
  const [a, b] = argv.slice(argv.indexOf('--compare') + 1);
  const read = name => JSON.parse(readFileSync(resolve(OUT, `styles-${name}.json`), 'utf8'));
  const diffs = compareStyleSnapshots(read(a), read(b), STYLE_PROPS, { maxSamples: 8 });
  for (const item of diffs) {
    log(`${item.route}: 바뀜 ${item.changed} · 사라짐 ${item.missing} · 새로 ${item.added}`);
    for (const sample of item.samples) log(`  ${sample}`);
  }
  log(diffs.length ? `다른 화면 ${diffs.length}개` : '스타일 차이 없음');
  process.exit(diffs.length ? 1 : 0);
}

/** 화면이 다 그려질 때까지(불러오는 표시가 없고 요소 수가 멈춤) */
async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
  await page
    .waitForFunction(
      () => {
        const main = document.querySelector('main');
        if (!main || document.querySelector('.home-skeleton, [aria-busy="true"]')) return false;
        if (/로딩 중|불러오는 중/.test(main.innerText)) return false;
        const count = document.getElementsByTagName('*').length;
        const same = window.__qaCount === count;
        window.__qaCount = count;
        window.__qaStable = same ? (window.__qaStable || 0) + 1 : 0;
        return window.__qaStable >= 4;
      },
      null,
      { timeout: 45_000, polling: 300 }
    )
    .catch(() => {});
  await page.evaluate(() => {
    for (const animation of document.getAnimations()) {
      try {
        animation.finish();
      } catch {
        animation.pause();
        animation.currentTime = 0;
      }
    }
  });
}

function probePage(page) {
  return page.evaluate(() => {
    const visible = el => {
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden';
    };
    const describe = el =>
      `${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/).slice(0, 2).join('.')}`;
    const named = el =>
      [
        el.getAttribute('aria-label'),
        el.getAttribute('aria-labelledby'),
        el.getAttribute('title'),
        el.getAttribute('placeholder'),
        el.closest('label')?.innerText,
        el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.innerText,
        el.tagName === 'INPUT' && /^(button|submit)$/.test(el.type) ? el.value : '',
        el.tagName === 'SELECT' || el.tagName === 'INPUT' ? '' : el.textContent,
        el.querySelector('img[alt]')?.getAttribute('alt'),
        el.querySelector('svg title')?.textContent,
      ].some(value => String(value || '').trim());
    const unlabeled = [
      ...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea'),
    ]
      .filter(el => visible(el) && !el.closest('[aria-hidden="true"]') && !named(el))
      .map(describe);
    const ids = [...document.querySelectorAll('[id]')].map(el => el.id).filter(Boolean);
    const root = document.documentElement;
    return {
      overflowX: root.scrollWidth - root.clientWidth,
      hasMain: Boolean(document.querySelector('main')),
      hasHeading: Boolean(document.querySelector('h1')),
      unlabeled,
      duplicateIds: [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))].slice(0, 5),
    };
  });
}

/** 위에서부터 Tab을 눌러 초점이 보이는 곳으로 옮겨 가고 표시가 있는지 본다 */
async function probeKeyboard(page) {
  const hidden = [];
  const noIndicator = [];
  const seen = new Set();
  await page.evaluate(() => document.activeElement?.blur?.());
  for (let step = 0; step < TAB_STEPS; step += 1) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(180);
    const focus = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const look = node => {
        const s = getComputedStyle(node);
        return [s.outlineStyle, s.outlineWidth, s.boxShadow, s.borderColor, s.backgroundColor, s.color, s.textDecorationLine].join('|'); // prettier-ignore
      };
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) > 0;
      // 감싼 상자가 대신 표시하는 입력창(:focus-within)도 인정한다
      const nodes = [el, el.parentElement, el.parentElement?.parentElement].filter(Boolean);
      const focused = nodes.map(look);
      el.blur();
      // 끝나지 않는 애니메이션(자리표시자 빛줄기 등)은 finish할 수 없다
      for (const animation of document.getAnimations()) {
        try {
          animation.finish();
        } catch {
          animation.pause();
        }
      }
      const blurred = nodes.map(look);
      el.focus({ preventScroll: true, focusVisible: true });
      const path = [];
      for (let n = el; n?.parentElement; n = n.parentElement)
        path.unshift([...n.parentElement.children].indexOf(n));
      return {
        key: path.join('.'),
        name: `${el.tagName.toLowerCase()}.${String(el.className).split(/\s+/)[0]} ${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 20)}`,
        visible: rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden',
        indicator: outline || focused.some((value, i) => value !== blurred[i]),
      };
    });
    if (!focus) continue;
    if (!focus.visible) hidden.push(focus.name);
    else if (!focus.indicator) noIndicator.push(focus.name);
    seen.add(focus.key);
  }
  return { moved: seen.size, hidden, noIndicator: [...new Set(noIndicator)] };
}

function styleSnapshot(page) {
  return page.evaluate(props => {
    const out = {};
    const read = style => props.map(p => style.getPropertyValue(p));
    const walk = (el, path) => {
      if (/^(SCRIPT|STYLE|NEXTJS-PORTAL|NEXT-ROUTE-ANNOUNCER)$/.test(el.tagName)) return;
      out[path] = read(getComputedStyle(el));
      for (const pseudo of ['::before', '::after']) {
        const style = getComputedStyle(el, pseudo);
        if (style.content !== 'none' && style.content !== 'normal')
          out[path + pseudo] = read(style);
      }
      [...el.children].forEach((child, i) =>
        walk(child, `${path}>${child.tagName.toLowerCase()}:${i}`)
      );
    };
    walk(document.body, 'body');
    return out;
  }, STYLE_PROPS);
}

/** 눌러야 나오는 화면 — 스타일 저장 때 함께 담는다 */
const STATES = [
  {
    name: '/ (통합 검색)',
    route: '/',
    open: async page => {
      await page.getByRole('button', { name: /^통합 검색 열기/ }).click();
      await page.waitForSelector('.palette[role="dialog"]', { timeout: 15_000 });
    },
  },
  {
    name: '/ (위젯 설정)',
    route: '/',
    open: async page => {
      await page.getByTitle('위젯 설정', { exact: true }).click();
      await page.getByText('홈 위젯 설정').waitFor({ timeout: 15_000 });
    },
  },
];

async function main() {
  const styleName = option('--styles');
  const routes = option('--routes')?.split(',') ?? screenRoutes();
  const site = await startIsolatedSite({ port: PORT, distDir: DIST });
  let context = null;
  try {
    mkdirSync(PROFILE, { recursive: true });
    context = await chromium.launchPersistentContext(PROFILE, {
      viewport: { width: VIEWS[0].width, height: VIEWS[0].height },
      reducedMotion: 'no-preference',
    });
    // 검사용 서버는 쓰기를 거부한다. 화면이 오류로 보이지 않게 쓰기 요청은 성공으로 답한다.
    await context.route('**/api/db/**', route =>
      route.request().method() === 'GET'
        ? route.continue()
        : route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })
    );
    await loginQaContext(context, site.base, site.password, {
      authStatePath: site.authStatePath,
    });
    const first = await context.newPage();
    first.on('dialog', dialog => dialog.accept());
    log('데이터 불러오는 중 (처음에는 약 5분)…');
    const hydrate = await hydrateBrowser(first, site.base);
    log(`불러온 행 ${hydrate.totalRows}`);
    // 앞 화면이 남긴 펼침·필터 상태가 다음 화면에 섞이지 않게, 화면마다 같은 저장값에서 시작한다
    const storagePath = resolve(OUT, 'qa-storage.json');
    if (!existsSync(storagePath))
      writeFileSync(storagePath, JSON.stringify(await first.evaluate(() => ({ ...localStorage }))));
    await context.addInitScript(
      entries => {
        if (sessionStorage.getItem('qa:reset')) return;
        localStorage.clear();
        for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
        sessionStorage.setItem('qa:reset', '1');
      },
      JSON.parse(readFileSync(storagePath, 'utf8'))
    );
    await first.close();

    const results = [];
    const styles = {};
    const open = async route => {
      const page = await context.newPage();
      await page.clock.setFixedTime(FIXED_TIME);
      const pageErrors = [];
      page.on('pageerror', error => pageErrors.push(error.message.slice(0, 200)));
      page.on('dialog', dialog => dialog.dismiss());
      const response = await page.goto(`${site.base}${route}`, { waitUntil: 'domcontentloaded' });
      await settle(page);
      return { page, pageErrors, status: response?.status() ?? 0 };
    };

    if (styleName) {
      for (const route of routes) {
        const { page } = await open(route);
        styles[route] = await styleSnapshot(page);
        if (PRINT_ROUTES.includes(route)) {
          await page.emulateMedia({ media: 'print' });
          await settle(page);
          styles[`${route} (인쇄)`] = await styleSnapshot(page);
        }
        log(`${route}: 요소 ${Object.keys(styles[route]).length}`);
        await page.close();
      }
      for (const state of STATES.filter(item => routes.includes(item.route))) {
        const { page } = await open(state.route);
        try {
          await state.open(page);
          await settle(page);
          styles[state.name] = await styleSnapshot(page);
          log(`${state.name}: 요소 ${Object.keys(styles[state.name]).length}`);
        } catch (error) {
          log(`${state.name}: 열지 못함 (${error.message.split('\n')[0]})`);
        }
        await page.close();
      }
      writeFileSync(resolve(OUT, `styles-${styleName}.json`), JSON.stringify(styles));
      log(`저장: .baseline/styles-${styleName}.json`);
      return;
    }

    for (const route of routes) {
      for (const view of VIEWS) {
        const probe = {};
        let page = null;
        try {
          const opened = await open(route);
          page = opened.page;
          await page.setViewportSize({ width: view.width, height: view.height });
          await settle(page);
          Object.assign(probe, await probePage(page), {
            status: opened.status,
            pageErrors: opened.pageErrors,
          });
          if (view.full) probe.keyboard = await probeKeyboard(page);
        } catch (error) {
          probe.fatal = error.message.split('\n')[0];
        } finally {
          await page?.close();
        }
        results.push({ route, view: view.name, problems: findProblems(view, probe) });
      }
      if (PRINT_ROUTES.includes(route)) {
        const { page } = await open(route);
        // A4 세로(96dpi) 너비에서 인쇄 모양을 본다
        await page.setViewportSize({ width: 794, height: 1123 });
        await page.emulateMedia({ media: 'print' });
        await settle(page);
        const print = await page.evaluate(() => {
          const shown = selector =>
            [...document.querySelectorAll(selector)].some(el => el.getClientRects().length > 0);
          const root = document.documentElement;
          return {
            chrome: ['.sidebar', '.topbar', '.mobile-tabbar'].filter(shown),
            overflowX: root.scrollWidth - root.clientWidth,
            text: document.body.innerText.trim().length,
          };
        });
        const problems = [];
        if (print.chrome.length) problems.push(`인쇄에 메뉴가 남음: ${print.chrome.join(' ')}`);
        if (print.overflowX > 1) problems.push(`인쇄 폭에서 ${print.overflowX}px 넘침`);
        if (print.text < 50) problems.push('인쇄 화면이 비어 있음');
        results.push({ route, view: 'print', problems });
        await page.close();
      }
      const bad = results.filter(item => item.route === route && item.problems.length);
      log(`${route}: ${bad.length ? bad.map(b => `[${b.view}] ${b.problems.join(' / ')}`).join(' ') : '정상'}`); // prettier-ignore
    }
    const failed = results.filter(item => item.problems.length);
    writeFileSync(
      resolve(OUT, 'qa-screens.json'),
      `${JSON.stringify({ checkedAt: new Date().toISOString(), total: results.length, failed }, null, 2)}\n`
    );
    log(`화면 검사 ${results.length}건 중 문제 ${failed.length}건 · .baseline/qa-screens.json`);
    if (failed.length) process.exitCode = 1;
  } finally {
    await context?.close();
    site.stop();
    rmSync(resolve(DIST), { recursive: true, force: true });
  }
}

main().catch(error => {
  console.error(error?.message || error);
  process.exitCode = 1;
});
