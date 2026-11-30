import { Link, useNavigate } from "react-router";
import { api } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useAsync } from "../../lib/hooks";
import {
  CategoryChips,
  ErrorBox,
  Loading,
  PaperList,
  SearchCard,
  SectionTitle,
  searchValuesToParams,
} from "../components";

export function DiscoverPage() {
  const { me } = useAuth();
  const navigate = useNavigate();
  return (
    <div>
      <section className="hero">
        <p className="kicker">Open preprints from arXiv</p>
        <h1>
          Find the paper. <em>Follow the field.</em>
        </h1>
        <p className="lede">
          Search arXiv with instant autocomplete, follow the categories and keywords you care about, and come back to
          what is new since your last visit.
        </p>
        <SearchCard onSubmit={(v) => navigate(`/search?${new URLSearchParams(searchValuesToParams(v))}`)} />
        <CategoryChips />
      </section>

      {me ? <ForYou /> : <Latest />}

      <div className="two-col">
        <Trending />
        <RecentDiscussions />
      </div>
    </div>
  );
}

function Latest({ title = "Latest in Computer Science" }: { title?: string }) {
  const { data, error, loading, reload } = useAsync(() => api.browse("cs", 1, 10), []);
  return (
    <section className="section">
      <SectionTitle
        title={title}
        right={data ? `${data.total_results.toLocaleString("en-US")} papers` : undefined}
      />
      {loading && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && <PaperList papers={data.results} />}
      {data && (
        <p className="more">
          <Link to="/categories/cs">See all of Computer Science →</Link>
        </p>
      )}
    </section>
  );
}

function ForYou() {
  const { data, error, loading, reload } = useAsync(() => api.feed(), []);
  if (data?.cold_start)
    return (
      <>
        <p className="notice">
          Your <strong>For you</strong> feed learns from the papers you open and save. Open or save a few, then come
          back.
        </p>
        <Latest />
      </>
    );
  return (
    <section className="section">
      <SectionTitle
        title={
          <>
            For <em>you</em>
          </>
        }
        right={data && data.categories.length > 0 ? `From your reading in ${data.categories.join(", ")}` : undefined}
      />
      {loading && <Loading label="Building your feed" />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && (
        <PaperList
          papers={data.results.slice(0, 10).map((r) => r.article)}
          notes={Object.fromEntries(data.results.map((r) => [r.article.arxiv_id, r.reason]))}
        />
      )}
    </section>
  );
}

function Trending() {
  const { data } = useAsync(() => api.trending(6), []);
  return (
    <section className="panel">
      <h3>Trending searches</h3>
      {data && data.trending.length === 0 && <p className="hint">No searches yet. Be the first.</p>}
      <ol className="ranked">
        {data?.trending.map((t) => (
          <li key={t.query}>
            <Link to={`/search?q=${encodeURIComponent(t.query)}`}>{t.query}</Link>
            <span>{t.count}</span>
          </li>
        ))}
      </ol>
      <Link className="more-link" to="/trending">
        All trending →
      </Link>
    </section>
  );
}

function RecentDiscussions() {
  const { data } = useAsync(() => api.threads(), []);
  return (
    <section className="panel">
      <h3>Recent discussions</h3>
      {data && data.results.length === 0 && <p className="hint">No discussions yet. Open a paper to start one.</p>}
      <ol className="ranked">
        {data?.results.slice(0, 6).map((t) => (
          <li key={t.id}>
            <Link to={`/discussions/${t.id}`}>{t.title}</Link>
            <span>{t.comments}</span>
          </li>
        ))}
      </ol>
      <Link className="more-link" to="/discussions">
        Go to the forum →
      </Link>
    </section>
  );
}
