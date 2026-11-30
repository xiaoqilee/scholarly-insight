import { useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, formatDate } from "../../lib/api";
import { useAuth } from "../../lib/auth";
import { useAsync } from "../../lib/hooks";
import { ErrorBox, Loading, PageHeading, PaperCard, SignInPrompt } from "../components";

export function AlertsPage() {
  const { me, ready, refresh } = useAuth();
  const cfg = useAsync(() => api.config(), []);
  const cats = useAsync(() => api.categories(), []);
  const alerts = useAsync(async () => (me ? api.alerts() : null), [me?.uid]);
  const inbox = useAsync(async () => (me ? api.notifications() : null), [me?.uid]);
  const [category, setCategory] = useState("");
  const [keyword, setKeyword] = useState("");
  const [channel, setChannel] = useState<"in_app" | "email">("in_app");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (ready && !me) return <SignInPrompt what="follow categories and get alerts" />;

  async function create(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    try {
      await api.createAlert({ category: category || undefined, keyword: keyword || undefined, channel });
      setKeyword("");
      alerts.reload();
      await checkNow();
    } catch (e2) {
      setErr((e2 as Error).message);
    }
  }

  async function checkNow() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api.runAlerts();
      setMsg(
        `${r.new_notifications} new paper${r.new_notifications === 1 ? "" : "s"} found with ${r.queries} arXiv quer${r.queries === 1 ? "y" : "ies"}.` +
          (r.failed.length ? ` arXiv did not answer for: ${r.failed.join(", ")}.` : ""),
      );
      inbox.reload();
      alerts.reload();
      void refresh();
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <PageHeading
        kicker="Alerts"
        title={<>Never miss <em>the next one</em></>}
        text="Follow a category, a keyword, or both. The server checks every hour and drops new papers in your inbox."
      />
      <div className="alerts-layout">
        <section>
          <h2>Inbox {inbox.data && inbox.data.unread > 0 && <small>({inbox.data.unread} unread)</small>}</h2>
          <p>
            <button className="button" onClick={checkNow} disabled={busy}>
              {busy ? "Checking…" : "Check now"}
            </button>{" "}
            {inbox.data && inbox.data.unread > 0 && (
              <button
                className="text-button"
                onClick={async () => {
                  await api.markRead();
                  inbox.reload();
                  void refresh();
                }}
              >
                Mark all read
              </button>
            )}
            {msg && <span className="hint"> {msg}</span>}
          </p>
          {err && <ErrorBox message={err} />}
          {inbox.loading && <Loading />}
          {inbox.error && <ErrorBox message={inbox.error} onRetry={inbox.reload} />}
          {inbox.data && inbox.data.results.length === 0 && (
            <p className="hint">No alerts yet. Follow something on the right, then press Check now.</p>
          )}
          <div className="paper-list">
            {inbox.data?.results.map((n) => (
              <div
                key={n.id}
                className={n.read ? "inbox-item" : "inbox-item unread"}
                onClickCapture={() => {
                  if (!n.read) api.markRead([n.id]).then(refresh).catch(() => {});
                }}
              >
                <PaperCard paper={n.article} note={`${n.read ? "" : "New · "}matched ${n.alert} · ${formatDate(n.created_at)}`} />
              </div>
            ))}
          </div>
        </section>

        <aside className="panel">
          <h2>Follow</h2>
          <form className="stack-form" onSubmit={create}>
            <label>
              Category
              <select value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="">Any category</option>
                {cats.data &&
                  Object.entries(cats.data).map(([archive, group]) => (
                    <optgroup key={archive} label={archive}>
                      <option value={archive}>All of {archive}</option>
                      {Object.entries(group).map(([code, name]) => (
                        <option key={code} value={code}>
                          {code}: {name}
                        </option>
                      ))}
                    </optgroup>
                  ))}
              </select>
            </label>
            <label>
              Keyword (optional)
              <input value={keyword} onChange={(e) => setKeyword(e.target.value)} placeholder="e.g. diffusion" maxLength={120} />
            </label>
            <label>
              Deliver to
              <select value={channel} onChange={(e) => setChannel(e.target.value as "in_app" | "email")}>
                <option value="in_app">This inbox</option>
                <option value="email" disabled={!cfg.data?.email_alerts}>
                  Email {cfg.data?.email_alerts ? `(${me?.email})` : "(not configured on this server)"}
                </option>
              </select>
            </label>
            <button className="button" disabled={!category && !keyword.trim()}>
              Follow
            </button>
          </form>
          <h2>Following</h2>
          {alerts.data && alerts.data.results.length === 0 && <p className="hint">Nothing yet.</p>}
          <ul>
            {alerts.data?.results.map((a) => (
              <li key={a.id}>
                <span>
                  {a.category ? <Link to={`/categories/${a.category}`}>{a.label}</Link> : a.label}
                  <br />
                  <small>
                    {a.channel === "email" ? "email" : "inbox"} · checked{" "}
                    {a.last_checked_at ? formatDate(a.last_checked_at) : "not yet"}
                  </small>
                </span>
                <button
                  className="text-button"
                  onClick={async () => {
                    await api.deleteAlert(a.id);
                    alerts.reload();
                    inbox.reload();
                    void refresh();
                  }}
                >
                  Unfollow
                </button>
              </li>
            ))}
          </ul>
        </aside>
      </div>
    </div>
  );
}
