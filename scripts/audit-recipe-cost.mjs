/**
 * 식자재 → 레시피 → 원가 일관성 점검 (읽기 전용: DB에서 읽기만 하고 아무것도 쓰지 않는다)
 *
 *   npm run audit:recipe-cost            # 현재 데이터 기준
 *   npm run audit:recipe-cost -- 1.2     # 제품코드 없는 수동 식자재 단가를 20% 올렸다고 가정(메모리 안에서만)
 *   npm run audit:recipe-cost -- --jette 1.1   # 제때 연동(제품코드) 식자재 단가를 10% 올렸다고 가정
 *   (두 가정은 함께 쓸 수 있다: -- 1.2 --jette 1.1)
 *
 * 메뉴마스터 요약 / 원가마진표 / 레시피 출력이 같은 메뉴에 같은 원가를 내는지 비교하고,
 * 끊어진 연결·단종 식자재 사용·판매가 없는 메뉴 등을 함께 보고한다. DATABASE_URL(.env)이 필요하다.
 */
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 앱 코드의 '@/' 별칭과 확장자 없는 상대 import를 Node가 읽을 수 있게 하는 resolve 훅
const hook = `
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const root = ${JSON.stringify(root)};
const tryFile = base => [base, base + '.js', base + '.mjs', path.join(base, 'index.js')].find(f => fs.existsSync(f) && fs.statSync(f).isFile());
export async function resolve(specifier, context, next) {
  let base = null;
  if (specifier.startsWith('@/')) base = path.join(root, specifier.slice(2));
  else if (specifier.startsWith('.') && context.parentURL?.startsWith('file:') && !context.parentURL.includes('node_modules')) {
    base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
  }
  const file = base && tryFile(base);
  if (file) return next(pathToFileURL(file).href, context);
  return next(specifier, context);
}
`;
register('data:text/javascript,' + encodeURIComponent(hook), pathToFileURL(root + path.sep));
process.chdir(root);

const argv = process.argv.slice(2);
const jetteIndex = argv.indexOf('--jette');
const jetteFactor = jetteIndex >= 0 ? Number(argv[jetteIndex + 1]) || 1 : 1;
const positional = argv.filter(
  (_, i) => jetteIndex < 0 || (i !== jetteIndex && i !== jetteIndex + 1)
);
const factor = Number(positional[0]) || 1;
const imp = rel => import(pathToFileURL(path.join(root, rel)).href);

const { getPrismaClient, disconnectPrismaClient } = await imp('lib/server/prisma.js');
const { auditRecipeCost, COST_AUDIT_STORES } = await imp('lib/cost/consistency-audit.js');

const db = getPrismaClient();
try {
  const data = {};
  for (const name of COST_AUDIT_STORES) {
    const rows = await db.storeRow.findMany({
      where: { storeName: name, brandId: 'main' },
      select: { data: true },
    });
    data[name] = rows.map(row => row.data);
  }
  const { report, failed } = auditRecipeCost(data, { factor, jetteFactor });
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = failed ? 1 : 0;
} finally {
  await disconnectPrismaClient();
}
