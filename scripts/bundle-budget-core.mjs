/** 화면별 첫 로딩 JS·CSS 크기(압축 후)를 재고 기준과 비교한다. */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { gzipSync } from 'node:zlib';

/** 기준보다 이만큼 늘면 경고 / 실패. 아주 작은 증가는 비율이 커도 넘어간다. */
export const LIMITS = Object.freeze({ warn: 0.1, fail: 0.2, minBytes: 3 * 1024 });

/** 미리 그려 둔 HTML이 처음에 받는 정적 파일 */
export function assetRefs(html) {
  const refs = html.matchAll(/\/_next\/(static\/[^"'\\\s)?]+\.(?:js|css))/g);
  return [...new Set([...refs].map(match => decodeURIComponent(match[1])))];
}

function htmlFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return htmlFiles(path);
    return entry.name.endsWith('.html') ? [path] : [];
  });
}

/** @returns {Record<string, { js: number, css: number }>} 화면 → 압축 바이트 */
export function measureBuild(distDir) {
  const appDir = join(distDir, 'server', 'app');
  if (!existsSync(appDir)) throw new Error(`빌드 결과가 없습니다: ${appDir}`);
  const sizes = new Map();
  const size = ref => {
    if (!sizes.has(ref)) sizes.set(ref, gzipSync(readFileSync(join(distDir, ref))).length);
    return sizes.get(ref);
  };
  const routes = {};
  for (const file of htmlFiles(appDir)) {
    const name = relative(appDir, file)
      .replace(/\\/g, '/')
      .replace(/\.html$/, '');
    if (name.startsWith('_')) continue;
    const refs = assetRefs(readFileSync(file, 'utf8'));
    const total = ext => refs.filter(r => r.endsWith(ext)).reduce((sum, r) => sum + size(r), 0);
    routes[name === 'index' ? '/' : `/${name}`] = { js: total('.js'), css: total('.css') };
  }
  return Object.fromEntries(Object.entries(routes).sort(([a], [b]) => a.localeCompare(b)));
}

const kb = bytes => `${Math.round(bytes / 1024)}KB`;

/** @returns {{ failures: string[], warnings: string[] }} */
export function compareBudget(current, baseline, limits = LIMITS) {
  const failures = [];
  const warnings = [];
  for (const [route, sizes] of Object.entries(current)) {
    const base = baseline[route];
    if (!base) {
      warnings.push(`${route}: 기준이 없는 새 화면 (JS ${kb(sizes.js)}, CSS ${kb(sizes.css)})`);
      continue;
    }
    for (const type of ['js', 'css']) {
      const grown = sizes[type] - base[type];
      if (grown < limits.minBytes) continue;
      const ratio = base[type] ? grown / base[type] : 1;
      const text = `${route} ${type.toUpperCase()}: ${kb(base[type])} → ${kb(sizes[type])} (+${Math.round(ratio * 100)}%)`;
      if (ratio >= limits.fail) failures.push(text);
      else if (ratio >= limits.warn) warnings.push(text);
    }
  }
  for (const route of Object.keys(baseline))
    if (!current[route]) warnings.push(`${route}: 기준에는 있는데 빌드에 없음`);
  return { failures, warnings };
}
