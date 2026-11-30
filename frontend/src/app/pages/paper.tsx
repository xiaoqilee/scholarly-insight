import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, formatDate, type PaperDetail } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useAsync } from "../../lib/hooks";
import { ErrorBox, Loading, PaperCard, SaveButton, SourceBadge } from "../components";

function bibtex(p: PaperDetail): string {
  const first = p.authors[0]?.name?.split(" ").pop()?.replace(/[^A-Za-z]/g, "") ?? "anon";
  const year = new Date(p.published).getFullYear();
  const authors = p.authors.map((a) => a.name).filter(Boolean).join(" and ");
  return `@misc{${first.toLowerCase()}${year}_${p.arxiv_id.replace(/[^0-9a-z]/gi, "")},
  title         = {${p.title}},
  author        = {${authors}},
  year          = {${year}},
  eprint        = {${p.arxiv_id}},
  archivePrefix = {arXiv},
  primaryClass  = {${p.primary_category ?? ""}},
  url           = {${p.abs_url}}
}`;
}

export function PaperPage() {
  const id = useParams()["*"] ?? "";
  const navigate = useNavigate();
  const { me, refresh } = useAuth();
  const [copied, setCopied] = useState<string | null>(null);
  const { data, error, loading, reload } = useAsync(() => api.article(id), [id]);

  // Record the view in reading history once per visit (signed-in users only).
  useEffect(() => {
    if (me && data) api.recordView(data.article.arxiv_id).then(refresh).catch(() => {});
  }, [me?.uid, data?.article.arxiv_id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function copy(text: string, what: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      setCopied("Copy failed: select the text manually");
    }
  }

  if (loading) return <Loading label="Loading paper" />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;
  const p = data.article;

  return (
    <div>
      <button className="text-button back-link" onClick={() => navigate(-1)}>
        ← Back
      </button>
      <article className="detail">
        <div className="detail-main">
          <p className="paper-meta">
            {p.primary_category && (
              <Link className="cat" to={`/categories/${p.primary_category}`}>
                {p.primary_category}
              </Link>
            )}
            <span>
              arXiv:{p.arxiv_id}v{p.latest_version}
            </span>
            <span>{formatDate(p.published)}</span>
            <SourceBadge source={data.source} />
          </p>
          <h1>{p.title}</h1>
          <p className="detail-authors">
            {p.authors.map((a, i) => (
              <span key={`${a.name}-${i}`}>
                {i > 0 && ", "}
                <Link to={`/search?author=${encodeURIComponent(a.name ?? "")}&sort_by=submittedDate`}>{a.name}</Link>
              </span>
            ))}
          </p>
          <p className="actions detail-actions">
            {p.pdf_url && (
              <a className="button" href={p.pdf_url} target="_blank" rel="noreferrer">
                Read PDF
              </a>
            )}
            <a className="button ghost" href={p.abs_url} target="_blank" rel="noreferrer">
              Open on arXiv
            </a>
            <SaveButton id={p.arxiv_id} />
            <button className="text-button" onClick={() => copy(window.location.href, "Link copied")}>
              Copy link
            </button>
            <button className="text-button" onClick={() => copy(bibtex(p), "BibTeX copied")}>
              Copy BibTeX
            </button>
            {copied && <span className="hint">{copied}</span>}
          </p>
          <section className="full-abstract">
            <h2>Abstract</h2>
            <p>{p.summary}</p>
          </section>
          {p.comment && (
            <section>
              <h2>Comments</h2>
              <p>{p.comment}</p>
            </section>
          )}
          <Discussion arxivId={p.arxiv_id} />
          <Related arxivId={p.arxiv_id} />
        </div>
        <aside className="metadata">
          <h2>Paper information</h2>
          <dl>
            <dt>Submitted</dt>
            <dd>{formatDate(p.published)}</dd>
            <dt>Last updated</dt>
            <dd>{formatDate(p.updated)}</dd>
            <dt>Version</dt>
            <dd>v{p.latest_version}</dd>
            <dt>Categories</dt>
            <dd>
              {p.categories.map((c, i) => (
                <span key={c}>
                  {i > 0 && ", "}
                  <Link to={`/categories/${c}`}>{c}</Link>
                </span>
              ))}
            </dd>
            {p.doi && (
              <>
                <dt>DOI</dt>
                <dd>
                  <a href={`https://doi.org/${p.doi}`} target="_blank" rel="noreferrer">
                    {p.doi}
                  </a>
                </dd>
              </>
            )}
            {p.journal_ref && (
              <>
                <dt>Journal reference</dt>
                <dd>{p.journal_ref}</dd>
              </>
            )}
          </dl>
          {!me && (
            <p className="hint">
              <Link to="/signin">Sign in</Link> to save this paper and track your reading history.
            </p>
          )}
        </aside>
      </article>
    </div>
  );
}

function Related({ arxivId }: { arxivId: string }) {
  const { data, error, loading } = useAsync(() => api.related(arxivId), [arxivId]);
  return (
    <section className="related">
      <h2>Related papers</h2>
      <p className="hint">Found by walking the co-author graph (BFS), so each one says why it is here.</p>
      {loading && <Loading label="Finding related papers" />}
      {error && <ErrorBox message={error} />}
      {data && data.results.length === 0 && <p className="hint">Nothing related cached yet.</p>}
      {data && (
        <div className="paper-list">
          {data.results.map((r) => (
            <PaperCard key={r.article.arxiv_id} paper={r.article} note={r.reason} compact />
          ))}
        </div>
      )}
    </section>
  );
}

function Discussion({ arxivId }: { arxivId: string }) {
  const { me } = useAuth();
  const navigate = useNavigate();
  const { data, reload } = useAsync(() => api.threads(arxivId), [arxivId]);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      const t = await api.createThread({ arxiv_id: arxivId, title, body });
      navigate(`/discussions/${t.id}`);
    } catch (e2) {
      setErr((e2 as Error).message);
      reload();
    }
  }

  return (
    <section className="discussion">
      <h2>Discussion</h2>
      {data && data.results.length === 0 && <p className="hint">No discussion yet.</p>}
      <ul className="thread-list">
        {data?.results.map((t) => (
          <li key={t.id}>
            <Link to={`/discussions/${t.id}`}>{t.title}</Link>{" "}
            <small>
              by {t.author} · {t.comments} comment{t.comments === 1 ? "" : "s"}
            </small>
          </li>
        ))}
      </ul>
      {!open ? (
        <button className="button ghost" onClick={() => (me ? setOpen(true) : navigate("/signin"))}>
          Start a discussion
        </button>
      ) : (
        <form className="stack-form" onSubmit={submit}>
          <label>
            Title
            <input value={title} onChange={(e) => setTitle(e.target.value)} minLength={3} maxLength={200} required />
          </label>
          <label>
            Your first comment
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={4} maxLength={5000} required />
          </label>
          {err && <ErrorBox message={err} />}
          <div>
            <button className="button">Post</button>{" "}
            <button type="button" className="text-button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}
