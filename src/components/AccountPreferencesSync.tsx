import { useEffect, useRef } from 'react';
import { useAuth } from '../lib/AuthContext';
import { useTheme } from '../lib/ThemeContext';
import { SUPPORTED_LANGUAGES, useLanguage } from '../lib/LanguageContext';
import { saveOwnPreferences } from '../lib/ownPreferences';
import { resolveAccountPreferences } from '../lib/accountPreferences';
import { adoptAccountAccessibility, onAccessibilityPicked, parseAccountAccessibility, settleAccountAccessibility } from '../lib/accountAccessibility';
import { onContentQualityPicked, saveAccountContentQuality, settleAccountContentQuality } from '../lib/accountContentQuality';
import { isTheme } from '../lib/themeModes';

/**
 * Applies the signed-in account's saved theme and language to this device.
 *
 * Renders nothing. It sits inside AuthProvider (so it can read the loaded profile) and
 * below ThemeProvider/LanguageProvider (so it can drive them) — which is the reason this is
 * a component and not an effect inside either provider: both of those are mounted ABOVE
 * AuthProvider and cannot see the profile. See lib/accountPreferences.ts for the rule.
 *
 * Applied once per account, not on every profile reload: the account is the source of truth
 * when a session begins, and from then on the user's own choice on this device is. Re-applying
 * later would race a theme the user just switched against a profile that has not caught up. Only
 * the look is re-read afterwards, when the tab comes back into view (below), so a look chosen in
 * HIMMIH Business or Ads arrives here.
 */
export function AccountPreferencesSync() {
  const { profile, refreshProfile } = useAuth();
  const { adoptTheme } = useTheme();
  const { language, adoptLanguage } = useLanguage();
  const appliedForRef = useRef<string | null>(null);
  const profileId: string | null = profile?.id ?? null;

  useEffect(() => {
    if (!profileId) {
      // Signed out: the next sign-in — even by the same account — applies again.
      appliedForRef.current = null;
      return;
    }
    if (appliedForRef.current === profileId) return;
    appliedForRef.current = profileId;

    const decision = resolveAccountPreferences(profile, language, SUPPORTED_LANGUAGES);
    if (decision.theme) adoptTheme(decision.theme);
    if (decision.language) adoptLanguage(decision.language);
    if (decision.saveLanguage) {
      // No explicit preference yet — e.g. right after signup. Keep the browser-detected
      // language already applied for this visitor and save it to the profile so it carries
      // over to logins from other devices.
      saveOwnPreferences({ preferred_language: decision.saveLanguage });
    }
    // Acessibilidade, the same way (accountAccessibility.ts): the account's choices are applied here; an
    // account that never saved any receives this device's, when they are not the defaults.
    const deviceChoices = settleAccountAccessibility(profile?.accessibility);
    if (deviceChoices) saveOwnPreferences({ accessibility: deviceChoices });
    const contentQuality = settleAccountContentQuality(profile?.content_quality);
    if (contentQuality) saveAccountContentQuality(contentQuality);
    // Keyed on the account id alone, deliberately: `profile` gets a new object whenever it is
    // reloaded and `language` changes whenever the user switches it — neither is a new session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profileId]);

  // The look also follows the account while the page is open (the owner, 2026-11-07: Business and Ads
  // always show the account's look, and a look chosen there changes the account). A tab that comes
  // back into view reloads the profile the session already keeps (at most once a minute) and adopts
  // the account's look from it — only from that reload, so no other profile reload can undo a look
  // the reader has just chosen here.
  const followPending = useRef(false);
  useEffect(() => {
    if (!profileId) return undefined;
    let last = Date.now();
    const follow = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 60_000) return;
      last = Date.now();
      followPending.current = true;
      void refreshProfile().catch(() => { followPending.current = false; });
    };
    document.addEventListener('visibilitychange', follow);
    return () => document.removeEventListener('visibilitychange', follow);
  }, [profileId]); // eslint-disable-line react-hooks/exhaustive-deps
  const accountTheme = profile?.theme;
  const accountAccessibility = profile?.accessibility;
  useEffect(() => {
    if (!followPending.current) return;
    followPending.current = false;
    if (isTheme(accountTheme)) adoptTheme(accountTheme);
    // Acessibilidade chosen in Business or Ads arrives the same way.
    const fromAccount = parseAccountAccessibility(accountAccessibility);
    if (fromAccount) adoptAccountAccessibility(fromAccount);
  }, [accountTheme, JSON.stringify(accountAccessibility ?? null)]); // eslint-disable-line react-hooks/exhaustive-deps

  // A choice made in Settings › Acessibilidade is saved to the account while signed in.
  useEffect(() => {
    if (!profileId) return undefined;
    return onAccessibilityPicked((choices) => saveOwnPreferences({ accessibility: choices }));
  }, [profileId]);

  useEffect(() => {
    if (!profileId) return undefined;
    return onContentQualityPicked(saveAccountContentQuality);
  }, [profileId]);

  return null;
}
