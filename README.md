# Scholarly Insight

**Search arXiv, follow what matters, and talk about it.** A full-stack web app for the NYU Tandon LeetCode Bootcamp (Fall 2026) by team **Big O Scholars**.

Most paper tools stop at search. Scholarly Insight is built around what happens *after* you find a paper: it remembers what you read, tells you what is new since you last looked, explains why a related paper is related, and gives every paper a discussion thread. Every one of those features runs on a data structure from the bootcamp.

| | |
|---|---|
| Frontend | React 19 + TypeScript + Vite ([`frontend/`](frontend/)), responsive down to phone width |
| Backend | Python FastAPI + SQLAlchemy ([`backend/`](backend/)) on **SQLite**: one file holds the cache, accounts and all user data |
| Accounts | Email + password, stored in SQLite (scrypt-hashed passwords, session tokens). No external service |
| Data | [arXiv API](https://info.arxiv.org/help/api/index.html), cached and rate-limited |
| Docs | [Architecture and data flow](docs/ARCHITECTURE.md) · [Product positioning](docs/PRODUCT.md) · [7-minute presentation guide](docs/PRESENTATION.md) · [Backend details](backend/README.md) |

---

## The three questions

**What separates us from other products?** arXiv search, Google Scholar, Semantic Scholar and alphaXiv each do part of this well. We put the loop *search → read → follow → get told what's new → discuss* in one lightweight place, and we are open about how it works: every result shows which cache layer answered it, every "related" paper says why it is there, and the How-it-works page shows live hit rates. Full answer: [docs/PRODUCT.md](docs/PRODUCT.md).

**Are we just a search system?** No. Search is one of eight features. The rest are personal (saved papers, reading history, a For-you feed built from what you read), proactive (alerts and an inbox that find new papers without you searching), and social (per-paper discussion threads with nested replies). See the feature table below.

**How are we managing the data flow?** Requests pass through cheaper layers before arXiv: per-user rate limit (queue) → in-memory LRU cache → database cache → arXiv, with one shared 3-second politeness gap, merging of identical in-flight requests, and batching of detail lookups. Because arXiv publishes once a day, cached data stays fresh until the next midnight US Eastern. Alerts group users by what they follow so 50 people following `cs.LG` cost one query. Diagrams and numbers: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Features (syllabus "Suggested Key Features" → what we built)

| Syllabus feature | What it does in Scholarly Insight | Data structure (LeetCode) |
|---|---|---|
| Search and Browse | Keyword, title, author, abstract, category and date filters; boolean queries like `(transformer OR "state space") NOT title:survey`; sorting; paging; category pages with "**N new since your last visit**" | Stack parser (LC 20/224), binary search (LC 35) |
| Article Details | Abstract, authors, categories, DOI, journal ref, PDF and arXiv links, copy BibTeX, **related papers with a reason** | Graph + BFS (LC 133) |
| User Accounts | Create an account with email and password; passwords hashed with scrypt; sessions stored in SQLite (see [why not Firebase](#accounts-why-sqlite-instead-of-firebase)) | |
| Save favorites | Save / unsave from any card, Saved page | Hash set |
| Alerts | Follow a category, keyword, or both; checked hourly and on demand | Hash map grouping + binary search |
| Reading History | Every opened paper, with visit counts, clearable | |
| Notifications | In-app inbox with unread count; optional email digest (SMTP) | |
| Discussion Forum | Thread per paper, nested replies, recent-discussions page | Tree from parent ids (LC 1110) |
| *Beyond the list* | **For-you feed**, instant **autocomplete** with "did you mean", **trending searches**, live **cache stats** | Heap (LC 347), trie (LC 642), edit-distance DP (LC 72), LRU (LC 146), queue (LC 933) |

---

## Run it locally (about 5 minutes)

Requirements: **Python 3.10+** and **Node 22.22 or newer** (check with `node -v`; the current LTS from nodejs.org works). Older Node versions fail with "Cannot find native binding". No accounts, API keys or database server needed: SQLite is a single file created on first start.

### 1. Backend (terminal 1)

```bash
git clone https://github.com/xiaoqilee/scholarly-insight.git
cd scholarly-insight/backend
python -m venv .venv
source .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install -r requirements.txt
python -m pytest                     # 142 tests, offline, ~8 s
uvicorn app.main:app --reload        # http://localhost:8000/docs
```

### 2. Frontend (terminal 2)

```bash
cd scholarly-insight/frontend
npm install
npm run dev                          # http://localhost:5173
```

Vite forwards `/api` to the backend on port 8000, so nothing else needs configuring. Click **Sign in → Create account** to make an account. Everything is stored in `backend/scholarly_insight.db`.

To use it on your phone, start the frontend with `npm run dev -- --host` and open the `Network:` address it prints (phone and laptop on the same Wi-Fi).

> Upgrading from the mid-program backend? Delete `backend/scholarly_insight.db` once. It is only a cache, and the user tables changed.

### Try this in order (also our demo script)

1. Type `gra` in the search box: suggestions come from a trie, with zero arXiv calls.
2. Search, then open the same page again: the badge changes from *live from arXiv* to *memory cache*.
3. Create an account, open **Categories → cs.LG**, press **Follow cs.LG**.
4. Open a paper: save it, read *Related papers* (each says why), start a discussion and reply to it.
5. **Alerts → Check now**: new papers land in your inbox.
6. Back on **Discover**: the *For you* feed is now built from what you just read.
7. **How it works**: live cache hit rate and arXiv call count.

---

## Accounts: why SQLite instead of Firebase

The syllabus suggests Firebase for authentication. We keep accounts in the same SQLite database as everything else:

- **One place for all data.** Saved papers, history, alerts and forum posts already live in SQLite and point at the user. With Firebase, user ids would come from Google while the data lives here.
- **Runs anywhere with zero setup.** No cloud project, API keys or internet connection needed to run or grade the app.
- **Still done properly.** Passwords are hashed with scrypt and a random salt (never stored in plain text). Signing in creates a random session token; the database stores only its SHA-256, so a copied database file cannot be used to sign in. Sessions expire after 30 days and signing out deletes them. Wrong-email and wrong-password attempts get the same answer, so nobody can probe who has an account. Code: [`backend/app/auth.py`](backend/app/auth.py), tests: [`backend/tests/test_auth.py`](backend/tests/test_auth.py).

If the course requires Firebase, it can be swapped in behind the same `current_user` dependency without touching any feature code.

## Deploy

**Backend on Render** (any Python host works): New → Web Service → this repo, root directory `backend`.
- Build: `pip install -r requirements.txt`
- Start: `uvicorn app.main:app --host 0.0.0.0 --port $PORT --proxy-headers --forwarded-allow-ips='*'`
- **Keep the SQLite file on a persistent disk.** Most hosts wipe the app folder on every deploy. On Render, add a Disk mounted at `/data` and set `DATABASE_URL=sqlite+aiosqlite:////data/scholarly_insight.db`.
- Environment: `CORS_ORIGINS=https://your-site.netlify.app`, `PUBLIC_APP_URL=https://your-site.netlify.app`, optional `SMTP_*` for email alerts. All variables: [`backend/.env.example`](backend/.env.example).

**Frontend on Netlify**: New site → this repo, base directory `frontend` ([`netlify.toml`](frontend/netlify.toml) sets the build). Environment: `VITE_API_BASE_URL=https://your-backend.onrender.com`.

`--proxy-headers` matters: without it every visitor looks like the host's proxy IP and shares one rate-limit budget.

---

## API at a glance

Interactive docs at `/docs` when the backend runs. Accounts: `POST /api/auth/register`, `/api/auth/login`, `/api/auth/logout`. Public: `/api/search`, `/api/browse/{cat}`, `/api/browse/{cat}/new`, `/api/articles/{id}`, `/api/related/{id}`, `/api/suggest`, `/api/trending`, `/api/categories`, `/api/stats`, `/api/forum/threads`. Signed in (`Authorization: Bearer <session token>`): `/api/me`, `/api/me/saved`, `/api/me/history`, `/api/me/alerts`, `/api/me/alerts/run`, `/api/me/notifications`, `/api/me/feed`, and posting to the forum. Full table: [backend/README.md](backend/README.md).

## Repository layout

```
backend/
  app/
    main.py          search, browse, details, suggest, trending, stats
    users.py         accounts, saved, history, alerts, inbox, feed, related, forum
    alerts.py        alert runner: grouping, binary search, inbox, email digest
    auth.py          accounts: register, login, logout, scrypt hashing, sessions
    service.py       cache tiers, windows, single-flight, batching
    arxiv_client.py  query builder, Atom parser, HTTP client
    dsa/             hand-built: LRU, trie, stack parser, queue, binary search, heap, DP, graph BFS, tree
  tests/             142 tests incl. randomized oracle tests for each data structure
  scripts/           smoke_live.py (real arXiv check), run_alerts.py, bench/
frontend/
  src/app/pages/     discover, search, categories, paper, alerts, library, forum, info, signin
  src/lib/           api client, auth (session token), hooks
docs/                architecture, product positioning, presentation guide
```

## How the project followed the syllabus

| Syllabus timeline | Status |
|---|---|
| Wk 1: team, explore arXiv API | Done: client, query grammar, Atom parsing, rate limits |
| Wk 2: environment, schema, backend framework | Done: FastAPI, SQLAlchemy schema for all features |
| Wk 3: search and browse backend | Done: filters, boolean queries, windows, caching |
| Wk 4: mid-checkpoint (backend, fetching strategy, search) | Presented Oct 26/27 |
| Wk 5-6: frontend, article details, accounts, forum | Done: React app (mobile-friendly), SQLite accounts, forum, saved, history, alerts, feed |
| Final presentation (Nov 30 / Dec 1, 7 min) | Script and judge Q&A: [docs/PRESENTATION.md](docs/PRESENTATION.md) |

Judging criteria and where we address them: *Project design* → [ARCHITECTURE.md](docs/ARCHITECTURE.md); *Addressing the stated problem* → feature table above; *Presentation and demo* → [PRESENTATION.md](docs/PRESENTATION.md).

## Links

- arXiv API: <https://info.arxiv.org/help/api/index.html> · user manual: <https://info.arxiv.org/help/api/user-manual.html> · terms of use: <https://info.arxiv.org/help/api/tou.html>
- arXiv category taxonomy: <https://arxiv.org/category_taxonomy>
- SQLite: <https://sqlite.org> · Python `hashlib.scrypt`: <https://docs.python.org/3/library/hashlib.html#hashlib.scrypt> · OWASP password storage: <https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html>
- FastAPI: <https://fastapi.tiangolo.com> · React Router: <https://reactrouter.com> · Vite: <https://vite.dev>

---

Thank you to arXiv for use of its open access interoperability. Scholarly Insight is a student project and is not affiliated with arXiv or Cornell University.
