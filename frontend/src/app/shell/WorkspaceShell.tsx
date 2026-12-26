import { useEffect, useRef, useState, type ReactNode } from "react";
import type { SearchResult } from "../../api/coaching";
import type { Profile } from "../../api/student";
import { PAGES, PHONE_PAGES, type Page } from "../pageList";
import { MenuIcon, SignOutIcon, SparkleIcon } from "../ui/Icons";
import { WorkspaceSearch } from "./WorkspaceSearch";
import "./shell.css";

export function WorkspaceShell({
  token,
  profile,
  roleName,
  page,
  onOpen,
  onFind,
  onSignOut,
  children,
}: {
  token: string;
  profile: Profile;
  roleName: string;
  page: Page;
  onOpen: (page: Page) => void;
  onFind: (result: SearchResult) => void;
  onSignOut: () => void;
  children: ReactNode;
}) {
  const [menu, setMenu] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (area.current) area.current.scrollTop = 0;
  }, [page]);
  const open = (next: Page) => {
    setMenu(false);
    onOpen(next);
  };

  return (
    <div className="student-dashboard ws" ref={area}>
      <aside
        className={menu ? "ws-side open" : "ws-side"}
        aria-label="CareerPilot"
        onKeyDown={(event) => {
          if (event.key === "Escape") setMenu(false);
        }}
      >
        <div className="ws-brand">
          <SparkleIcon size={22} /> CareerPilot
        </div>
        <nav id="all-pages" aria-label="All pages">
          {PAGES.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              aria-current={page === id ? "page" : undefined}
              onClick={() => open(id)}
            >
              <Icon size={18} /> {label}
            </button>
          ))}
        </nav>
        <button type="button" className="ws-signout" onClick={onSignOut}>
          <SignOutIcon size={18} /> Sign out
        </button>
      </aside>
      <div className="ws-content">
        <header className="ws-top">
          <button
            type="button"
            className="ws-menu"
            aria-label="All pages"
            aria-expanded={menu}
            aria-controls="all-pages"
            onClick={() => setMenu((value) => !value)}
          >
            <MenuIcon size={20} />
          </button>
          <WorkspaceSearch token={token} onOpen={open} onFind={onFind} />
          <div className="ws-person">
            <div>
              <strong>{profile.display_name}</strong>
              <small>{roleName || "No target role yet"}</small>
            </div>
            <Avatar profile={profile} />
          </div>
        </header>
        <main className="ws-main">{children}</main>
      </div>
      <nav className="ws-bottom" aria-label="Main">
        {PHONE_PAGES.map(({ id, label }) => {
          const { Icon } = PAGES.find((item) => item.id === id)!;
          return (
            <button
              key={id}
              type="button"
              aria-current={page === id ? "page" : undefined}
              onClick={() => open(id)}
            >
              <Icon size={20} /> {label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}

function Avatar({ profile }: { profile: Profile }) {
  return (
    <span className="ws-avatar" aria-hidden="true">
      {profile.avatar_data_url ? (
        <img src={profile.avatar_data_url} alt="" />
      ) : (
        profile.display_name.trim().charAt(0).toUpperCase()
      )}
    </span>
  );
}
