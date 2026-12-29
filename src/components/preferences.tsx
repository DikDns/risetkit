"use client";

import { createContext, useCallback, useContext, useSyncExternalStore, type ReactNode } from "react";

type Theme = "dark" | "light";
const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void } | null>(null);
const themeListeners = new Set<() => void>();

function subscribeTheme(listener: () => void) {
  themeListeners.add(listener);
  return () => {
    themeListeners.delete(listener);
  };
}

function getClientThemeSnapshot(): Theme {
  return document.documentElement.classList.contains("light") ? "light" : "dark";
}

export function writePreference(name: "risetkit_theme" | "risetkit_sidebar", value: string) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export function ThemeProvider({ initialTheme = "dark", children }: { initialTheme?: Theme; children: ReactNode }) {
  const theme = useSyncExternalStore(
    subscribeTheme,
    getClientThemeSnapshot,
    () => initialTheme,
  );

  const applyTheme = useCallback((value: Theme) => {
    document.documentElement.classList.toggle("light", value === "light");
    document.documentElement.classList.toggle("dark", value === "dark");
    writePreference("risetkit_theme", value);
    for (const listener of themeListeners) {
      listener();
    }
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme: applyTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function ThemeToggle() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("ThemeToggle requires ThemeProvider");
  const { theme, setTheme } = context;

  return (
    <div
      role="group"
      aria-label="Color theme"
      className="inline-flex shrink-0 gap-0.5 rounded border border-border-rule bg-bg-frame p-0.5"
    >
      {(["dark", "light"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          onClick={() => setTheme(value)}
          className="rounded-[3px] border border-transparent px-2.5 py-1 text-[12px]/[1.2] font-medium text-text-muted capitalize transition-colors hover:text-text-primary aria-pressed:border-border-rule aria-pressed:bg-bg-workplane aria-pressed:text-text-primary"
        >
          {value}
        </button>
      ))}
    </div>
  );
}
