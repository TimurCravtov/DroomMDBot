import { useEffect } from 'react';
import { useI18n } from '../i18n';
import { useTransportClient } from '../api/context';

const SYNCED_KEY = 'languageSynced';

/**
 * Inside Telegram, tells the server which language the user picked in the settings, so the bot's
 * replies (to a route number, say) use it too. Sent when the choice changes, not on every start.
 */
export function useLanguageSync() {
  const client = useTransportClient();
  const { preference } = useI18n();

  useEffect(() => {
    // Only people who came through the bot have anything to sync.
    if (!window.Telegram?.WebApp?.initData) return;
    let synced: string | null = null;
    try {
      synced = localStorage.getItem(SYNCED_KEY);
    } catch {
      // storage unavailable: send it every time
    }
    // Nothing sent yet means the server holds no choice, which is what "auto" says as well.
    if ((synced ?? 'auto') === preference) return;
    client.setLanguage(preference).then(
      () => {
        try {
          localStorage.setItem(SYNCED_KEY, preference);
        } catch {
          // ignore
        }
      },
      () => {}, // not signed in or the server is down: the bot falls back to Telegram's language
    );
  }, [client, preference]);
}
