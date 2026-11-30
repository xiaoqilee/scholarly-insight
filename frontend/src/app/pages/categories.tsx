import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, formatDate } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { storageGet, storageSet, useAsync } from "../../lib/hooks";
import { CategoryChips, ErrorBox, Loading, PageHeading, Pagination, PaperList, SectionTitle, SourceBadge } from "../components";

export function CategoriesPage() {
  const [filter, setFilter] = useState("");
  const { data, error, loading, reload } = useAsync(() => api.categories(), []);
  const needle = filter.toLowerCase();

  return (
    <div>
      <PageHeading kicker="Browse" title={<>Every field on <em>arXiv</em></>} text="arXiv's subject classification. Open one to see its newest papers and what is new since your last visit." />
      <label className="category-search">
        Find a category
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Name or code, e.g. robotics or cs.RO" />
      </label>
      {loading && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data &&
        Object.entries(data).map(([archive, group]) => {
          const rows = Object.entries(group).filter(([code, name]) => `${code} ${name}`.toLowerCase().includes(needle));
          if (!rows.length) return null;
          return (
            <section className="category-table" key={archive}>
              <h2>
                <Link to={`/categories/${archive}`}>{archive}</Link>
              </h2>
              <div className="table-head">
                <span>Code</span>
                <span>Subject</span>
                <span>Last visit</span>
              </div>
              {rows.map(([code, name]) => {
                const last = storageGet(`si.visit.${code}`);
                return (
                  <Link to={`/categories/${code}`} key={code}>
                    <code>{code}</code>
                    <strong>{name}</strong>
                    <span>{last ? formatDate(last) : "never"}</span>
                  </Link>
                );
              })}
            </section>
          );
        })}
    </div>
  );
}

export function CategoryPage() {
  const { category = "" } = useParams();
  return <CategoryView key={category} category={category} />; // fresh state per category
}

function CategoryView({ category }: { category: string }) {
  const [page, setPage] = useState(1);
  const { me } = useAuth();
  const navigate = useNavigate();
  const [lastVisit] = useState(() => storageGet(`si.visit.${category}`));
  const [followMsg, setFollowMsg] = useState<string | null>(null);

  const cats = useAsync(() => api.categories(), []);
  const label = cats.data ? Object.values(cats.data).find((g) => category in g)?.[category] : undefined;
  const list = useAsync(() => api.browse(category, page, 20), [category, page]);
  // "N new since your last visit": the backend binary-searches the newest window, no extra arXiv call.
  const fresh = useAsync(async () => (lastVisit ? api.newSince(category, lastVisit) : null), [category, lastVisit]);

  useEffect(() => {
    storageSet(`si.visit.${category}`, new Date().toISOString());
  }, [category]);

  async function follow() {
    if (!me) return navigate("/signin");
    try {
      await api.createAlert({ category, channel: "in_app" });
      setFollowMsg("Following. New papers will appear in Alerts.");
    } catch (e) {
      setFollowMsg((e as Error).message);
    }
  }

  return (
    <div>
      <PageHeading kicker={category} title={label ?? category} text={`Newest submissions in ${category}.`}>
        <p className="actions">
          <button className="button" onClick={follow}>
            Follow {category}
          </button>
          <Link className="button ghost" to={`/search?category=${category}`}>
            Search within {category}
          </Link>
          {followMsg && <span className="hint">{followMsg}</span>}
        </p>
      </PageHeading>
      <CategoryChips active={category} />
      {fresh.data && (
        <p className="notice">
          <strong>
            {fresh.data.new_count}
            {fresh.data.has_more ? "+" : ""} new
          </strong>{" "}
          since your last visit on {formatDate(lastVisit!)}.
        </p>
      )}
      {list.loading && <Loading label="Loading newest papers" />}
      {list.error && <ErrorBox message={list.error} onRetry={list.reload} />}
      {list.data && !list.loading && (
        <>
          <SectionTitle
            title="Newest first"
            right={
              <>
                {list.data.total_results.toLocaleString("en-US")} papers <SourceBadge source={list.data.source} />
              </>
            }
          />
          <PaperList papers={list.data.results} />
          <Pagination
            page={page}
            totalPages={list.data.total_pages}
            onPage={(p) => {
              setPage(p);
              window.scrollTo({ top: 0 });
            }}
          />
        </>
      )}
    </div>
  );
}
