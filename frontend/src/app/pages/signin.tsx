import { useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router";
import { useAuth } from "../../lib/auth";
import { ErrorBox, PageHeading } from "../components";

export function SignInPage() {
  const { me, signIn, register } = useAuth();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (me) return <Navigate to="/" replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setBusy(true);
    try {
      if (mode === "signin") await signIn(email, password);
      else await register(email, password, name);
      navigate("/");
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const creating = mode === "register";
  return (
    <div className="auth-page">
      <PageHeading
        kicker="Account"
        title={creating ? <>Create an <em>account</em></> : <>Welcome <em>back</em></>}
        text="Save papers, keep a reading history, follow categories and join discussions."
      />
      <nav className="tabs" aria-label="Account">
        <button className={!creating ? "active" : ""} onClick={() => setMode("signin")} type="button">
          Sign in
        </button>
        <button className={creating ? "active" : ""} onClick={() => setMode("register")} type="button">
          Create account
        </button>
      </nav>
      <form className="stack-form signin-box" onSubmit={submit}>
        {creating && (
          <label>
            Name (shown on your forum posts)
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
          </label>
        )}
        <label>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
            inputMode="email"
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            minLength={creating ? 8 : undefined}
            autoComplete={creating ? "new-password" : "current-password"}
            required
          />
          {creating && <small className="hint">At least 8 characters.</small>}
        </label>
        {err && <ErrorBox message={err} />}
        <button className="button" disabled={busy}>
          {busy ? "One moment…" : creating ? "Create account" : "Sign in"}
        </button>
      </form>
    </div>
  );
}
