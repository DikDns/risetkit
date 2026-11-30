"use client";

import { createContext, useContext, useState, type ReactNode } from "react";

type Theme = "dark" | "light";
const ThemeContext = createContext<{ theme: Theme; setTheme: (theme: Theme) => void } | null>(null);

export function writePreference(name: "risetkit_theme" | "risetkit_sidebar", value: string) {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${value}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
}

export function ThemeProvider({ initialTheme, children }: { initialTheme: Theme; children: ReactNode }) {
  const [theme, setTheme] = useState(initialTheme);

  function applyTheme(value: Theme) {
    document.documentElement.classList.toggle("light", value === "light");
    document.documentElement.classList.toggle("dark", value === "dark");
    writePreference("risetkit_theme", value);
    setTheme(value);
  }

  return <ThemeContext.Provider value={{ theme, setTheme: applyTheme }}>{children}</ThemeContext.Provider>;
}

export function ThemeToggle() {
  const context = useContext(ThemeContext);
  if (!context) throw new Error("ThemeToggle requires ThemeProvider");
  const { theme, setTheme } = context;

  return (
    <div role="group" aria-label="Color theme" className="inline-flex shrink-0 gap-0.5 rounded-md border border-border-hairline bg-bg-canvas p-1">
      {(["dark", "light"] as const).map((value) => (
        <button
          key={value}
          type="button"
          aria-pressed={theme === value}
          onClick={() => setTheme(value)}
          className="rounded px-2.5 py-1 text-xs text-text-muted capitalize transition-colors hover:text-text-primary aria-pressed:bg-accent-primary aria-pressed:text-accent-on-primary"
        >
          {value}
        </button>
      ))}
    </div>
  );
}
