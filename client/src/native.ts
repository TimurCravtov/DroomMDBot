/**
 * Small bridges to the host this page runs in (Telegram's Mini App shell, or the phone's
 * browser), so the app looks and feels like it belongs there. Every call is a no-op where the
 * host does not offer the feature.
 */

const LIGHT = '#f7f7f7';
const DARK = '#121212';

/** Paints the browser's address bar and Telegram's header with the app's own background. */
export function syncChromeColors(dark: boolean) {
  const color = dark ? DARK : LIGHT;

  // The static tags in index.html follow the system theme; one tag that follows the app's own
  // choice replaces them, so the manual "dark" or "light" setting is honoured too.
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.remove());
  const meta = document.createElement('meta');
  meta.name = 'theme-color';
  meta.content = color;
  document.head.appendChild(meta);

  const app = window.Telegram?.WebApp;
  try {
    app?.setHeaderColor?.(color);
    app?.setBackgroundColor?.(color);
  } catch {
    // An older client that does not know the call (or the colour format).
  }
}

/** Keeps a downward drag on the map from closing the Mini App. */
export function lockTelegramSwipe() {
  try {
    window.Telegram?.WebApp?.disableVerticalSwipes?.();
  } catch {
    // Not supported by this Telegram version.
  }
}

export type Haptic = 'select' | 'tap' | 'success' | 'warning';

/** A light tick: Telegram's haptic engine inside Telegram, a short buzz on Android, nothing else. */
export function haptic(kind: Haptic = 'tap') {
  try {
    const feedback = window.Telegram?.WebApp?.HapticFeedback;
    if (feedback) {
      if (kind === 'select') feedback.selectionChanged();
      else if (kind === 'tap') feedback.impactOccurred('light');
      else feedback.notificationOccurred(kind);
      return;
    }
    navigator.vibrate?.(kind === 'tap' || kind === 'select' ? 8 : [12, 40, 12]);
  } catch {
    // Vibration may be blocked until the user has touched the page.
  }
}
