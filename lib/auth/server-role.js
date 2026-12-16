import { fetchAppJson } from '@/lib/session';

export const SESSION_ME_PATH = '/api/auth/session?me=1';

let pending = null;

export function getServerSession() {
  if (!pending) {
    pending = fetchAppJson(SESSION_ME_PATH).then(
      payload => ({
        role: payload?.role === 'admin' ? 'admin' : 'viewer',
        remember: payload?.remember === true,
        viewerPasswordConfigured: payload?.viewerPasswordConfigured === true,
      }),
      error => {
        pending = null;
        throw error;
      }
    );
  }
  return pending;
}

export async function getServerSessionRole() {
  return (await getServerSession()).role;
}

export function forgetServerSession() {
  pending = null;
}
