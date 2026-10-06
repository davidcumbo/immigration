import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from './supabase';

export type Theme = 'dark' | 'light';

interface ThemeContextType {
  theme: Theme;
  /** The user's own choice: applies it here AND saves it to the account. */
  setTheme: (theme: Theme) => void;
  /** Applies a theme that came FROM the account. Never writes back — see AccountPreferencesSync. */
  adoptTheme: (theme: Theme) => void;
}

const ThemeContext = createContext<ThemeContextType | null>(null);

export const ThemeProvider = ({ children }: { children: React.ReactNode }) => {
  // localStorage keeps the choice instant on this browser (no flash before the
  // DB round-trip resolves); profiles.theme is the source of truth that follows
  // the account to a new browser or device — same pattern as preferred_language.
  const [theme, setTheme] = useState<Theme>(() => {
    const stored = localStorage.getItem('theme') as Theme | null;
    return stored === 'light' || stored === 'dark' ? stored : 'dark';
  });

  useEffect(() => {
    localStorage.setItem('theme', theme);
    // Add transition class before changing theme for smooth animation
    document.documentElement.classList.add('theme-transitioning');
    document.documentElement.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]')
      // Dark mode's browser chrome matches the black header bar, not the card grey.
      ?.setAttribute('content', theme === 'light' ? '#F5F5F2' : '#000000');
    // Remove transition class after animation completes to avoid transition on initial load
    const timer = setTimeout(() => {
      document.documentElement.classList.remove('theme-transitioning');
    }, 300);
    return () => clearTimeout(timer);
  }, [theme]);

  // The account's saved theme is NOT fetched here. It arrives with the profile the session
  // already loads, and components/AccountPreferencesSync.tsx hands it to `adoptTheme` —
  // this provider used to ask the Auth server who the user was and then read one column of
  // `profiles`, at every startup, to learn something AuthContext was about to have anyway.

  // Save the theme to the account so it follows the user to any other browser/device.
  const setThemeWithSync = (next: Theme) => {
    setTheme(next);
    // getSession() reads the stored session; getUser() is a round trip to the Auth server,
    // and all this needs is the id.
    supabase.auth.getSession().then(({ data: { session } }) => {
      const userId = session?.user?.id;
      if (!userId) return;
      supabase.from('profiles').update({ theme: next }).eq('id', userId)
        .then(({ error }) => { if (error) console.debug('Could not save theme preference to database'); });
    });
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme: setThemeWithSync, adoptTheme: setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
};

export const useTheme = () => {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
};
