import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import type { SearchResult } from "../../api/coaching";
import type { Profile } from "../../api/student";
import { DOCK_PAGES, PAGES, type Page } from "../pageList";
import { useTheme } from "../theme";
import {
  FlameIcon,
  MenuIcon,
  MoonIcon,
  SearchIcon,
  SparkleIcon,
  SunIcon,
} from "../ui/Icons";
import { AccountMenu } from "./AccountMenu";
import { SearchWindow } from "./SearchWindow";
import "./shell.css";

/** A soft light follows the mouse over the card under it. */
function lightCard(event: PointerEvent<HTMLElement>) {
  if (!(event.target instanceof Element)) return;
  const card = event.target.closest<HTMLElement>(".pg-card, .pg-stat");
  if (!card) return;
  const box = card.getBoundingClientRect();
  card.style.setProperty("--light-x", `${event.clientX - box.left}px`);
  card.style.setProperty("--light-y", `${event.clientY - box.top}px`);
}

export function WorkspaceShell({
  token,
  profile,
  roleName,
  streak,
  page,
  onOpen,
  onFind,
  onSignOut,
  children,
}: {
  token: string;
  profile: Profile;
  roleName: string;
  /** Days in a row with an interview. */
  streak: number;
  page: Page;
  onOpen: (page: Page) => void;
  onFind: (result: SearchResult) => void;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const [searching, setSearching] = useState(false);
  const { theme, toggle } = useTheme();
  const area = useRef<HTMLDivElement>(null);
  const here = DOCK_PAGES.findIndex(({ id }) => id === page);

  useEffect(() => {
    if (area.current) area.current.scrollTop = 0;
  }, [page]);
  useEffect(() => {
    const search = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey))
        return;
      // Not while an interview or another window covers the pages.
      if (area.current?.closest("[inert]") || document.querySelector("dialog"))
        return;
      event.preventDefault();
      setSearching(true);
    };
    window.addEventListener("keydown", search);
    return () => window.removeEventListener("keydown", search);
  }, []);

  return (
    <div className="student-dashboard ws" ref={area} onPointerMove={lightCard}>
      <div className="ws-sky" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <header className="ws-top">
        <div className="ws-brand">
          <SparkleIcon size={22} /> <span>CareerPilot</span>
        </div>
        <button
          type="button"
          className="ws-search"
          aria-keyshortcuts="Control+K"
          onClick={() => setSearching(true)}
        >
          <SearchIcon size={17} /> <span>Search</span>
          <kbd aria-hidden="true">Ctrl K</kbd>
        </button>
        <div className="ws-tools">
          {streak > 0 && (
            <span className="ws-streak">
              <FlameIcon size={16} /> {streak} {streak === 1 ? "day" : "days"}
              <span> in a row</span>
            </span>
          )}
          <button
            type="button"
            className="ws-round"
            aria-label={
              theme === "light" ? "Use dark colours" : "Use light colours"
            }
            onClick={toggle}
          >
            {theme === "light" ? <MoonIcon size={19} /> : <SunIcon size={19} />}
          </button>
          <AccountMenu
            profile={profile}
            roleName={roleName}
            page={page}
            onOpen={onOpen}
            onSignOut={onSignOut}
          />
        </div>
      </header>
      <main className="ws-main">{children}</main>
      <nav
        className="ws-dock"
        aria-label="Main"
        style={{ "--here": here } as CSSProperties}
      >
        {here >= 0 && <i aria-hidden="true" />}
        {DOCK_PAGES.map(({ id, short, phone }) => {
          const { Icon, label } = PAGES.find((item) => item.id === id)!;
          return (
            <button
              key={id}
              type="button"
              className={phone ? undefined : "ws-wide"}
              aria-label={label}
              aria-current={page === id ? "page" : undefined}
              onClick={() => onOpen(id)}
            >
              <Icon size={22} />
              <span>{label}</span>
              <small>{short}</small>
            </button>
          );
        })}
        <button
          type="button"
          aria-label="All pages"
          onClick={() => setSearching(true)}
        >
          <MenuIcon size={22} />
          <span>All pages</span>
          <small>All pages</small>
        </button>
      </nav>
      {searching && (
        <SearchWindow
          token={token}
          onOpen={onOpen}
          onFind={onFind}
          onClose={() => setSearching(false)}
        />
      )}
    </div>
  );
}
