# Product positioning

## The problem

arXiv receives tens of thousands of new papers a month. A student or researcher has two jobs: **find** the papers that matter today, and **keep up** with the ones that will appear tomorrow. arXiv's own site is excellent at hosting and listing papers, but its search is plain, there is no memory of what you read, and there is nowhere to talk about a paper.

## Who it is for

Students and early researchers who follow a few areas (say `cs.LG` and `cs.DB`), read a handful of papers a week, and want to know what is new without checking five sites.

## Are we just a search system?

No. Search is the entry point; the product is the loop around it:

| Stage | Feature | What a pure search engine would not do |
|---|---|---|
| **Find** | Search with filters, boolean queries, autocomplete, "did you mean" | (this part is search) |
| **Read** | Details page, related papers *with reasons*, BibTeX | Explains *why* a paper is related (shared author, co-author) |
| **Remember** | Saved papers, reading history | Knows what you already read |
| **Keep up** | Follow categories/keywords, hourly alerts, inbox, "N new since your last visit" | Works when you are *not* searching |
| **Personalize** | For-you feed built from your reading | Ranks new papers by your own interests |
| **Discuss** | Thread per paper, nested replies | Adds people to papers |

## What separates us from other products

We are honest that each idea exists somewhere. As far as we know (worth re-checking before you quote it, products change):

| Product | Strong at | Where Scholarly Insight differs |
|---|---|---|
| arXiv.org | Canonical source, daily listings, category email mailings | We add autocomplete, boolean query validation, personal history, a For-you feed, and discussion. Our alerts can be keyword + category, not only whole categories |
| Google Scholar | Coverage across publishers, citation counts, alerts | Not arXiv-first, no discussion, no view of what is new *since you last looked* in a category |
| Semantic Scholar | AI summaries, citation graph, research feeds | Much larger and heavier; we are a lightweight, arXiv-only tool where every recommendation shows its reason |
| alphaXiv | Discussion on arXiv papers | We combine discussion with search, alerts, history and a feed in one place |
| arxiv-sanity-lite | Tag-based recommendations for arXiv | We add accounts, alerts, an inbox and discussion |

Our differentiators, in one line each:

1. **One loop, one place:** find → read → follow → get told what's new → discuss, without switching sites.
2. **"New since your last visit":** every category page and alert answers *what changed since I last looked*, computed with binary search over cached data.
3. **Explainable recommendations:** related papers and the For-you feed always say why ("Shares author Grace Hopper", "New in cs.LG, which you read most"). No black box.
4. **Fast and polite by design:** most requests never reach arXiv (live hit rate on the How-it-works page), which keeps the app quick and keeps us within arXiv's usage rules even with many users.
5. **Transparent:** each result shows which cache layer answered and the exact arXiv query we sent.

## What we deliberately did not build

- Full-text PDF search or AI summaries: arXiv's API gives metadata and abstracts only, and running models was out of scope for a 9-week bootcamp.
- Citation counts: these need another data source (e.g. Semantic Scholar's API). A natural next step.
- Moderation tools for the forum beyond sign-in and length limits.

## Next steps if we continued

1. Citation graph from the Semantic Scholar API to extend related papers beyond co-authors.
2. Weekly email digest option and per-alert frequency.
3. Forum moderation (report, delete own comment) and upvotes.
4. Shared reading lists for lab groups.
