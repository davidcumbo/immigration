import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase } from './supabase';

export type Theme = 'dark' | 'light';

interface ThemeContextType {
  theme: Theme;
  setTheme: (theme: Theme) => void;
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

  // Load the account's saved theme when a session exists, overriding whatever
  // this particular browser had stored.
  useEffect(() => {
    const loadUserTheme = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const { data: profile } = await supabase
          .from('profiles')
          .select('theme')
          .eq('id', user.id)
          .single();
        if (profile?.theme === 'light' || profile?.theme === 'dark') {
          setTheme(profile.theme);
        }
      } catch (err) {
        console.debug('Could not load user theme preference');
      }
    };
    loadUserTheme();
  }, []);

  // Save the theme to the account so it follows the user to any other browser/device.
  const setThemeWithSync = (next: Theme) => {
    setTheme(next);
    supabase.auth.getUser().then(({ data: { user } }) => {
      if (!user) return;
      supabase.from('profiles').update({ theme: next }).eq('id', user.id)
        .then(({ error }) => { if (error) console.debug('Could not save theme preference to database'); });
    });
  };

  return (
    <ThemeContext.Provider value={{ theme, setTheme: setThemeWithSync }}>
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
