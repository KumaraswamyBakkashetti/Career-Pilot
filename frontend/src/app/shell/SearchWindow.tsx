import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import { searchCareer, type SearchResult } from "../../api/coaching";
import { PAGES, type Page } from "../pageList";
import { ArrowUpRightIcon, SearchIcon } from "../ui/Icons";

const MIN_LENGTH = 2;
const TYPING_PAUSE_MS = 250;

/** Moves between the box and the results with the arrow keys. */
function moveFocus(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const places = [
    ...event.currentTarget.querySelectorAll<HTMLElement>(
      "input, li button, li a",
    ),
  ];
  const now = places.indexOf(document.activeElement as HTMLElement);
  const step = event.key === "ArrowDown" ? 1 : -1;
  event.preventDefault();
  places[(now + step + places.length) % places.length]?.focus();
}

/** Every page and all career knowledge, one key press away. */
export function SearchWindow({
  token,
  onOpen,
  onFind,
  onClose,
}: {
  token: string;
  onOpen: (page: Page) => void;
  /** Shows a role or a skill. Resources open by themselves. */
  onFind: (result: SearchResult) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{
    term: string;
    items: SearchResult[];
    failed: boolean;
  } | null>(null);
  const term = query.trim();
  const ready = term.length >= MIN_LENGTH;

  // Before the browser paints, and while the window still exists on the way out.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const opener = document.activeElement;
    if (typeof element.showModal === "function") element.showModal();
    else element.setAttribute("open", "");
    return () => {
      if (typeof element.close === "function") element.close();
      if (opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    if (term.length < MIN_LENGTH) return;
    let active = true;
    const timer = setTimeout(() => {
      searchCareer(token, term).then(
        (items) => active && setFound({ term, items, failed: false }),
        () => active && setFound({ term, items: [], failed: true }),
      );
    }, TYPING_PAUSE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [token, term]);

  const pages = PAGES.filter((page) =>
    page.label.toLowerCase().includes(term.toLowerCase()),
  );
  const current = found?.term === term ? found : null;
  const total = pages.length + (current?.items.length ?? 0);
  const openPage = (page: Page) => {
    onClose();
    onOpen(page);
  };

  return (
    <dialog
      ref={dialog}
      className="ws-window"
      aria-label="Search"
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        // Only the area around the window is the dialog itself.
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div role="search" onKeyDown={moveFocus}>
        <label>
          <SearchIcon size={20} />
          <input
            type="search"
            aria-label="Search pages, roles, skills and resources"
            placeholder="Search skills, roles, resources…"
            maxLength={80}
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        {ready ? (
          <>
            <p role="status">
              {!current
                ? "Searching…"
                : current.failed
                  ? "Career knowledge could not be searched. Pages are still listed."
                  : `${total} ${total === 1 ? "result" : "results"}`}
            </p>
            <ul className="ws-found">
              {pages.map(({ id, label }) => (
                <li key={id}>
                  <button type="button" onClick={() => openPage(id)}>
                    {label} <small>Page</small>
                  </button>
                </li>
              ))}
              {current?.items.map((item) => (
                <li key={item.id}>
                  {item.url ? (
                    <a href={item.url} target="_blank" rel="noreferrer">
                      {item.name}{" "}
                      <small>
                        Resource <ArrowUpRightIcon size={12} />
                      </small>
                    </a>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onFind(item);
                      }}
                    >
                      {item.name} <small>{item.kind}</small>
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <ul className="ws-tiles">
            {PAGES.map(({ id, label, Icon }) => (
              <li key={id}>
                <button type="button" onClick={() => openPage(id)}>
                  <Icon size={24} /> {label}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </dialog>
  );
}
