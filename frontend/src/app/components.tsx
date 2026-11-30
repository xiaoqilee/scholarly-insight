import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import {
  api,
  authorNames,
  formatDate,
  type Categories,
  type Paper,
  type Source,
  type Suggestion,
  type SuggestKind,
} from "../lib/api";
import { useAuth } from "../lib/auth";
import { useDebounced, useSaved } from "../lib/hooks";

export function PageHeading({
  title,
  text,
  kicker,
  children,
}: {
  title: ReactNode;
  text?: ReactNode;
  kicker?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-heading">
      {kicker && <p className="kicker">{kicker}</p>}
      <h1>{title}</h1>
      {text && <p>{text}</p>}
      {children}
    </header>
  );
}

export function EmptyState({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      <p>{text}</p>
      {children ?? <Link to="/">Return to Discover</Link>}
    </div>
  );
}

export function Loading({ label = "Loading" }: { label?: string }) {
  return <p className="loading">{label}…</p>;
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      {message}
      {onRetry && (
        <>
          {" "}
          <button className="plain-button" onClick={onRetry}>
            Try again
          </button>
        </>
      )}
    </div>
  );
}

const SOURCE_LABEL: Record<Source, string> = {
  l1: "memory cache",
  db: "database cache",
  stale: "cache (refreshing in background)",
  arxiv: "live from arXiv",
};

export function SourceBadge({ source }: { source: Source }) {
  return (
    <span className={`source source-${source}`} title="Which layer answered this request">
      {SOURCE_LABEL[source]}
    </span>
  );
}

export function SignInPrompt({ what }: { what: string }) {
  return (
    <EmptyState title="Sign in required" text={`Sign in to ${what}.`}>
      <Link to="/signin">Sign in</Link>
    </EmptyState>
  );
}

export function SaveButton({ id, variant = "text" }: { id: string; variant?: "text" | "icon" }) {
  const { me } = useAuth();
  const { ids, toggle } = useSaved();
  const navigate = useNavigate();
  const saved = ids.has(id);
  const onClick = () => (me ? toggle(id) : navigate("/signin"));
  if (variant === "icon")
    return (
      <button
        className={saved ? "bookmark saved" : "bookmark"}
        onClick={onClick}
        aria-pressed={saved}
        aria-label={saved ? "Remove from library" : "Save to library"}
        title={saved ? "Saved: click to remove" : "Save to library"}
      >
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
          <path
            d="M6 3.5h12a.5.5 0 0 1 .5.5v16.6a.4.4 0 0 1-.64.32L12 16.6l-5.86 4.32a.4.4 0 0 1-.64-.32V4a.5.5 0 0 1 .5-.5Z"
            fill={saved ? "currentColor" : "none"}
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
      </button>
    );
  return (
    <button className={saved ? "text-button saved" : "text-button"} onClick={onClick} aria-pressed={saved}>
      {saved ? "Saved to library" : "Save to library"}
    </button>
  );
}

export function PaperCard({ paper, note, compact = false }: { paper: Paper; note?: ReactNode; compact?: boolean }) {
  return (
    <article className="paper">
      <div className="paper-body">
        <div className="paper-meta">
          {paper.primary_category && (
            <Link className="cat" to={`/categories/${paper.primary_category}`}>
              {paper.primary_category}
            </Link>
          )}
          <span>arXiv:{paper.arxiv_id}</span>
          <span>{formatDate(paper.published)}</span>
          {paper.pdf_url && (
            <a href={paper.pdf_url} target="_blank" rel="noreferrer">
              PDF
            </a>
          )}
        </div>
        <h3>
          <Link to={`/paper/${paper.arxiv_id}`}>{paper.title}</Link>
        </h3>
        <p className="authors">{authorNames(paper)}</p>
        {note && <p className="card-note">{note}</p>}
        {!compact && paper.snippet && <p className="snippet">{paper.snippet}</p>}
      </div>
      <SaveButton id={paper.arxiv_id} variant="icon" />
    </article>
  );
}

export function PaperList({
  papers,
  notes,
  compact,
}: {
  papers: Paper[];
  notes?: Record<string, ReactNode>;
  compact?: boolean;
}) {
  return (
    <div className="paper-list">
      {papers.map((p) => (
        <PaperCard key={p.arxiv_id} paper={p} note={notes?.[p.arxiv_id]} compact={compact} />
      ))}
    </div>
  );
}

export function SectionTitle({ title, right }: { title: ReactNode; right?: ReactNode }) {
  return (
    <div className="section-title">
      <h2>{title}</h2>
      {right && <span>{right}</span>}
    </div>
  );
}

export const FEATURED_CATEGORIES: [string, string][] = [
  ["cs.AI", "Artificial Intelligence"],
  ["cs.LG", "Machine Learning"],
  ["cs.CL", "Computation & Language"],
  ["cs.CV", "Computer Vision"],
  ["cs.CR", "Cryptography & Security"],
  ["cs.DS", "Data Structures & Algorithms"],
  ["cs.DB", "Databases"],
  ["stat.ML", "Statistics: ML"],
  ["q-fin.CP", "Computational Finance"],
];

export function CategoryChips({ active }: { active?: string }) {
  return (
    <div className="chips">
      {FEATURED_CATEGORIES.map(([code, name]) => (
        <Link key={code} to={`/categories/${code}`} className={code === active ? "chip active" : "chip"}>
          {name}
        </Link>
      ))}
      <Link to="/categories" className="chip ghost">
        All categories →
      </Link>
    </div>
  );
}

export type SearchValues = {
  q: string;
  author: string;
  category: string;
  date_from: string;
  date_to: string;
  sort: "newest" | "relevance" | "updated";
  query: string;
  title: string;
  abstract: string;
};

export const EMPTY_SEARCH: SearchValues = {
  q: "",
  author: "",
  category: "",
  date_from: "",
  date_to: "",
  sort: "newest",
  query: "",
  title: "",
  abstract: "",
};

export function searchValuesFromParams(p: URLSearchParams): SearchValues {
  const sortBy = p.get("sort_by");
  return {
    q: p.get("q") ?? "",
    author: p.get("author") ?? "",
    category: p.get("category") ?? "",
    date_from: p.get("date_from") ?? "",
    date_to: p.get("date_to") ?? "",
    sort: sortBy === "relevance" ? "relevance" : sortBy === "lastUpdatedDate" ? "updated" : "newest",
    query: p.get("query") ?? "",
    title: p.get("title") ?? "",
    abstract: p.get("abstract") ?? "",
  };
}

export function searchValuesToParams(v: SearchValues): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of ["q", "author", "category", "date_from", "date_to", "query", "title", "abstract"] as const)
    if (v[k].trim()) out[k] = v[k].trim();
  out.sort_by = v.sort === "relevance" ? "relevance" : v.sort === "updated" ? "lastUpdatedDate" : "submittedDate";
  return out;
}

/** The search card used on Discover and Search: keywords plus author, category, dates and sort. */
export function SearchCard({
  initial = EMPTY_SEARCH,
  onSubmit,
}: {
  initial?: SearchValues;
  onSubmit: (v: SearchValues) => void;
}) {
  const [v, setV] = useState<SearchValues>(initial);
  const [advanced, setAdvanced] = useState(Boolean(initial.query || initial.title || initial.abstract));
  const [cats, setCats] = useState<Categories | null>(null);
  const hasFilters = Boolean(initial.author || initial.category || initial.date_from || initial.date_to);
  const [filtersOpen, setFiltersOpen] = useState(hasFilters); // phones only; always shown on wider screens
  const key = JSON.stringify(initial);

  useEffect(() => {
    setV(initial);
    if (initial.query || initial.title || initial.abstract) setAdvanced(true);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    api.categories().then(setCats).catch(() => setCats(null));
  }, []);

  const set = <K extends keyof SearchValues>(k: K, val: SearchValues[K]) => setV((x) => ({ ...x, [k]: val }));

  return (
    <form
      className={filtersOpen ? "search-card filters-open" : "search-card"}
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(v);
      }}
    >
      <div className="search-row">
        <AutocompleteInput
          value={v.q}
          onChange={(x) => set("q", x)}
          placeholder="Keywords, e.g. diffusion models"
          ariaLabel="Keywords"
        />
        <button className="button">Search</button>
      </div>
      <button
        type="button"
        className="filters-toggle text-button"
        aria-expanded={filtersOpen}
        onClick={() => setFiltersOpen(!filtersOpen)}
      >
        {filtersOpen ? "Hide filters" : "Filters: author, category, dates, sort"}
      </button>
      <div className="filter-grid">
        <label>
          Author
          <AutocompleteInput kind="author" value={v.author} onChange={(x) => set("author", x)} placeholder="e.g. Hinton" />
        </label>
        <label>
          Category
          <select value={v.category} onChange={(e) => set("category", e.target.value)}>
            <option value="">All categories</option>
            {cats &&
              Object.entries(cats).map(([archive, group]) => (
                <optgroup key={archive} label={archive}>
                  <option value={archive}>All of {archive}</option>
                  {Object.entries(group).map(([code, name]) => (
                    <option key={code} value={code}>
                      {name} ({code})
                    </option>
                  ))}
                </optgroup>
              ))}
          </select>
        </label>
        <label>
          Submitted from
          <input type="date" value={v.date_from} onChange={(e) => set("date_from", e.target.value)} />
        </label>
        <label>
          Submitted to
          <input type="date" value={v.date_to} onChange={(e) => set("date_to", e.target.value)} />
        </label>
        <label>
          Sort by
          <select value={v.sort} onChange={(e) => set("sort", e.target.value as SearchValues["sort"])}>
            <option value="newest">Newest</option>
            <option value="relevance">Relevance</option>
            <option value="updated">Recently updated</option>
          </select>
        </label>
      </div>
      <button type="button" className="text-button small advanced-toggle" onClick={() => setAdvanced(!advanced)}>
        {advanced ? "Hide advanced search" : "Advanced: title, abstract and boolean queries"}
      </button>
      {advanced && (
        <div className="advanced-grid">
          <label>
            Title contains
            <input value={v.title} onChange={(e) => set("title", e.target.value)} />
          </label>
          <label>
            Abstract contains
            <input value={v.abstract} onChange={(e) => set("abstract", e.target.value)} />
          </label>
          <label className="wide">
            Boolean expression
            <input
              value={v.query}
              onChange={(e) => set("query", e.target.value)}
              placeholder={'(transformer OR "state space") AND author:gu NOT title:survey'}
            />
            <small>
              AND, OR, NOT, parentheses and "quoted phrases". Fields: title: author: abstract: cat:
            </small>
          </label>
        </div>
      )}
    </form>
  );
}

export function Pagination({ page, totalPages, onPage }: { page: number; totalPages: number; onPage: (p: number) => void }) {
  if (totalPages <= 1) return null;
  const start = Math.max(1, Math.min(page - 2, totalPages - 4));
  const pages = Array.from({ length: Math.min(5, totalPages) }, (_, i) => start + i);
  return (
    <nav className="pagination" aria-label="Pages">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)}>
        Previous
      </button>
      {pages.map((p) => (
        <button key={p} className={p === page ? "current" : ""} onClick={() => onPage(p)} aria-current={p === page}>
          {p}
        </button>
      ))}
      <button disabled={page >= totalPages} onClick={() => onPage(page + 1)}>
        Next
      </button>
    </nav>
  );
}

/**
 * Text input with trie-backed suggestions from /api/suggest.
 * For "term", only the last word is completed, so multi-word queries work.
 */
export function AutocompleteInput({
  value,
  onChange,
  kind = "term",
  placeholder,
  id,
  ariaLabel,
  onPick,
}: {
  value: string;
  onChange: (v: string) => void;
  kind?: SuggestKind;
  placeholder?: string;
  id?: string;
  ariaLabel?: string;
  onPick?: (v: string) => void;
}) {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [fuzzy, setFuzzy] = useState(false);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const focused = useRef(false);
  const lastWord = kind === "term" ? (value.split(/\s+/).pop() ?? "") : value.trim();
  const prefix = useDebounced(lastWord, 150);

  useEffect(() => {
    if (prefix.length < 2 || !focused.current) {
      setItems([]);
      return;
    }
    let live = true;
    api
      .suggest(prefix, kind)
      .then((r) => {
        if (!live) return;
        const list = r.suggestions.length ? r.suggestions : r.did_you_mean;
        setFuzzy(!r.suggestions.length && r.did_you_mean.length > 0);
        setItems(list.filter((s) => s.text.toLowerCase() !== prefix.toLowerCase()));
        setActive(-1);
        setOpen(true);
      })
      .catch(() => live && setItems([]));
    return () => {
      live = false;
    };
  }, [prefix, kind]);

  function pick(s: Suggestion) {
    const next = kind === "term" ? value.replace(/\S*$/, s.text) : s.text;
    onChange(next);
    setOpen(false);
    onPick?.(next);
  }

  return (
    <div className="autocomplete">
      <input
        id={id}
        aria-label={ariaLabel}
        value={value}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={open && items.length > 0}
        onFocus={() => (focused.current = true)}
        onBlur={() => {
          focused.current = false;
          window.setTimeout(() => setOpen(false), 120);
        }}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (!open || !items.length) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(items.length - 1, a + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(-1, a - 1));
          } else if (e.key === "Enter" && active >= 0) {
            e.preventDefault();
            pick(items[active]);
          } else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && items.length > 0 && (
        <ul className="suggestions" role="listbox">
          {fuzzy && <li className="suggest-head">Did you mean</li>}
          {items.map((s, i) => (
            <li
              key={s.text}
              role="option"
              aria-selected={i === active}
              className={i === active ? "active" : ""}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(s);
              }}
            >
              <span>{s.text}</span>
              {s.label ? <small>{s.label}</small> : s.count > 0 ? <small>{s.count}</small> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function QuickSearch({ placeholder, buttonLabel = "Search" }: { placeholder?: string; buttonLabel?: string }) {
  const [q, setQ] = useState("");
  const navigate = useNavigate();
  function go(value = q) {
    if (value.trim()) navigate(`/search?q=${encodeURIComponent(value.trim())}`);
  }
  return (
    <form
      className="quick-search"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        go();
      }}
    >
      <AutocompleteInput value={q} onChange={setQ} placeholder={placeholder} ariaLabel="Search papers" />
      <button>{buttonLabel}</button>
    </form>
  );
}
