import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router";
import { useAuth } from "../lib/auth";
import { useSaved } from "../lib/hooks";
import { ErrorBox } from "./components";

export function Wordmark() {
  return (
    <Link className="wordmark" to="/">
      Scholarly <em>Insight</em>
    </Link>
  );
}

export function AppShell() {
  const { me, signOut, ready } = useAuth();
  const { error } = useSaved();
  const { pathname } = useLocation();
  const unread = me?.unread_notifications ?? 0;
  const inLibrary = pathname.startsWith("/saved") || pathname.startsWith("/history");
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [pathname]); // close the phone menu after navigating

  return (
    <div className="site">
      <header className="masthead">
        <div className="container masthead-inner">
          <Wordmark />
          <button
            className="menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="main-nav"
            onClick={() => setMenuOpen(!menuOpen)}
          >
            <span className="sr-only">{menuOpen ? "Close menu" : "Open menu"}</span>
            {unread > 0 && !menuOpen && <span className="dot" aria-hidden="true" />}
            <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
              {menuOpen ? (
                <path d="M6 6l12 12M18 6 6 18" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h16" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              )}
            </svg>
          </button>
          <nav id="main-nav" className={menuOpen ? "main-nav open" : "main-nav"} aria-label="Primary">
            <NavLink to="/search">Search</NavLink>
            <NavLink to="/categories">Categories</NavLink>
            <NavLink to="/discussions">Forum</NavLink>
            <NavLink to="/saved" className={inLibrary ? "active" : undefined}>
              Library
            </NavLink>
            <NavLink to="/alerts">
              Alerts{unread > 0 && <span className="badge">{unread > 99 ? "99+" : unread}</span>}
            </NavLink>
            <NavLink to="/how-it-works">About</NavLink>
            {!ready ? null : me ? (
              <span className="account">
                <span className="account-name" title={me.email ?? ""}>
                  {me.display_name}
                </span>
                <button className="text-button" onClick={() => void signOut()}>
                  Sign out
                </button>
              </span>
            ) : (
              <Link className="button" to="/signin">
                Sign in
              </Link>
            )}
          </nav>
        </div>
      </header>
      <main className="container content">
        {error && <ErrorBox message={error} />}
        <Outlet />
      </main>
      <footer className="site-footer">
        <div className="container footer-inner">
          <span>
            <Wordmark /> · Big O Scholars · NYU Tandon LeetCode Bootcamp, Fall 2026
          </span>
          <span>Thank you to arXiv for use of its open access interoperability.</span>
        </div>
      </footer>
    </div>
  );
}
