import { afterEach, beforeEach, describe, expect, jest, test } from '@jest/globals';

let activeBrandId = 'brand-b';

jest.unstable_mockModule('@/lib/active-brand', () => ({
  getActiveBrandId: () => activeBrandId,
}));

const dbMock = {
  getAll: jest.fn(),
  put: jest.fn(),
  deleteById: jest.fn(),
  hasStore: jest.fn(() => true),
};

jest.unstable_mockModule('@/lib/db', () => dbMock);

let serverRole = 'admin';
jest.unstable_mockModule('@/lib/auth/server-role', () => ({
  getServerSessionRole: async () => {
    if (serverRole instanceof Error) throw serverRole;
    return serverRole;
  },
}));

const {
  ACTIVE_ACCOUNT_KEY,
  activeAccountKeyForBrand,
  getActiveRole,
  getActiveAccountId,
  getActiveAccountStorageKey,
  isActiveAccountStorageKey,
  setActiveAccountId,
} = await import('../../lib/auth/accounts.js');

const originalLocalStorage = globalThis.localStorage;
const originalWindow = globalThis.window;

afterEach(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: originalLocalStorage,
  });
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: originalWindow,
  });
});

function installStorage(initial = {}) {
  const store = { ...initial };
  const events = [];
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      dispatchEvent(event) {
        events.push(event);
      },
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: key => store[key] ?? null,
      setItem: (key, value) => {
        store[key] = value;
      },
      removeItem: key => {
        delete store[key];
      },
    },
  });
  return { store, events };
}

function installBlockedStorage() {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      dispatchEvent: jest.fn(),
    },
  });
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => {
        throw new Error('storage blocked');
      },
      setItem: () => {
        throw new Error('storage blocked');
      },
      removeItem: () => {
        throw new Error('storage blocked');
      },
    },
  });
}

describe('active account brand-scoped storage', () => {
  beforeEach(() => {
    activeBrandId = 'brand-b';
    jest.clearAllMocks();
    dbMock.hasStore.mockReturnValue(true);
    dbMock.getAll.mockResolvedValue([]);
  });

  test('uses a brand-scoped active account key', () => {
    expect(activeAccountKeyForBrand('Brand B!')).toBe('rnd_active_account_id:brand-b');
    expect(isActiveAccountStorageKey('rnd_active_account_id:brand-b')).toBe(true);
    expect(isActiveAccountStorageKey('rnd_active_account_id:')).toBe(false);
    expect(getActiveAccountStorageKey()).toBe('rnd_active_account_id:brand-b');
  });

  test('reads scoped key before legacy key and ignores invalid ids', () => {
    installStorage({
      [ACTIVE_ACCOUNT_KEY]: '3',
      [activeAccountKeyForBrand('brand-b')]: '7',
      [activeAccountKeyForBrand('brand-c')]: 'bad',
    });

    expect(getActiveAccountId()).toBe(7);
    activeBrandId = 'brand-c';
    expect(getActiveAccountId()).toBeNull();
    activeBrandId = 'main';
    expect(getActiveAccountId()).toBe(3);
  });

  test('writes non-main brands only to their scoped key', () => {
    const { store, events } = installStorage({ [ACTIVE_ACCOUNT_KEY]: '3' });

    setActiveAccountId(8);

    expect(store[ACTIVE_ACCOUNT_KEY]).toBe('3');
    expect(store[activeAccountKeyForBrand('brand-b')]).toBe('8');
    expect(events.at(-1).detail).toMatchObject({
      brandId: 'brand-b',
      key: activeAccountKeyForBrand('brand-b'),
    });
  });

  test('mirrors main brand selection to the legacy key for backup compatibility', () => {
    activeBrandId = 'main';
    const { store } = installStorage();

    setActiveAccountId(2);

    expect(store[ACTIVE_ACCOUNT_KEY]).toBe('2');
    expect(store[activeAccountKeyForBrand('main')]).toBe('2');
  });

  test('storage 접근이 막히면 active account read/write가 안전하게 실패한다', () => {
    installBlockedStorage();

    expect(getActiveAccountId()).toBeNull();
    expect(setActiveAccountId(9)).toBe(false);
  });

  test('active role has no admin default and fails closed to viewer', async () => {
    installStorage();
    serverRole = 'admin';

    dbMock.getAll.mockResolvedValueOnce([]);
    await expect(getActiveRole()).resolves.toBe('viewer');

    dbMock.getAll.mockResolvedValueOnce([{ id: 1, role: 'admin' }]);
    await expect(getActiveRole()).resolves.toBe('viewer');

    dbMock.getAll.mockRejectedValueOnce(new Error('db down'));
    await expect(getActiveRole()).resolves.toBe('viewer');
  });

  test('active role is admin only when the server session and the chosen account are admin', async () => {
    installStorage({ [activeAccountKeyForBrand('brand-b')]: '1' });
    dbMock.getAll.mockResolvedValue([{ id: 1, role: 'admin' }]);

    serverRole = 'admin';
    await expect(getActiveRole()).resolves.toBe('admin');
    serverRole = 'viewer';
    await expect(getActiveRole()).resolves.toBe('viewer');
    serverRole = new Error('HTTP 401');
    await expect(getActiveRole()).resolves.toBe('viewer');
    serverRole = 'admin';
  });

  test('관리자 계정도 보기로 둔 메뉴에서는 편집 역할이 아니다', async () => {
    installStorage({ [activeAccountKeyForBrand('brand-b')]: '1' });
    dbMock.getAll.mockResolvedValue([
      { id: 1, role: 'admin', modulePermissions: [{ moduleId: 'rnd-promo', level: 'view' }] },
    ]);
    serverRole = 'admin';
    await expect(getActiveRole({ pathname: '/note/promo' })).resolves.toBe('viewer');
    await expect(getActiveRole({ pathname: '/note/journal' })).resolves.toBe('admin');
    await expect(getActiveRole({ pathname: '/note/promo', ignoreModule: true })).resolves.toBe(
      'admin'
    );
  });
});
