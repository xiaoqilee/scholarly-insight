import { useState, type FormEvent } from "react";
import type React from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api, formatDate, type Comment } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useAsync } from "../../lib/hooks";
import { EmptyState, ErrorBox, Loading, PageHeading } from "../components";

export function DiscussionsPage() {
  const { data, error, loading, reload } = useAsync(() => api.threads(), []);
  return (
    <div className="narrow">
      <PageHeading kicker="Forum" title={<>Talk about <em>the papers</em></>} text="Conversations about specific papers, most active first." />
      <p className="hint">To start one, open any paper and press “Start a discussion”.</p>
      {loading && <Loading />}
      {error && <ErrorBox message={error} onRetry={reload} />}
      {data && data.results.length === 0 && (
        <EmptyState title="No discussions yet" text="Open a paper and be the first to start one." />
      )}
      <ul className="thread-list big">
        {data?.results.map((t) => (
          <li key={t.id}>
            <Link to={`/discussions/${t.id}`}>{t.title}</Link>
            <div className="hint">
              on <Link to={`/paper/${t.arxiv_id}`}>{t.paper_title}</Link> · by {t.author} · {t.comments} comment
              {t.comments === 1 ? "" : "s"} · active {formatDate(t.last_activity)}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ThreadPage() {
  const threadId = Number(useParams().threadId);
  const { data, error, loading, reload, setData } = useAsync(() => api.thread(threadId), [threadId]);
  if (loading) return <Loading />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data) return null;
  return (
    <div className="narrow">
      <p className="paper-meta">
        Discussion on <Link to={`/paper/${data.arxiv_id}`}>{data.paper_title}</Link>
      </p>
      <PageHeading title={data.title} text={`Started by ${data.author} · ${data.comment_count} comments`} />
      <div className="comments">
        {data.comments.map((c) => (
          <CommentNode key={c.id} c={c} threadId={threadId} onPosted={setData} />
        ))}
      </div>
      <h2>Add a comment</h2>
      <ReplyForm threadId={threadId} onPosted={setData} />
    </div>
  );
}

type Posted = (t: Awaited<ReturnType<typeof api.thread>>) => void;

function CommentNode({ c, threadId, onPosted }: { c: Comment; threadId: number; onPosted: Posted }) {
  const [replying, setReplying] = useState(false);
  return (
    <div className="comment" style={{ "--depth": Math.min(c.depth, 6) } as React.CSSProperties}>
      <div className="comment-head">
        <strong>{c.author}</strong> <small>{formatDate(c.created_at)}</small>
      </div>
      <p>{c.body}</p>
      <button className="text-button small" onClick={() => setReplying(!replying)}>
        {replying ? "Cancel" : "Reply"}
      </button>
      {replying && (
        <ReplyForm
          threadId={threadId}
          parentId={c.id}
          onPosted={(t) => {
            setReplying(false);
            onPosted(t);
          }}
        />
      )}
      {c.replies.map((r) => (
        <CommentNode key={r.id} c={r} threadId={threadId} onPosted={onPosted} />
      ))}
    </div>
  );
}

function ReplyForm({ threadId, parentId, onPosted }: { threadId: number; parentId?: number; onPosted: Posted }) {
  const { me } = useAuth();
  const navigate = useNavigate();
  const [body, setBody] = useState("");
  const [err, setErr] = useState<string | null>(null);
  if (!me)
    return (
      <p className="hint">
        <button className="text-button" onClick={() => navigate("/signin")}>
          Sign in
        </button>{" "}
        to join the discussion.
      </p>
    );
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      onPosted(await api.reply(threadId, body, parentId));
      setBody("");
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  }
  return (
    <form className="stack-form" onSubmit={submit}>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={3} maxLength={5000} required />
      {err && <ErrorBox message={err} />}
      <div>
        <button className="button">Post</button>
      </div>
    </form>
  );
}
