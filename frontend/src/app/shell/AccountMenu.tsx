import { useRef, useState } from "react";
import type { Profile } from "../../api/student";
import { PAGES, type Page } from "../pageList";
import { SignOutIcon } from "../ui/Icons";

const ACCOUNT_PAGES: readonly Page[] = [
  "profile",
  "resume",
  "settings",
  "help",
];

export function AccountMenu({
  profile,
  roleName,
  page,
  onOpen,
  onSignOut,
}: {
  profile: Profile;
  roleName: string;
  page: Page;
  onOpen: (page: Page) => void;
  onSignOut: () => void;
}) {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <div
      className="ws-account"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !open) return;
        setOpen(false);
        opener.current?.focus();
      }}
    >
      <button
        ref={opener}
        type="button"
        className="ws-avatar"
        aria-label="Your account"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {profile.avatar_data_url ? (
          <img src={profile.avatar_data_url} alt="" />
        ) : (
          profile.display_name.trim().charAt(0).toUpperCase()
        )}
      </button>
      {open && (
        // The negative tab index keeps a click on the text from closing it.
        <div className="ws-menu" tabIndex={-1}>
          <p>
            <strong>{profile.display_name}</strong>
            <small>{roleName || "No target role yet"}</small>
          </p>
          <nav aria-label="Your account">
            {PAGES.filter(({ id }) => ACCOUNT_PAGES.includes(id)).map(
              ({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-current={page === id ? "page" : undefined}
                  onClick={() => {
                    setOpen(false);
                    onOpen(id);
                  }}
                >
                  <Icon size={18} /> {label}
                </button>
              ),
            )}
          </nav>
          <button type="button" onClick={onSignOut}>
            <SignOutIcon size={18} /> Sign out
          </button>
        </div>
      )}
    </div>
  );
}
