import { useState } from "react";
import { sweep } from "./motion";

export type Theme = "dark" | "light";
const KEY = "careerpilot.theme";

const saved = (): Theme => {
  try {
    return window.localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark"; // Storage can be blocked.
  }
};
const apply = (theme: Theme) => {
  document.documentElement.dataset.theme = theme;
};

/** Called before the first render, so the page never flashes the other theme. */
export const startTheme = () => apply(saved());

export function useTheme() {
  const [theme, setTheme] = useState(saved);
  const toggle = () => {
    const next = theme === "light" ? "dark" : "light";
    try {
      window.localStorage.setItem(KEY, next);
    } catch {
      // The choice then lasts until the page is closed.
    }
    sweep(() => {
      apply(next);
      setTheme(next);
    });
  };
  return { theme, toggle };
}
