import { NavLink } from "react-router";
import { api, formatDate } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useAsync, useSaved } from "../../lib/hooks";
import { EmptyState, ErrorBox, Loading, PageHeading, PaperList, SignInPrompt } from "../components";

export function SavedPage() {
  const { me, ready } = useAuth();
  const { ids } = useSaved();
  const { data, error, loading, reload } = useAsync(async () => (me ? api.saved() : null), [me?.uid]);
  if (ready && !me) return <SignInPrompt what="save papers" />;
  // Hide items unsaved on this page without refetching.
  const items = data?.results.filter((s) => ids.has(s.article.arxiv_id)) ?? [];
  return (
    <div className="narrow">
      <LibraryHeading />
      {loading && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && items.length === 0 && <EmptyState title="Nothing saved yet" text="Use ☆ Save on any paper." />}
      <PaperList
        papers={items.map((s) => s.article)}
        notes={Object.fromEntries(items.map((s) => [s.article.arxiv_id, `Saved ${formatDate(s.saved_at)}`]))}
      />
    </div>
  );
}

export function HistoryPage() {
  const { me, ready, refresh } = useAuth();
  const { data, error, loading, reload } = useAsync(async () => (me ? api.history() : null), [me?.uid]);
  if (ready && !me) return <SignInPrompt what="see your reading history" />;
  return (
    <div className="narrow">
      <LibraryHeading />
      {data && data.results.length > 0 && (
        <p>
          <button
            className="text-button"
            onClick={async () => {
              if (!window.confirm("Clear your whole reading history?")) return;
              await api.clearHistory();
              reload();
              void refresh();
            }}
          >
            Clear history
          </button>
        </p>
      )}
      {loading && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.results.length === 0 && <EmptyState title="No history yet" text="Papers you open will show up here." />}
      {data && (
        <PaperList
          papers={data.results.map((h) => h.article)}
          notes={Object.fromEntries(
            data.results.map((h) => [
              h.article.arxiv_id,
              `Last opened ${formatDate(h.viewed_at)}${h.view_count > 1 ? ` · ${h.view_count} visits` : ""}`,
            ]),
          )}
        />
      )}
    </div>
  );
}

function LibraryHeading() {
  return (
    <>
      <PageHeading kicker="Library" title={<>Your <em>reading</em></>} />
      <nav className="tabs" aria-label="Library">
        <NavLink to="/saved">Saved</NavLink>
        <NavLink to="/history">History</NavLink>
        <NavLink to="/alerts">Alerts</NavLink>
      </nav>
    </>
  );
}
