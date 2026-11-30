# Final presentation guide (7 minutes including judge Q&A)

Aim for **5 minutes of talk and demo**, leaving about 2 minutes for questions. Every team member must be present (syllabus requirement).

## Before you present

- Run the app the night before *and* 30 minutes before. Create an account, follow `cs.LG`, open 3 or 4 papers, start one discussion. This warms the cache and gives the For-you feed something to work with.
- Keep the How-it-works page in a second tab.
- Plan B if arXiv is slow: everything you already opened is served from cache, so a warmed demo still works. Say so if it happens; it proves the design.

## Suggested run of show

| Time | Who | What to say / show |
|---|---|---|
| 0:00–0:40 | Speaker 1 | **Problem.** Thousands of new arXiv papers a month. Finding one is search; keeping up is the hard part. We built the loop: find, read, follow, get told what is new, discuss. |
| 0:40–1:40 | Speaker 2 | **Find.** Type `gra` → autocomplete (trie, no arXiv call). Run a search → *live from arXiv* badge. Run it again → *memory cache*. Show a boolean query and a broken one with a clear error (stack parser). |
| 1:40–2:40 | Speaker 3 | **Read and remember.** Open a paper: save it, scroll to Related papers, point at the reason line (graph BFS over co-authors). Show History and Saved. |
| 2:40–3:40 | Speaker 4 | **Keep up.** Category page: "N new since your last visit" (binary search). Follow it. Alerts → Check now → inbox fills. Mention 50 users following cs.LG still cost one query. |
| 3:40–4:20 | Speaker 5 / 1 | **Personal and social.** Discover → For you, each card says why. Open a discussion thread with a nested reply. |
| 4:20–5:00 | Speaker 2 | **How it works.** Live hit rate and arXiv call count. The data-structure table: 9 bootcamp topics, each in a visible feature. Close: *"Not just search: a reading companion for arXiv."* |

## Likely judge questions

**What separates you from arXiv or Google Scholar?**
They are great at finding papers. We focus on keeping up: what is new since you last looked, alerts on category + keyword, a feed from your own reading, and a discussion thread on each paper, all in one place, with every recommendation explaining itself.

**Isn't this just a search engine?**
Search is one of eight features. Five of them work when you are *not* searching: alerts, inbox, For-you feed, history, discussion.

**How do you handle arXiv's rate limits with many users?**
Four layers: a per-user limit, an in-memory LRU, a database cache, then arXiv with one shared 3-second gap. Identical concurrent requests are merged, detail lookups are batched, and we fetch 100 results at a time and slice pages out of them. Data stays fresh until arXiv's next daily update. The How-it-works page shows the hit rate live.

**How is the data flowing for alerts?**
Group subscriptions by what is followed (hash map), read the newest 100 papers per group (usually from cache), binary search each user's cutoff, insert notifications with a uniqueness constraint so nobody gets a duplicate. We look back 3 days because arXiv announces papers 1 to 3 days after submission.

**Where are the LeetCode topics?**
Trie (autocomplete), stack (boolean parser), queue (rate limit), binary search (what's new), heap (trending, feed), hash map + linked list (LRU cache), graph BFS (related papers), tree (comment threads), DP (did-you-mean). Each has randomized tests against a brute-force version.

**How do you know it works?**
142 automated tests, offline, in about 8 seconds, including oracle tests for each data structure and account tests (hashing, sessions, expiry).

**Security?**
Accounts live in SQLite with scrypt-hashed passwords; the database stores only a hash of each session token, sessions expire after 30 days, and users can only touch their own data.

**The syllabus mentions Firebase. Why SQLite?**
One database for everything (accounts and the data that belongs to them), zero setup to run or grade, and no outside service. Passwords and sessions follow standard practice (scrypt, hashed tokens, expiry). Firebase could be swapped in behind the same sign-in check without changing any feature.

**Does it work on a phone?**
Yes. Show it: the layout switches to a menu button, filters fold away, and every page fits a 375-px screen with no sideways scrolling.

**What would you do next?**
Citation graph from Semantic Scholar to extend related papers, weekly digests, forum moderation, shared reading lists.
