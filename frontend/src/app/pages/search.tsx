import { Link, useSearchParams } from "react-router";
import { api, type SearchParams } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import {
  EmptyState,
  ErrorBox,
  Loading,
  PageHeading,
  Pagination,
  PaperList,
  SearchCard,
  SectionTitle,
  SourceBadge,
  searchValuesFromParams,
  searchValuesToParams,
} from "../components";

const FILTERS = ["q", "query", "title", "author", "abstract", "category", "date_from", "date_to"] as const;

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const key = params.toString();
  const page = Number(params.get("page") ?? "1") || 1;
  const hasFilter = FILTERS.some((k) => params.get(k));
  const initial = searchValuesFromParams(params);

  const results = useAsync(async () => {
    if (!hasFilter) return null;
    const p: SearchParams = { page, page_size: 20 };
    for (const k of [...FILTERS, "sort_by", "sort_order"] as const) {
      const v = params.get(k);
      if (v) (p as Record<string, string>)[k] = v;
    }
    return api.search(p);
  }, [key]);

  const term = params.get("q") ?? "";
  const noHits = results.data && results.data.total_results === 0;
  const dym = useAsync(
    async () => (noHits && term.length >= 4 ? api.suggest(term.split(/\s+/).pop() ?? term, "term") : null),
    [noHits, term],
  );

  function goPage(p: number) {
    const next = new URLSearchParams(params);
    next.set("page", String(p));
    setParams(next);
    window.scrollTo({ top: 0 });
  }

  return (
    <div>
      <PageHeading kicker="Search" title={<>Search <em>arXiv</em></>} />
      <SearchCard initial={initial} onSubmit={(v) => setParams(searchValuesToParams(v))} />

      {!hasFilter && (
        <EmptyState title="Start with a keyword" text="Or fill in any filter above: author, category or dates.">
          <Link to="/categories">Browse by category instead</Link>
        </EmptyState>
      )}
      {hasFilter && results.loading && <Loading label="Searching arXiv" />}
      {results.error && <ErrorBox message={results.error} onRetry={results.reload} />}
      {results.data && !results.loading && (
        <section className="section">
          <SectionTitle
            title={term ? <>Results for <em>“{term}”</em></> : "Results"}
            right={
              <>
                {results.data.total_results.toLocaleString("en-US")} papers <SourceBadge source={results.data.source} />
              </>
            }
          />
          <p className="query-echo">
            arXiv query: <code>{results.data.query}</code>
          </p>
          {noHits ? (
            <EmptyState title="No papers found" text="Try fewer keywords, a broader category, or a wider date range.">
              {dym.data && dym.data.did_you_mean.length > 0 ? (
                <p>
                  Did you mean{" "}
                  {dym.data.did_you_mean.map((s, i) => (
                    <span key={s.text}>
                      {i > 0 && ", "}
                      <Link to={`/search?q=${encodeURIComponent(term.replace(/\S+$/, s.text))}`}>{s.text}</Link>
                    </span>
                  ))}
                  ?
                </p>
              ) : (
                <Link to="/categories">Browse categories</Link>
              )}
            </EmptyState>
          ) : (
            <>
              <PaperList papers={results.data.results} />
              <Pagination page={page} totalPages={results.data.total_pages} onPage={goPage} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
