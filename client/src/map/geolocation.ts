import type { UserLocation } from './types';

function position(options: PositionOptions): Promise<UserLocation> {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(
      ({ coords }) =>
        resolve({
          lng: coords.longitude,
          lat: coords.latitude,
          accuracy: coords.accuracy,
          heading: coords.heading,
        }),
      reject,
      options,
    );
  });
}

/**
 * Asks the browser for the current position. Rejects if unavailable or denied.
 *
 * Tries the quick network/cached fix first: GPS-only requests often time out on laptops and
 * indoors, which would leave the map where it was. Falls back to a high-accuracy fix.
 */
export async function getCurrentLocation(): Promise<UserLocation> {
  if (!('geolocation' in navigator)) throw new Error('Geolocation is not available');
  let location: UserLocation;
  try {
    location = await position({ enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 });
  } catch (error) {
    // A refusal won't change by asking again.
    if ((error as GeolocationPositionError).code === 1) throw error;
    location = await position({ enableHighAccuracy: true, timeout: 15_000 });
  }
  remember(LOCATED_KEY, '1');
  return location;
}

const LOCATED_KEY = 'locatedBefore';
const AUTO_KEY = 'autoLocate';

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable (private mode etc.)
  }
}

function recall(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Whether the "find me when the app opens" setting is on (it is, unless switched off). */
export function isAutoLocateEnabled(): boolean {
  return recall(AUTO_KEY) !== 'off';
}

export function setAutoLocateEnabled(enabled: boolean) {
  remember(AUTO_KEY, enabled ? 'on' : 'off');
}

/**
 * True when the app may look for the user's position on its own, without a prompt: the setting
 * is on and the user already allowed it. The Permissions API answers that where it exists; in
 * browsers without it (older Safari, some in-app webviews) a successful fix on an earlier visit
 * stands in for the permission.
 */
export async function canLocateSilently(): Promise<boolean> {
  if (!isAutoLocateEnabled() || !('geolocation' in navigator)) return false;
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    return status.state === 'granted';
  } catch {
    return recall(LOCATED_KEY) === '1';
  }
}
