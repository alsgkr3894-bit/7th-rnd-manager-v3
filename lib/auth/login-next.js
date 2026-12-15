export function safeNextPath(value) {
  const path = String(value ?? '');
  if (!path.startsWith('/') || path.startsWith('//') || /[\\\u0000-\u001f\u007f]/.test(path)) {
    return '/';
  }
  if (new URL(path, 'http://same.invalid').host !== 'same.invalid') return '/';
  if (path === '/login' || path.startsWith('/login?') || path.startsWith('/login/')) return '/';
  return path;
}
