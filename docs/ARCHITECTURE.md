# Architecture and data flow

## System overview

```mermaid
flowchart LR
  U[Browser<br/>React + Vite] -- "REST /api/*<br/>Bearer session token" --> A[FastAPI backend]
  A -- "accounts, sessions,<br/>saved, history, forum" --> L2
  A --> RL[Per-user rate limit<br/>sliding-window queue]
  RL --> L1[L1: in-memory LRU<br/>per worker]
  L1 -- miss --> L2[(SQLite<br/>cache + all user data)]
  L2 -- miss or expired --> SF[Single-flight +<br/>id batcher]
  SF --> GAP[Shared 3 s gap<br/>arXiv politeness]
  GAP --> X[arXiv API]
  A --> IDX[Tries + co-author graph<br/>built from cached papers]
  T[Alert timer<br/>hourly] --> A
  A -. optional .-> M[SMTP email digest]
```

The frontend never talks to arXiv directly. Everything goes through the backend so we can cache, rate-limit and share work across users.

## The read path (search, browse, details)

```
request ─▶ per-user limit (queue) ─▶ L1 LRU (~0 ms) ─▶ L2 database (~2 ms) ─▶ arXiv (3 s slot + latency)
```

| Technique | What it does | Why |
|---|---|---|
| **Windows** | arXiv is called for aligned blocks of 100 results; any page is sliced from one or two blocks | Paging 1→5 at 20 per page costs 1 arXiv call, not 5 |
| **Freshness tied to arXiv's schedule** | Data is fresh until the next midnight US Eastern; after that it is served instantly as *stale* while one background task refreshes it | arXiv publishes once a day, so a fixed TTL would either waste calls or serve old data |
| **Single-flight** | Concurrent misses for the same window share one in-flight task (hash map key → task) | 20 users opening a cold page cost one call |
| **Batched details** | Detail lookups that miss within 25 ms become one `id_list` call (up to 100 ids) | Opening several papers at once is one call |
| **Shared rate limiter** | One atomic `UPDATE … RETURNING` in the database reserves the next 3 s slot | Several workers or servers still respect arXiv's limit together |
| **Per-user limit** | Sliding-window queue per client IP on endpoints that can reach arXiv | One user cannot drain everyone's arXiv budget. Autocomplete, trending and stats are exempt because they never call arXiv |
| **Transport** | gzip, `Cache-Control` for fresh results, `X-Cache` header with the answering layer | Browsers reuse fresh responses; the UI shows the source badge |

Every response tells the UI which layer answered (`l1`, `db`, `stale`, `arxiv`), shown as a badge, and `/api/stats` exposes hit rate and arXiv call counts (the How-it-works page).

## The write path (user features)

All user data lives in the same SQLite file, keyed by the user id. A paper is always stored locally before a user row points at it, so Saved, History and the inbox render with **no arXiv calls**.

```mermaid
sequenceDiagram
  participant B as Browser
  participant API as FastAPI
  participant DB as Database
  participant AX as arXiv
  B->>API: PUT /api/me/saved/2401.01234 (Bearer token)
  API->>DB: look up SHA-256(token) in sessions
  API->>DB: is the paper stored?
  alt not stored
    API->>AX: id_list=2401.01234 (batched)
    AX-->>API: Atom entry
    API->>DB: insert article
  end
  API->>DB: insert saved_articles (idempotent)
  API-->>B: {saved: true}
```

Writes go through one helper that serializes writes on SQLite and retries on lock contention; on Postgres they run concurrently.

## Alerts and notifications

```mermaid
flowchart TD
  S[Active subscriptions] --> G{Group by<br/>category + keyword<br/>hash map}
  G --> Q1[cs.LG: 1 query]
  G --> Q2[cs.DB + 'joins': 1 query]
  Q1 --> W[Newest window, through the cache<br/>usually a database read]
  W --> BS[Binary search each subscriber's cutoff<br/>last check − 3 days]
  BS --> D[Drop ids already notified<br/>unique alert_id + arxiv_id]
  D --> N[(notifications)]
  N --> I[In-app inbox + unread badge]
  N -. channel = email & SMTP set .-> E[One digest per user]
```

- Runs every `ALERT_INTERVAL_MIN` (60) inside the API, on demand via **Check now** (`POST /api/me/alerts/run`), or from cron with `python -m scripts.run_alerts`.
- **Why a 3-day lookback:** arXiv announces papers 1 to 3 days after their submission date. Comparing only against "last checked" would miss papers submitted before the check but announced after. The lookback plus the unique constraint means nothing is missed and nothing is sent twice.
- **Why grouping:** cost scales with the number of *distinct* things followed, not the number of users.

## Personal and social features

| Feature | Flow | Cost |
|---|---|---|
| **For-you feed** | Hash map of category → weight from history (views) and saves (×3) → top 3 categories with a heap → newest window of each (cached) → score = category interest + 800 per author you have read + recency → top-k heap | Usually 0 arXiv calls (windows are cached daily) |
| **Related papers** | Bipartite paper↔author graph built in memory from every cached paper. Level-order BFS: hop 1 = shares an author, hop 2 = by a co-author. Ranked by hops, then number of linking authors. Before BFS we fetch the first author's recent papers once (cached) to grow the graph. Falls back to same-category papers from the local DB | ≤ 1 cached call |
| **Discussion** | Comments stored flat with `parent_id`; one O(n) pass builds the tree (hash map id → node), iterative DFS sets depth so deep threads cannot overflow the stack | 0 arXiv calls |
| **"N new since your last visit"** | Browser remembers the last visit per category; backend binary-searches the newest window's timestamps | 0 extra calls |
| **Autocomplete** | Three tries (title terms, authors, categories) fed from every cached paper; each node keeps its top-k completions so a lookup is O(prefix). No match → banded edit-distance DP for "did you mean" | 0 arXiv calls |

## Database schema

```mermaid
erDiagram
  users ||--o{ sessions : "signed in on"
  users ||--o{ saved_articles : saves
  users ||--o{ reading_history : reads
  users ||--o{ alert_subscriptions : follows
  alert_subscriptions ||--o{ notifications : produces
  users ||--o{ forum_threads : starts
  forum_threads ||--o{ forum_comments : contains
  forum_comments ||--o{ forum_comments : "replies (parent_id)"
  articles ||--o{ saved_articles : ""
  articles ||--o{ reading_history : ""
  articles ||--o{ notifications : ""
  articles ||--o{ forum_threads : ""
  users {
    string uid PK "random id"
    string email
    string display_name
  }
  articles {
    string arxiv_id PK "version-less"
    json authors
    string primary_category
    datetime published
    float fetched_at
  }
  cache_windows {
    string key PK "sha256(query,start)"
    json article_ids
    int total_results
    float expires_at
  }
  rate_limits {
    string name PK
    float next_at
  }
  reading_history {
    int id PK
    string user_uid
    string arxiv_id
    datetime viewed_at
    int view_count
  }
  alert_subscriptions {
    int id PK
    string category
    string keyword
    string channel
    datetime last_checked_at
  }
  notifications {
    int id PK
    int alert_id
    string arxiv_id
    bool read
    bool emailed
  }
```

Unique constraints make every user action idempotent: `(user, paper)` for saves and history, `(alert, paper)` for notifications.

## Security

- Accounts are stored in SQLite. Passwords: scrypt with a random salt per user, compared in constant time; never stored or logged in plain text.
- Sessions: a random 256-bit token per sign-in; the database keeps only SHA-256(token), so a copied database file cannot be used to sign in. 30-day expiry; signing out deletes the session.
- Unknown email and wrong password return the same 401 after the same amount of hashing work, so the API does not reveal who has an account.
- Users can only read or change their own saved papers, history, alerts and inbox (every query filters by the token's uid). Forum posts require sign-in; reading is public.
- Input limits: boolean queries ≤ 500 chars and 64 tokens, comments ≤ 5000 chars, 20 alerts per user, arXiv's 30,000-result paging cap enforced before calling.

## Scaling notes

- Run several workers (`uvicorn --workers 4`) or servers: the arXiv gap and the L2 cache are shared through the database. L1 and the tries are per worker and warm up from the database at startup.
- SQLite handles a class project comfortably (writes are serialized and retried on lock). If it ever outgrew one file, SQLAlchemy lets `DATABASE_URL` point at Postgres with no code changes.
- Trending counts and the co-author graph are in memory per worker. They are approximate by design (good enough for "what's popular" and "who wrote with whom"); moving them to Redis would make them global.
