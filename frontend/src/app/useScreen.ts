import { useEffect, useState } from "react";
import { moveTo } from "./motion";
import { PAGES, type Page } from "./pageList";

export type Screen = Page | "interview" | "history";
const SCREENS: readonly Screen[] = [
  ...PAGES.map((page) => page.id),
  "interview",
  "history",
];

const fromAddress = (): Screen =>
  SCREENS.find((screen) => window.location.hash === `#${screen}`) ?? "home";

/** The open screen, kept in the address so Back, reload and bookmarks work. */
export function useScreen() {
  const [screen, setScreen] = useState(fromAddress);
  /** The page underneath an interview or the history. */
  const [view, setView] = useState<Page>("home");
  if (screen !== "interview" && screen !== "history" && screen !== view)
    setView(screen);

  useEffect(() => {
    const follow = () => moveTo(() => setScreen(fromAddress()));
    window.addEventListener("popstate", follow);
    return () => window.removeEventListener("popstate", follow);
  }, []);

  const open = (next: Screen) => {
    const hash = next === "home" ? "#dashboard" : `#${next}`;
    if (window.location.hash !== hash) window.history.pushState(null, "", hash);
    setScreen(next);
  };
  return { screen, view, open };
}
