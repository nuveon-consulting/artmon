import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { ResolvedTheme, ThemePreference, ThemeState } from "../electron/types";

interface ThemeContextValue extends ThemeState {
  setPreference: (preference: ThemePreference) => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function applyResolvedTheme(resolved: ResolvedTheme): void {
  document.documentElement.classList.toggle("dark", resolved === "dark");
  document.documentElement.style.colorScheme = resolved;
}

function initialThemeState(): ThemeState {
  return {
    preference: "system",
    resolved: document.documentElement.classList.contains("dark") ? "dark" : "light",
  };
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<ThemeState>(initialThemeState);

  useEffect(() => {
    let cancelled = false;
    void window.artmon.themeState().then((next) => {
      if (!cancelled) {
        applyResolvedTheme(next.resolved);
        setState(next);
      }
    });
    const unsubscribe = window.artmon.onThemeChanged((next) => {
      applyResolvedTheme(next.resolved);
      setState(next);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({
      ...state,
      setPreference: async (preference) => {
        const next = await window.artmon.setTheme(preference);
        applyResolvedTheme(next.resolved);
        setState(next);
      },
    }),
    [state],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const value = useContext(ThemeContext);
  if (!value) {
    throw new Error("ThemeProvider is missing");
  }
  return value;
}
