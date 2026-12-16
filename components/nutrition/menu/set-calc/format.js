import { formatMissingNutrition, MISSING_NUTRITION_LABEL } from '@/lib/nutrition/values/set-calc';

export const formatKcal = value =>
  value != null ? `${Math.round(Number(value)).toLocaleString()} kcal` : '—';

export const formatMissingNote = result =>
  result?.missing?.length ? `누락: ${formatMissingNutrition(result.missing)}` : '';

export const formatKcalRange = result => {
  if (result?.missing?.length) return `${MISSING_NUTRITION_LABEL} — ${formatMissingNote(result)}`;
  return result?.minKcal != null || result?.maxKcal != null
    ? `${formatKcal(result.minKcal)} ~ ${formatKcal(result.maxKcal)}`
    : '—';
};
