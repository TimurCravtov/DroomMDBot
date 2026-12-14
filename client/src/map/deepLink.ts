/**
 * Routes named in the page's address (`?routes=12,34`), which the Telegram bot puts in its
 * "open on the map" buttons. Only plausible route ids are kept; unknown ones are harmless and
 * dropped later when the route list is matched.
 */
export function routeIdsFromUrl(search: string = window.location.search): string[] {
  const raw = new URLSearchParams(search).get('routes') ?? '';
  const ids = raw
    .split(',')
    .map((id) => id.trim())
    .filter((id) => /^[\w.-]{1,64}$/.test(id));
  return [...new Set(ids)].slice(0, 20);
}
