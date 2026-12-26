import { useEffect, useState } from "react";
import { searchCareer, type SearchResult } from "../../api/coaching";
import { PAGES, type Page } from "../pageList";
import { ArrowUpRightIcon, SearchIcon } from "../ui/Icons";

const MIN_LENGTH = 2;
const TYPING_PAUSE_MS = 250;

export function WorkspaceSearch({
  token,
  onOpen,
  onFind,
}: {
  token: string;
  onOpen: (page: Page) => void;
  /** Shows a role or a skill. Resources open by themselves. */
  onFind: (result: SearchResult) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [found, setFound] = useState<{
    term: string;
    items: SearchResult[];
    failed: boolean;
  } | null>(null);
  const term = query.trim();
  const ready = term.length >= MIN_LENGTH;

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
  const close = () => {
    setOpen(false);
    setQuery("");
  };

  return (
    <div
      className="ws-search"
      role="search"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") close();
      }}
    >
      <SearchIcon size={17} />
      <input
        type="search"
        aria-label="Search pages, roles, skills and resources"
        placeholder="Search skills, roles, resources…"
        maxLength={80}
        value={query}
        onFocus={() => setOpen(true)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
      />
      {open && ready && (
        <div className="ws-found">
          <p role="status">
            {!current
              ? "Searching…"
              : current.failed
                ? "Career knowledge could not be searched. Pages are still listed."
                : `${total} ${total === 1 ? "result" : "results"}`}
          </p>
          <ul>
            {pages.map((page) => (
              <li key={page.id}>
                <button
                  type="button"
                  onClick={() => {
                    close();
                    onOpen(page.id);
                  }}
                >
                  {page.label} <small>Page</small>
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
                      close();
                      onFind(item);
                    }}
                  >
                    {item.name} <small>{item.kind}</small>
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
