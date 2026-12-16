/**
 * lib/server/login-guard.js — 서버 로그인 실패 제한
 *
 * 운영 PC(루프백)는 한 묶음으로 센다. 5회 연속 실패하면 15분 동안 맞는 비밀번호도 받지 않는다.
 * RND_ALLOW_LAN=1일 때 다른 PC는 접속 주소별로 따로 세어 한 PC의 실패가 운영 PC를 잠그지 않게 하고,
 * 주소를 바꿔 가며 시도하는 것은 LAN 전체 실패 수(MAX_LAN_LOGIN_FAILURES)로 막는다.
 * 값은 인증 상태 파일에 남겨 서버를 다시 시작해도 풀리지 않는다.
 */
import { readAuthState, writeAuthState } from './auth-state';

export const MAX_LOGIN_FAILURES = 5;
export const LOGIN_LOCK_MS = 15 * 60 * 1000;

export class LoginLockedError extends Error {
  constructor(remainingMs) {
    const minutes = Math.max(1, Math.ceil(remainingMs / 60000));
    super(`로그인 시도가 너무 많습니다. 약 ${minutes}분 후 다시 시도해 주세요.`);
    this.name = 'LoginLockedError';
    this.retryAfterSeconds = Math.max(1, Math.ceil(remainingMs / 1000));
  }
}

export class LoginFailedError extends Error {
  constructor(message) {
    super(message);
    this.name = 'LoginFailedError';
  }
}

function currentGuard(state, now) {
  const failures = Number(state.loginGuard?.failures) || 0;
  const lockedUntil = Number(state.loginGuard?.lockedUntil) || 0;
  const lastFailureAt = Number(state.loginGuard?.lastFailureAt) || 0;
  if (lockedUntil > now) return { failures, lockedUntil, lastFailureAt };
  // 잠금이 끝났거나 마지막 실패가 오래됐으면 처음부터 센다
  if (lockedUntil || now - lastFailureAt >= LOGIN_LOCK_MS) {
    return { failures: 0, lockedUntil: 0, lastFailureAt: 0 };
  }
  return { failures, lockedUntil, lastFailureAt };
}

export const LOCAL_LOGIN_CLIENT = 'local';
export const MAX_LAN_LOGIN_FAILURES = 10;
const MAX_LAN_CLIENTS = 100;

function lanGuardOf(state) {
  const guard = state.lanLoginGuard;
  return {
    clients: guard?.clients && typeof guard.clients === 'object' ? guard.clients : {},
    total: guard?.total ?? null,
  };
}

function lanLockedUntil(state, clientKey, now) {
  const { clients, total } = lanGuardOf(state);
  return Math.max(
    currentGuard({ loginGuard: clients[clientKey] }, now).lockedUntil,
    currentGuard({ loginGuard: total }, now).lockedUntil
  );
}

export function assertLoginAllowed(now = Date.now(), clientKey = LOCAL_LOGIN_CLIENT) {
  const state = readAuthState();
  const lockedUntil =
    clientKey === LOCAL_LOGIN_CLIENT
      ? currentGuard(state, now).lockedUntil
      : lanLockedUntil(state, clientKey, now);
  if (lockedUntil > now) throw new LoginLockedError(lockedUntil - now);
}

function nextFailure(guard, now, limit) {
  const failures = currentGuard({ loginGuard: guard }, now).failures + 1;
  return { failures, lockedUntil: failures >= limit ? now + LOGIN_LOCK_MS : 0, lastFailureAt: now };
}

function recordLanFailure(state, clientKey, now) {
  const { clients, total } = lanGuardOf(state);
  const client = nextFailure(clients[clientKey], now, MAX_LOGIN_FAILURES);
  const nextTotal = nextFailure(total, now, MAX_LAN_LOGIN_FAILURES);
  const kept = Object.entries(clients)
    .filter(
      ([key, guard]) => key !== clientKey && currentGuard({ loginGuard: guard }, now).failures
    )
    .sort(([, a], [, b]) => b.lastFailureAt - a.lastFailureAt)
    .slice(0, MAX_LAN_CLIENTS - 1);
  writeAuthState({
    ...state,
    lanLoginGuard: {
      clients: { ...Object.fromEntries(kept), [clientKey]: client },
      total: nextTotal,
    },
  });
  return {
    failures: client.failures,
    lockedUntil: Math.max(client.lockedUntil, nextTotal.lockedUntil),
  };
}

/** 실패를 기록하고 던진다 — 마지막 기회였으면 잠금 오류를, 아니면 남은 횟수를 알린다. */
export function rejectLogin(
  reason = '비밀번호가 올바르지 않습니다.',
  now = Date.now(),
  clientKey = LOCAL_LOGIN_CLIENT
) {
  const state = readAuthState();
  let failures;
  let lockedUntil;
  if (clientKey === LOCAL_LOGIN_CLIENT) {
    ({ failures, lockedUntil } = nextFailure(state.loginGuard, now, MAX_LOGIN_FAILURES));
    writeAuthState({ ...state, loginGuard: { failures, lockedUntil, lastFailureAt: now } });
  } else {
    ({ failures, lockedUntil } = recordLanFailure(state, clientKey, now));
  }
  if (lockedUntil) throw new LoginLockedError(lockedUntil - now);
  throw new LoginFailedError(`${reason} (${MAX_LOGIN_FAILURES - failures}회 남음)`);
}

export function clearLoginFailures(clientKey = LOCAL_LOGIN_CLIENT) {
  const state = readAuthState();
  if (clientKey === LOCAL_LOGIN_CLIENT) {
    if (!state.loginGuard) return;
    const { loginGuard, ...rest } = state;
    writeAuthState(rest);
    return;
  }
  const { clients, total } = lanGuardOf(state);
  if (!clients[clientKey]) return;
  const { [clientKey]: cleared, ...others } = clients;
  writeAuthState({ ...state, lanLoginGuard: { clients: others, total } });
}
