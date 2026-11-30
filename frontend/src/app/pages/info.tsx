import { Link } from "react-router";
import { api } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { ErrorBox, Loading, PageHeading } from "../components";

export function TrendingPage() {
  const { data, error, loading, reload } = useAsync(() => api.trending(20), []);
  return (
    <div className="narrow">
      <PageHeading
        kicker="Trending"
        title={
          <>
            What people are <em>searching</em>
          </>
        }
        text="Ranked with a top-k heap over this app's own searches."
      />
      <p className="notice">
        Counts come from this app's own users since the server started, not from
        all of arXiv.
      </p>
      {loading && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.trending.length === 0 && (
        <p>
          No searches yet. <Link to="/search">Run one</Link>.
        </p>
      )}
      {data && data.trending.length > 0 && (
        <div className="table-wrap">
          <table className="trending-table">
            <thead>
              <tr>
                <th>Rank</th>
                <th>Search</th>
                <th>Times searched</th>
              </tr>
            </thead>
            <tbody>
              {data.trending.map((t, i) => (
                <tr key={t.query}>
                  <td>{i + 1}</td>
                  <td>
                    <Link to={`/search?q=${encodeURIComponent(t.query)}`}>
                      {t.query}
                    </Link>
                  </td>
                  <td>{t.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

const TOPICS: [string, string, string][] = [
  ["Hash map + linked list", "LRU cache of result windows", "LC 146"],
  ["Trie", "Autocomplete for terms, authors, categories", "LC 642"],
  ["Stack", "Boolean query parser, parentheses check", "LC 20 / 224"],
  ["Queue", "Per-user sliding-window rate limit", "LC 933"],
  ["Binary search", "“N new since your last visit” and alerts", "LC 35"],
  ["Heap", "Trending searches, top categories, For-you ranking", "LC 347"],
  ["Graph + BFS", "Related papers through co-authors", "LC 133"],
  ["Tree", "Nested discussion replies", "LC 1110"],
  ["Dynamic programming", "“Did you mean” with edit distance", "LC 72"],
];

export function HowItWorksPage() {
  const { data, error, reload } = useAsync(() => api.stats(), []);
  const s = data as Record<string, number | string | null> | null;
  return (
    <div className="narrow">
      <PageHeading
        kicker="About"
        title={
          <>
            How it <em>works</em>
          </>
        }
        text="Every request passes through cheaper layers before it ever reaches arXiv. These numbers are live from the server."
      />
      <pre className="flow">{`browser ─▶ per-user rate limit (queue)
        ─▶ L1 memory cache (LRU)      ~0 ms
        ─▶ L2 database cache          ~2 ms
        ─▶ arXiv API (3 s polite gap, single-flight, batched)
   arXiv publishes once a day, so cached data stays fresh until midnight ET.`}</pre>
      {error && <ErrorBox message={error} onRetry={reload} />}
      {s && (
        <div className="table-wrap">
          <table className="trending-table stats">
            <tbody>
              {[
                [
                  "Requests answered without waiting on arXiv",
                  s.served_without_waiting_on_arxiv,
                ],
                ["arXiv calls made by this server", s.arxiv_calls_this_worker],
                [
                  "Cache hit rate",
                  s.hit_rate == null
                    ? "n/a"
                    : `${Math.round(Number(s.hit_rate) * 100)}%`,
                ],
                ["Papers stored", s.articles_stored],
                ["Cached result windows", s.cached_windows],
                ["Concurrent requests merged (single-flight)", s.coalesced],
                ["Served stale while refreshing", s.stale_served],
              ].map(([k, v]) => (
                <tr key={String(k)}>
                  <td>{k}</td>
                  <td>{String(v ?? 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <h2>Bootcamp topics in the product</h2>
      <div className="table-wrap">
        <table className="trending-table">
          <thead>
            <tr>
              <th>Data structure</th>
              <th>Where you see it</th>
              <th>LeetCode</th>
            </tr>
          </thead>
          <tbody>
            {TOPICS.map(([a, b, c]) => (
              <tr key={a}>
                <td>{a}</td>
                <td>{b}</td>
                <td>{c}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
