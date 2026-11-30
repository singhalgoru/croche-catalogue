import { useEffect, useState } from 'react';
import { isSupabaseConfigured } from '../lib/supabaseConfig';
import { defaultSpotlightSettings, fetchSpotlightSettings, type SpotlightSettings } from '../services/spotlightSettings';

export function useSpotlightSettings(initial?: SpotlightSettings) {
  const [settings, setSettings] = useState(initial ?? defaultSpotlightSettings);
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    let pending = false;
    const refresh = () => {
      if (pending || document.visibilityState !== 'visible' || !navigator.onLine) return;
      pending = true;
      void fetchSpotlightSettings().then(value => {
        if (active) setSettings(value);
      }, error => {
        console.error('Unable to refresh homepage spotlight settings:', error);
      }).finally(() => { pending = false; });
    };
    refresh();
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = window.setInterval(refresh, 60_000);
    return () => {
      active = false;
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
      window.clearInterval(timer);
    };
  }, []);
  return settings;
}
