export function pickSavedReportOpts(initialOpts, savedOpts) {
  if (!savedOpts || typeof savedOpts !== 'object' || Array.isArray(savedOpts)) return {};
  const picked = {};
  for (const [key, value] of Object.entries(initialOpts || {})) {
    if (typeof value === 'boolean' && typeof savedOpts[key] === 'boolean') {
      picked[key] = savedOpts[key];
    }
  }
  return picked;
}

export function booleanReportOpts(opts) {
  return Object.fromEntries(Object.entries(opts || {}).filter(([, v]) => typeof v === 'boolean'));
}
