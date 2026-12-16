import { DEFAULT_PLATFORMS, normalizePlatforms } from '@/lib/cost/margin/platforms';

let uidSeq = 0;

export function makePlatformSettingId(prefix, existingIds = []) {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return `${prefix}-${crypto.randomUUID()}`;

  const used = new Set(existingIds.map(String));
  let id = '';
  do {
    uidSeq += 1;
    id = `${prefix}-${uidSeq.toString(36)}`;
  } while (used.has(id));
  return id;
}

export function collectPlatformSettingIds(platforms) {
  const ids = [];
  for (const platform of platforms || []) {
    if (platform?.id) ids.push(platform.id);
    for (const fee of Array.isArray(platform?.fees) ? platform.fees : []) {
      if (fee?.id) ids.push(fee.id);
    }
  }
  return ids;
}

export const blankPlatformFee = existingIds => ({
  id: makePlatformSettingId('fee', existingIds),
  label: '',
  type: 'fixed',
  value: '',
  sizeOverrides: {},
});

export function clonePlatformSettings(platforms) {
  const safePlatforms = normalizePlatforms(platforms) || DEFAULT_PLATFORMS;
  return safePlatforms.map(platform => ({
    ...platform,
    fees: (Array.isArray(platform.fees) ? platform.fees : []).map(fee => {
      const next = { ...fee };
      if (fee.sizeOverrides && typeof fee.sizeOverrides === 'object') {
        next.sizeOverrides = { ...fee.sizeOverrides };
      }
      return next;
    }),
  }));
}

export function initPlatformSettingsState(platforms) {
  const plats = clonePlatformSettings(platforms);
  return { plats, selId: plats[0]?.id ?? 'default' };
}

export function platformSettingsReducer(state, action) {
  const { plats, selId } = state;
  switch (action.type) {
    case 'SET_SEL':
      return { ...state, selId: action.id };
    case 'ADD_PLATFORM': {
      const platform = {
        id: makePlatformSettingId('platform', collectPlatformSettingIds(plats)),
        name: '새 플랫폼',
        fees: [],
      };
      return { ...state, plats: [...plats, platform], selId: platform.id };
    }
    case 'DELETE_PLATFORM': {
      if (action.id === 'default') return state;
      const next = plats.filter(platform => platform.id !== action.id);
      return { plats: next, selId: selId === action.id ? (next[0]?.id ?? 'default') : selId };
    }
    case 'SET_PLAT_NAME':
      return {
        ...state,
        plats: plats.map(platform =>
          platform.id === selId ? { ...platform, name: action.name } : platform
        ),
      };
    case 'ADD_FEE':
      return {
        ...state,
        plats: plats.map(platform =>
          platform.id === selId
            ? {
                ...platform,
                fees: [
                  ...(Array.isArray(platform.fees) ? platform.fees : []),
                  blankPlatformFee(collectPlatformSettingIds(plats)),
                ],
              }
            : platform
        ),
      };
    case 'DELETE_FEE':
      return {
        ...state,
        plats: plats.map(platform =>
          platform.id === selId
            ? {
                ...platform,
                fees: (Array.isArray(platform.fees) ? platform.fees : []).filter(
                  fee => fee.id !== action.id
                ),
              }
            : platform
        ),
      };
    case 'PATCH_FEE':
      return {
        ...state,
        plats: plats.map(platform =>
          platform.id === selId
            ? {
                ...platform,
                fees: (Array.isArray(platform.fees) ? platform.fees : []).map(fee =>
                  fee.id === action.id ? { ...fee, ...action.patch } : fee
                ),
              }
            : platform
        ),
      };
    case 'PATCH_SIZE_OVERRIDE':
      return {
        ...state,
        plats: plats.map(platform =>
          platform.id === selId
            ? {
                ...platform,
                fees: (Array.isArray(platform.fees) ? platform.fees : []).map(fee =>
                  fee.id === action.id
                    ? {
                        ...fee,
                        sizeOverrides: { ...(fee.sizeOverrides || {}), [action.key]: action.val },
                      }
                    : fee
                ),
              }
            : platform
        ),
      };
    default:
      return state;
  }
}

const isBlankInput = value => value == null || String(value).trim() === '';

function feeNumber(value) {
  if (typeof value === 'number') return value;
  const text = String(value).trim();
  return /^-?(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN;
}

const isBlankOrZero = value => isBlankInput(value) || feeNumber(value) === 0;

function isBlankFee(fee) {
  return (
    !(fee.label ?? '').trim() &&
    isBlankOrZero(fee.value) &&
    isBlankOrZero(fee.sizeOverrides?.L) &&
    isBlankOrZero(fee.sizeOverrides?.R)
  );
}

function amountError(raw, where, { allowBlank = false, max = null } = {}) {
  if (isBlankInput(raw)) return allowBlank ? null : `${where}: 값을 입력해주세요`;
  const n = feeNumber(raw);
  if (!Number.isFinite(n)) return `${where}: 숫자가 아닙니다`;
  if (n < 0) return `${where}: 음수는 입력할 수 없습니다`;
  if (max != null && n > max) return `${where}: ${max}%를 넘을 수 없습니다`;
  return null;
}

/** 저장 전 입력 검사 — 빈 행(이름·값 모두 비움)만 건너뛰고, 값 누락·숫자 아님·음수·100% 초과를 막는다 */
export function platformSettingsErrors(platforms) {
  const errors = [];
  for (const platform of Array.isArray(platforms) ? platforms : []) {
    const platformName = (platform.name || '').trim() || '플랫폼';
    for (const fee of Array.isArray(platform.fees) ? platform.fees : []) {
      if (isBlankFee(fee)) continue;
      const where = `${platformName} · ${(fee.label ?? '').trim() || '이름 없는 항목'}`;
      const isPct = fee.type === 'pct';
      const error =
        amountError(fee.value, where, { max: isPct ? 100 : null }) ||
        (isPct
          ? null
          : amountError(fee.sizeOverrides?.L, `${where} L`, { allowBlank: true }) ||
            amountError(fee.sizeOverrides?.R, `${where} R`, { allowBlank: true }));
      if (error) errors.push(error);
    }
  }
  return errors;
}

export function cleanPlatformsForSave(platforms) {
  return (Array.isArray(platforms) ? platforms : []).map(platform => ({
    ...platform,
    name: (platform.name || '').trim() || '플랫폼',
    fees: (Array.isArray(platform.fees) ? platform.fees : [])
      .filter(fee => !isBlankFee(fee))
      .map(fee => {
        const out = {
          id: fee.id,
          label: (fee.label ?? '').trim() || '항목',
          type: fee.type,
          value: feeNumber(fee.value),
        };

        if (fee.type === 'fixed') {
          const sizeOverrides = {};
          for (const size of ['L', 'R']) {
            const raw = fee.sizeOverrides?.[size];
            if (!isBlankInput(raw)) sizeOverrides[size] = feeNumber(raw);
          }
          if (Object.keys(sizeOverrides).length) out.sizeOverrides = sizeOverrides;
        }

        return out;
      }),
  }));
}
