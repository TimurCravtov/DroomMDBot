import type { UserLocation } from './types';

type LocationManager = NonNullable<NonNullable<Window['Telegram']>['WebApp']>['LocationManager'];

/** Telegram's location API, when this page runs inside Telegram and the app offers it (8.0+). */
function telegramLocation(): LocationManager {
  const app = window.Telegram?.WebApp;
  return app?.initData ? app.LocationManager : undefined;
}

/** Waits for the manager to be ready; it may never answer on a client that only pretends. */
function ready(manager: NonNullable<LocationManager>): Promise<void> {
  return new Promise((resolve, reject) => {
    if (manager.isInited) return resolve();
    const timer = setTimeout(() => reject(new Error('Telegram location did not start')), 5_000);
    manager.init(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function telegramPosition(manager: NonNullable<LocationManager>): Promise<UserLocation> {
  await ready(manager);
  if (!manager.isLocationAvailable) throw new Error('Location is not available');
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Telegram gave no location')), 20_000);
    manager.getLocation((data) => {
      clearTimeout(timer);
      if (!data) return reject(new Error('Location access was denied'));
      resolve({
        lng: data.longitude,
        lat: data.latitude,
        accuracy: data.horizontal_accuracy ?? 0,
        heading: data.course ?? null,
      });
    });
  });
}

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
  const telegram = telegramLocation();
  let location: UserLocation;
  if (telegram) {
    // Inside Telegram its own API holds the permission; the browser's does not stay granted.
    location = await telegramPosition(telegram);
  } else {
    if (!('geolocation' in navigator)) throw new Error('Geolocation is not available');
    try {
      location = await position({ enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 });
    } catch (error) {
      // A refusal won't change by asking again.
      if ((error as GeolocationPositionError).code === 1) throw error;
      location = await position({ enableHighAccuracy: true, timeout: 15_000 });
    }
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
 * is on and the user already allowed it. Inside Telegram its location API says so; elsewhere the
 * Permissions API answers that where it exists, and in browsers without it (older Safari, some
 * in-app webviews) a successful fix on an earlier visit stands in for the permission.
 */
export async function canLocateSilently(): Promise<boolean> {
  if (!isAutoLocateEnabled()) return false;

  const telegram = telegramLocation();
  if (telegram) {
    try {
      await ready(telegram);
    } catch {
      return false;
    }
    return telegram.isLocationAvailable && telegram.isAccessGranted;
  }
  // Inside an older Telegram, whose web view does not report the permission: only a fix on an
  // earlier visit says it was allowed.
  if (window.Telegram?.WebApp?.initData) return recall(LOCATED_KEY) === '1';

  if (!('geolocation' in navigator)) return false;
  try {
    const status = await navigator.permissions.query({ name: 'geolocation' });
    return status.state === 'granted';
  } catch {
    return recall(LOCATED_KEY) === '1';
  }
}
