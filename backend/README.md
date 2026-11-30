# Scholarly Insight: Backend

FastAPI service that searches and browses arXiv. Every hot path is built on a
data structure from the bootcamp, implemented by hand in `app/dsa/` and tested
against a brute-force oracle.

## Run it

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
python -m pytest              # 142 tests, no network needed (~8s)
python -m scripts.smoke_live  # optional: checks the real arXiv API (~10s)
uvicorn app.main:app --reload # or --workers 4: the rate limiter is shared
```

Open http://localhost:8000/docs for interactive Swagger docs.

## Bootcamp topics in the code

| Week | Topic | Where | Problem it mirrors | Why it is here |
|---|---|---|---|---|
| 1 | Hash maps | single-flight map, id batcher, query counts | Two Sum style lookups | O(1) "is this already in flight?" |
| 1 + 6 | Hash map + linked list | `dsa/lru.py` L1 cache | LC 146 LRU Cache | O(1) get/put/evict for hot windows |
| 2 | Sorting + binary search | `dsa/search.py`, `/api/browse/{cat}/new` | LC 35 Search Insert Position | "how many new since X" in O(log n), no arXiv call |
| 2 | Queue | `dsa/rate_window.py` per-client limiter | LC 933 Number of Recent Calls | stop one client draining our arXiv budget |
| 3 | Strings + trie | `dsa/trie.py`, `/api/suggest` | LC 642 Autocomplete System | O(prefix) suggestions, top-k cached per node |
| 3 | Stack | `dsa/query_parser.py`, `/api/search?query=` | LC 20 / 224 | parse `(a OR b) NOT c`, validate parentheses |
| 4 | Heap | `dsa/topk.py`, `/api/trending` | LC 347 Top K Frequent | O(n log k) trending searches |
| 4 | Greedy | windows + id batcher | Interval cover / bin packing | fewest arXiv calls that cover a request |
| 7 | Graph + BFS | `dsa/graph.py`, `/api/related` | LC 133 Clone Graph | related papers through co-authors, ranked by hops |
| 7 | Tree | `dsa/tree.py`, forum threads | LC 1110 / N-ary tree | nested replies from flat parent ids, iterative DFS depth |
| 4 | Heap + hash map | `/api/me/feed` | LC 347 | top interest categories, then top-k scored papers |
| 2 | Binary search | `alerts.py` | LC 35 | each subscriber's cutoff in the newest window |
| 8 | DP | `dsa/edit_distance.py`, "did you mean" | LC 72 Edit Distance | typo-tolerant author/term suggestions |

## Endpoints

| Method | Path | What it does |
|---|---|---|
| GET | `/api/search` | Filters `q`, `title`, `author`, `abstract`, `category`, `date_from`, `date_to`, plus boolean `query`; `sort_by`, `sort_order`, `page`, `page_size` |
| GET | `/api/browse/{category}` | Newest papers in a category (`cs.DB`) or archive (`cs`) |
| GET | `/api/browse/{category}/new?since=` | Count and list of papers submitted after a time |
| GET | `/api/articles/{id}` | Abstract, PDF, DOI. Accepts `2410.01234`, `2410.01234v2`, `hep-ex/0307015` |
| GET | `/api/suggest?prefix=&kind=` | Autocomplete for `author`, `term` or `category` |
| GET | `/api/trending?k=` | Most requested searches |
| GET | `/api/categories` | Category groups for menus |
| GET | `/api/stats` | Cache tiers, hit rate, upstream calls |
| GET | `/api/config` | Auth mode and whether email alerts are configured |
| GET | `/api/related/{id}` | Related papers via the co-author graph, each with a reason |
| GET | `/api/forum/threads?arxiv_id=` | Threads for a paper, or most recently active overall |
| GET | `/api/forum/threads/{id}` | Thread with nested comment tree |

Accounts:

| Method | Path | What it does |
|---|---|---|
| POST | `/api/auth/register` | `{email, password, display_name?}` → `{token, user}` (password ≥ 8 chars) |
| POST | `/api/auth/login` | `{email, password}` → `{token, user}` |
| POST | `/api/auth/logout` | Deletes this browser's session |

Signed in (`Authorization: Bearer <token>`):

| Method | Path | What it does |
|---|---|---|
| GET | `/api/me` | Profile and counts (saved, history, alerts, unread) |
| GET / PUT / DELETE | `/api/me/saved`, `/api/me/saved/{id}` | List, save, unsave (idempotent) |
| GET / POST / DELETE | `/api/me/history`, `/api/me/history/{id}` | List, record a view, clear all |
| GET / POST / DELETE | `/api/me/alerts`, `/api/me/alerts/{id}` | Follow a category and/or keyword (`in_app` or `email`) |
| POST | `/api/me/alerts/run` | Check my alerts now |
| GET | `/api/me/notifications` | Inbox; `POST /api/me/notifications/read` marks read |
| GET | `/api/me/feed` | Personalized new papers with a reason each |
| POST | `/api/forum/threads`, `/api/forum/threads/{id}/comments` | Start a thread, reply (`parent_id` for nesting) |

### Demo requests

```bash
curl "localhost:8000/api/search?query=(transformer%20OR%20%22state%20space%22)%20NOT%20title:survey&category=cs.LG"
curl "localhost:8000/api/browse/cs.LG?page=2"      # same window as page 1: no arXiv call
curl "localhost:8000/api/suggest?prefix=lec&kind=author"
curl "localhost:8000/api/browse/cs.LG/new?since=2026-10-22T00:00:00Z"
curl "localhost:8000/api/articles/1706.03762"
curl "localhost:8000/api/trending"
curl "localhost:8000/api/stats"
```

## Data fetching strategy

```
request ──> per-client queue limiter ──> L1 LRU (per worker) ──> L2 database ──> arXiv
                                              hit: ~0 ms            hit: ~2 ms     miss: 3 s slot + latency
```

1. **Windows.** arXiv is called for aligned blocks of 100 results; any page is sliced
   from one or two windows. Paging 1 to 5 at 20 per page costs one call, not five.
2. **Single-flight.** Concurrent misses for the same window share one in-flight task
   (hash map of key to task), so 20 users hitting a cold page cost one call.
3. **Freshness tied to arXiv's schedule.** arXiv publishes once a day, so data is fresh
   until the next midnight US Eastern. After that it is served stale instantly while
   one background task refreshes it (stale-while-revalidate, up to 7 days).
4. **Shared rate limiter.** One atomic `UPDATE ... RETURNING` reserves the next 3 s slot
   in the database, so 4 workers or 2 servers still respect arXiv's limit together.
5. **Batched details.** Detail misses within 25 ms are merged into one `id_list` call
   (up to 100 ids). Details for anything already listed are a local read.
6. **Transport.** gzip responses, `Cache-Control` so browsers reuse fresh results,
   `X-Cache` header showing which tier answered.
7. **Correctness.** Version-less ids (v1/v2 never duplicate), arXiv's transient empty
   pages retried once and never cached, errors mapped to 400/404/422/429/502.

## Schema

Cache: `articles`, `cache_windows`, `rate_limits`.
Users: `users` (email + scrypt password hash), `sessions` (SHA-256 of each token), `saved_articles`, `reading_history`, `alert_subscriptions`,
`notifications`, `forum_threads`, `forum_comments`. Diagram: [../docs/ARCHITECTURE.md](../docs/ARCHITECTURE.md).
Tables are created at startup. If you ran the mid-program version, delete `scholarly_insight.db` once.
SQLite (WAL) locally; set `DATABASE_URL=postgresql+asyncpg://...` for deployment
(`pip install asyncpg`).

## Config (env vars)

`ARXIV_MIN_INTERVAL_S` (3.0), `RATE_LIMITER` (db | process), `WINDOW_SIZE` (100),
`REFRESH_TZ` (America/New_York), `STALE_MAX_S` (604800), `L1_WINDOWS` (512),
`BATCH_WINDOW_MS` (25), `CLIENT_RATE_LIMIT` (600 per `CLIENT_RATE_WINDOW_S`=60),
`DATABASE_URL`, `ARXIV_BASE_URL`, `USER_AGENT`,
`SESSION_DAYS` (30), `CORS_ORIGINS` (*),
`ALERT_INTERVAL_MIN` (60, 0 disables), `ALERT_LOOKBACK_DAYS` (3),
`SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`, `PUBLIC_APP_URL`.
Template: [.env.example](.env.example). Load it with `set -a; source .env; set +a`.

Run alerts from cron instead of the in-process timer: `ALERT_INTERVAL_MIN=0` on the API and
`python -m scripts.run_alerts` on a schedule.

## Accounts

`app/auth.py` keeps accounts in the same SQLite database as everything else. Passwords are
hashed with `hashlib.scrypt` (random 16-byte salt, n=2^14, r=8, p=1) and checked in constant
time. Login returns a random 256-bit token; only its SHA-256 is stored, with a 30-day expiry.
Unknown email and wrong password return the same 401 after the same amount of work.

---
Thank you to arXiv for use of its open access interoperability.
