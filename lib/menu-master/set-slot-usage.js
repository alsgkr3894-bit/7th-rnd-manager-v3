import { getAll, hasStore } from '@/lib/db';

export async function findSetCodesUsingMenu(menuCode) {
  const code = String(menuCode ?? '').trim();
  if (!code || !hasStore('nutrition_set_composition')) return [];
  const rows = await getAll('nutrition_set_composition');
  return rows
    .filter(row =>
      (Array.isArray(row?.slots) ? row.slots : []).some(
        slot => Array.isArray(slot?.menuCodes) && slot.menuCodes.includes(code)
      )
    )
    .map(row => String(row.setCode ?? ''))
    .filter(Boolean);
}
