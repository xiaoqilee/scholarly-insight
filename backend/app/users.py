"""Signed-in features (accounts: see auth.py): saved papers, reading history, alerts, inbox, "for you" feed,
plus public related-papers and the discussion forum.

All writes go through ArticleService._write (serialized on SQLite, retried on
lock contention). Papers are always stored before a user row points at them,
so foreign keys hold and the UI can render saved/history lists with no arXiv calls.
"""
from __future__ import annotations

from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, func, select
from sqlalchemy.ext.asyncio import AsyncSession

from .alerts import AlertRunner, alert_label
from .arxiv_client import ArxivError, ArxivRequest, ArxivUnavailable, build_search_query, parse_arxiv_id
from .auth import current_user
from .categories import ALL_CODES
from .dsa.topk import top_k
from .dsa.tree import build_tree, count_nodes
from .dsa.trie import normalize
from .models import (
    AlertSubscription,
    Article,
    ForumComment,
    ForumThread,
    Notification,
    ReadingHistory,
    SavedArticle,
    User,
)
from .schemas import ArticleSummary
from .service import ArticleService

router = APIRouter()


def _svc(request: Request) -> ArticleService:
    return request.app.state.service


def _now(svc: ArticleService) -> datetime:
    return datetime.fromtimestamp(svc.clock(), timezone.utc)


def _iso(dt: datetime | None) -> str | None:
    if dt is None:
        return None
    return (dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).isoformat()


async def _ensure_article(svc: ArticleService, raw_id: str) -> Article:
    """Make sure the paper is stored locally (one batched arXiv call if not)."""
    try:
        base, _ = parse_arxiv_id(raw_id)
        row, _ = await svc.get_article(base)
    except ValueError as e:
        raise HTTPException(422, str(e))
    except ArxivError as e:
        raise HTTPException(400, str(e))
    except ArxivUnavailable as e:
        raise HTTPException(502, str(e))
    if row is None:
        raise HTTPException(404, f"article {raw_id} not found")
    return row


def _summary(a: Article) -> dict:
    return ArticleSummary.model_validate(a).model_dump(mode="json")


# ------------------------------------------------------------------ profile

@router.get("/api/me", summary="Current user and counts")
async def me(user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    async with svc.sm() as s:
        def count(model, *where):
            return s.scalar(select(func.count()).select_from(model).where(model.user_uid == user.uid, *where))
        saved = await count(SavedArticle)
        history = await count(ReadingHistory)
        alerts = await count(AlertSubscription, AlertSubscription.active.is_(True))
        unread = await count(Notification, Notification.read.is_(False))
    return {"uid": user.uid, "email": user.email, "display_name": user.display_name,
            "saved": saved, "history": history,
            "alerts": alerts, "unread_notifications": unread}


# ------------------------------------------------------------------ saved

@router.get("/api/me/saved", summary="Saved papers, newest first")
async def list_saved(user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    async with svc.sm() as s:
        rows = (await s.execute(
            select(SavedArticle.saved_at, Article)
            .join(Article, Article.arxiv_id == SavedArticle.arxiv_id)
            .where(SavedArticle.user_uid == user.uid)
            .order_by(SavedArticle.saved_at.desc(), SavedArticle.id.desc())
        )).all()
    return {"results": [{"saved_at": _iso(at), "article": _summary(a)} for at, a in rows]}


@router.put("/api/me/saved/{arxiv_id:path}", summary="Save a paper (idempotent)")
async def save(arxiv_id: str, user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    art = await _ensure_article(svc, arxiv_id)

    async def tx(s: AsyncSession):
        exists = await s.scalar(select(SavedArticle.id).where(
            SavedArticle.user_uid == user.uid, SavedArticle.arxiv_id == art.arxiv_id))
        if exists is None:
            s.add(SavedArticle(user_uid=user.uid, arxiv_id=art.arxiv_id, saved_at=_now(svc)))

    await svc._write(tx)
    return {"arxiv_id": art.arxiv_id, "saved": True}


@router.delete("/api/me/saved/{arxiv_id:path}", summary="Unsave a paper")
async def unsave(arxiv_id: str, user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    try:
        base, _ = parse_arxiv_id(arxiv_id)
    except ValueError as e:
        raise HTTPException(422, str(e))

    async def tx(s: AsyncSession):
        await s.execute(delete(SavedArticle).where(
            SavedArticle.user_uid == user.uid, SavedArticle.arxiv_id == base))

    await svc._write(tx)
    return {"arxiv_id": base, "saved": False}


# ------------------------------------------------------------------ history

@router.get("/api/me/history", summary="Recently opened papers")
async def list_history(limit: int = Query(50, ge=1, le=200),
                       user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    async with svc.sm() as s:
        rows = (await s.execute(
            select(ReadingHistory.viewed_at, ReadingHistory.view_count, Article)
            .join(Article, Article.arxiv_id == ReadingHistory.arxiv_id)
            .where(ReadingHistory.user_uid == user.uid)
            .order_by(ReadingHistory.viewed_at.desc(), ReadingHistory.id.desc()).limit(limit)
        )).all()
    return {"results": [{"viewed_at": _iso(at), "view_count": n, "article": _summary(a)} for at, n, a in rows]}


@router.post("/api/me/history/{arxiv_id:path}", summary="Record that the user opened a paper")
async def record_view(arxiv_id: str, user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    art = await _ensure_article(svc, arxiv_id)
    now = _now(svc)

    async def tx(s: AsyncSession):
        row = await s.scalar(select(ReadingHistory).where(
            ReadingHistory.user_uid == user.uid, ReadingHistory.arxiv_id == art.arxiv_id))
        if row is None:
            s.add(ReadingHistory(user_uid=user.uid, arxiv_id=art.arxiv_id, viewed_at=now, view_count=1))
        else:
            row.viewed_at, row.view_count = now, row.view_count + 1

    await svc._write(tx)
    return {"arxiv_id": art.arxiv_id, "recorded": True}


@router.delete("/api/me/history", summary="Clear reading history")
async def clear_history(user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    async def tx(s: AsyncSession):
        await s.execute(delete(ReadingHistory).where(ReadingHistory.user_uid == user.uid))

    await svc._write(tx)
    return {"cleared": True}


# ------------------------------------------------------------------ alerts

class AlertIn(BaseModel):
    category: str | None = None
    keyword: str | None = Field(None, max_length=120)
    channel: Literal["in_app", "email"] = "in_app"

    @field_validator("category", "keyword")
    @classmethod
    def _blank_is_none(cls, v):
        return v.strip() or None if isinstance(v, str) else v


def _alert_out(a: AlertSubscription) -> dict:
    return {"id": a.id, "category": a.category, "keyword": a.keyword, "channel": a.channel,
            "label": alert_label(a.category, a.keyword), "created_at": _iso(a.created_at),
            "last_checked_at": _iso(a.last_checked_at)}


@router.get("/api/me/alerts", summary="Alert subscriptions")
async def list_alerts(user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    async with svc.sm() as s:
        rows = await s.scalars(select(AlertSubscription).where(
            AlertSubscription.user_uid == user.uid, AlertSubscription.active.is_(True)
        ).order_by(AlertSubscription.id))
        return {"results": [_alert_out(a) for a in rows]}


@router.post("/api/me/alerts", status_code=201, summary="Follow a category and/or keyword")
async def create_alert(body: AlertIn, user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    if not body.category and not body.keyword:
        raise HTTPException(422, "choose a category, a keyword, or both")
    if body.category and body.category not in ALL_CODES:
        raise HTTPException(422, f"unknown category {body.category!r}; see /api/categories")
    created: list[AlertSubscription] = []

    async def tx(s: AsyncSession):
        count = await s.scalar(select(func.count()).select_from(AlertSubscription).where(
            AlertSubscription.user_uid == user.uid, AlertSubscription.active.is_(True)))
        if count >= 20:
            raise HTTPException(422, "limit of 20 alerts reached")
        row = AlertSubscription(user_uid=user.uid, category=body.category, keyword=body.keyword,
                                channel=body.channel, active=True, created_at=_now(svc))
        s.add(row)
        await s.flush()
        created.append(row)

    await svc._write(tx)
    return _alert_out(created[0])


@router.delete("/api/me/alerts/{alert_id}", summary="Stop an alert")
async def delete_alert(alert_id: int, user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    async def tx(s: AsyncSession):
        row = await s.get(AlertSubscription, alert_id)
        if row is None or row.user_uid != user.uid:
            raise HTTPException(404, "alert not found")
        await s.execute(delete(Notification).where(Notification.alert_id == alert_id))
        await s.delete(row)

    await svc._write(tx)
    return {"deleted": alert_id}


@router.post("/api/me/alerts/run", summary="Check my alerts now (otherwise runs on a timer)")
async def run_my_alerts(request: Request, user: User = Depends(current_user)):
    runner: AlertRunner = request.app.state.alert_runner
    return await runner.run(user_uid=user.uid)


@router.get("/api/me/notifications", summary="In-app inbox of new papers from alerts")
async def notifications(
    unread_only: bool = False, limit: int = Query(50, ge=1, le=200),
    user: User = Depends(current_user), svc: ArticleService = Depends(_svc),
):
    async with svc.sm() as s:
        q = (
            select(Notification, Article, AlertSubscription)
            .join(Article, Article.arxiv_id == Notification.arxiv_id)
            .join(AlertSubscription, AlertSubscription.id == Notification.alert_id)
            .where(Notification.user_uid == user.uid)
        )
        if unread_only:
            q = q.where(Notification.read.is_(False))
        rows = (await s.execute(q.order_by(Notification.created_at.desc(), Article.published.desc()).limit(limit))).all()
        unread = await s.scalar(select(func.count()).select_from(Notification).where(
            Notification.user_uid == user.uid, Notification.read.is_(False)))
    return {
        "unread": unread,
        "results": [{"id": n.id, "read": n.read, "created_at": _iso(n.created_at),
                     "alert": alert_label(sub.category, sub.keyword), "article": _summary(a)}
                    for n, a, sub in rows],
    }


class ReadIn(BaseModel):
    ids: list[int] | None = None  # None marks everything read


@router.post("/api/me/notifications/read", summary="Mark notifications read")
async def mark_read(body: ReadIn, user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    async def tx(s: AsyncSession):
        q = select(Notification).where(Notification.user_uid == user.uid, Notification.read.is_(False))
        if body.ids is not None:
            q = q.where(Notification.id.in_(body.ids))
        for n in await s.scalars(q):
            n.read = True

    await svc._write(tx)
    return {"ok": True}


# ------------------------------------------------------------------ for-you feed

@router.get("/api/me/feed", summary="Personalized new papers from your reading (hash map + heap)")
async def feed(k: int = Query(20, ge=1, le=50),
               user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    async with svc.sm() as s:
        hist = (await s.execute(
            select(Article, ReadingHistory.view_count)
            .join(ReadingHistory, ReadingHistory.arxiv_id == Article.arxiv_id)
            .where(ReadingHistory.user_uid == user.uid)
        )).all()
        saved = list(await s.scalars(
            select(Article).join(SavedArticle, SavedArticle.arxiv_id == Article.arxiv_id)
            .where(SavedArticle.user_uid == user.uid)))

    # 1. Interest profile: hash maps of category -> weight and known authors.
    cat_weight: dict[str, int] = {}
    authors: set[str] = set()
    seen: set[str] = set()
    for art, views in [(a, n) for a, n in hist] + [(a, 3) for a in saved]:  # a save counts like 3 views
        seen.add(art.arxiv_id)
        if art.primary_category in ALL_CODES:
            cat_weight[art.primary_category] = cat_weight.get(art.primary_category, 0) + views
        authors.update(normalize(x["name"]) for x in art.authors if x.get("name"))
    if not cat_weight:
        return {"cold_start": True, "categories": [], "results": []}

    # 2. Top 3 categories with the heap, then their newest windows (cached daily).
    top_cats = top_k(cat_weight, 3)
    total_w = sum(w for _, w in top_cats)
    candidates: dict[str, tuple[Article, str]] = {}
    for cat, _ in top_cats:
        base = ArxivRequest(search_query=build_search_query(category=cat),
                            sort_by="submittedDate", sort_order="descending")
        try:
            res = await svc.search(base, 0, svc.window_size)
        except (ArxivError, ArxivUnavailable):
            continue
        for a in res.articles:
            if a.arxiv_id not in seen:
                candidates.setdefault(a.arxiv_id, (a, cat))

    # 3. Score: category interest + shared authors + recency; keep the best k with a heap.
    if not candidates:
        return {"cold_start": False, "categories": [c for c, _ in top_cats], "results": []}
    newest = max(a.published.timestamp() if a.published.tzinfo else a.published.replace(tzinfo=timezone.utc).timestamp()
                 for a, _ in candidates.values())
    scores: dict[str, int] = {}
    reasons: dict[str, str] = {}
    for aid, (a, cat) in candidates.items():
        ts = a.published.timestamp() if a.published.tzinfo else a.published.replace(tzinfo=timezone.utc).timestamp()
        shared = [x["name"] for x in a.authors if x.get("name") and normalize(x["name"]) in authors]
        age_days = (newest - ts) / 86400
        score = 1000 * cat_weight.get(cat, 0) / total_w + 800 * len(shared) + max(0, 300 - 30 * age_days)
        scores[aid] = int(score)
        reasons[aid] = f"By {shared[0]}, an author you read" if shared else f"New in {cat}, which you read most"
    best = top_k(scores, k)
    return {
        "cold_start": False,
        "categories": [c for c, _ in top_cats],
        "results": [{"score": sc, "reason": reasons[aid], "article": _summary(candidates[aid][0])}
                    for aid, sc in best],
    }


# ------------------------------------------------------------------ related papers

@router.get("/api/related/{arxiv_id:path}", summary="Related papers via the co-author graph (BFS)")
async def related(arxiv_id: str, k: int = Query(8, ge=1, le=20), svc: ArticleService = Depends(_svc)):
    art = await _ensure_article(svc, arxiv_id)
    # Grow the graph around this paper: the first author's recent work (one cached call).
    names = [x["name"] for x in art.authors if x.get("name")]
    if names:
        try:
            base = ArxivRequest(search_query=build_search_query(author=names[0]),
                                sort_by="submittedDate", sort_order="descending")
            await svc.search(base, 0, svc.window_size)
        except (ArxivError, ArxivUnavailable, ValueError):
            pass  # related papers degrade gracefully to what is already cached
    hits = svc.graph.related(art.arxiv_id)[:k]
    rows = {a.arxiv_id: a for a in await svc._load_articles([h.arxiv_id for h in hits])}
    out = []
    for h in hits:
        if h.arxiv_id in rows:
            why = (f"Shares author{'s' if len(h.linked_by) > 1 else ''} {', '.join(h.linked_by[:3])}"
                   if h.hops == 1 else f"By co-author {', '.join(h.linked_by[:2])}")
            out.append({"hops": h.hops, "reason": why, "article": _summary(rows[h.arxiv_id])})
    if len(out) < k and art.primary_category:  # fill from the same category, local DB only
        have = {o["article"]["arxiv_id"] for o in out} | {art.arxiv_id}
        async with svc.sm() as s:
            more = await s.scalars(
                select(Article).where(Article.primary_category == art.primary_category,
                                      Article.arxiv_id.not_in(have))
                .order_by(Article.published.desc()).limit(k - len(out)))
            out += [{"hops": None, "reason": f"Recent in {art.primary_category}", "article": _summary(a)}
                    for a in more]
    return {"arxiv_id": art.arxiv_id, "graph_papers": len(svc.graph), "results": out}


# ------------------------------------------------------------------ forum

class ThreadIn(BaseModel):
    arxiv_id: str
    title: str = Field(..., min_length=3, max_length=200)
    body: str = Field(..., min_length=1, max_length=5000)


class CommentIn(BaseModel):
    body: str = Field(..., min_length=1, max_length=5000)
    parent_id: int | None = None


def _clean(text: str) -> str:
    t = text.strip()
    if not t:
        raise HTTPException(422, "text cannot be blank")
    return t


@router.get("/api/forum/threads", summary="Discussion threads, for one paper or most recent overall")
async def list_threads(arxiv_id: str | None = None, limit: int = Query(30, ge=1, le=100),
                       svc: ArticleService = Depends(_svc)):
    replies = (select(ForumComment.thread_id, func.count().label("n"), func.max(ForumComment.created_at).label("last"))
               .group_by(ForumComment.thread_id).subquery())
    q = (select(ForumThread, User.display_name, Article.title, replies.c.n, replies.c.last)
         .join(User, User.uid == ForumThread.author_uid)
         .join(Article, Article.arxiv_id == ForumThread.arxiv_id)
         .outerjoin(replies, replies.c.thread_id == ForumThread.id))
    if arxiv_id:
        try:
            base, _ = parse_arxiv_id(arxiv_id)
        except ValueError as e:
            raise HTTPException(422, str(e))
        q = q.where(ForumThread.arxiv_id == base)
    async with svc.sm() as s:
        rows = (await s.execute(q.order_by(func.coalesce(replies.c.last, ForumThread.created_at).desc()).limit(limit))).all()
    return {"results": [
        {"id": t.id, "arxiv_id": t.arxiv_id, "paper_title": title, "title": t.title, "author": name,
         "created_at": _iso(t.created_at), "comments": n or 0, "last_activity": _iso(last or t.created_at)}
        for t, name, title, n, last in rows
    ]}


@router.post("/api/forum/threads", status_code=201, summary="Start a discussion on a paper")
async def create_thread(body: ThreadIn, user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    art = await _ensure_article(svc, body.arxiv_id)
    title, text = _clean(body.title), _clean(body.body)
    made: list[int] = []

    async def tx(s: AsyncSession):
        now = _now(svc)
        t = ForumThread(arxiv_id=art.arxiv_id, author_uid=user.uid, title=title, created_at=now)
        s.add(t)
        await s.flush()
        s.add(ForumComment(thread_id=t.id, parent_id=None, author_uid=user.uid, body=text, created_at=now))
        made.append(t.id)

    await svc._write(tx)
    return await get_thread(made[0], svc)


@router.get("/api/forum/threads/{thread_id}", summary="A thread with its nested comment tree")
async def get_thread(thread_id: int, svc: ArticleService = Depends(_svc)):
    async with svc.sm() as s:
        row = (await s.execute(
            select(ForumThread, User.display_name, Article.title)
            .join(User, User.uid == ForumThread.author_uid)
            .join(Article, Article.arxiv_id == ForumThread.arxiv_id)
            .where(ForumThread.id == thread_id))).first()
        if row is None:
            raise HTTPException(404, "thread not found")
        comments = (await s.execute(
            select(ForumComment, User.display_name)
            .join(User, User.uid == ForumComment.author_uid)
            .where(ForumComment.thread_id == thread_id)
            .order_by(ForumComment.created_at, ForumComment.id))).all()
    t, name, paper_title = row
    tree = build_tree({"id": c.id, "parent_id": c.parent_id, "author": n, "author_uid": c.author_uid,
                       "body": c.body, "created_at": _iso(c.created_at)} for c, n in comments)
    return {"id": t.id, "arxiv_id": t.arxiv_id, "paper_title": paper_title, "title": t.title,
            "author": name, "created_at": _iso(t.created_at), "comment_count": count_nodes(tree),
            "comments": tree}


@router.post("/api/forum/threads/{thread_id}/comments", status_code=201, summary="Reply in a thread")
async def add_comment(thread_id: int, body: CommentIn,
                      user: User = Depends(current_user), svc: ArticleService = Depends(_svc)):
    text = _clean(body.body)

    async def tx(s: AsyncSession):
        if await s.get(ForumThread, thread_id) is None:
            raise HTTPException(404, "thread not found")
        if body.parent_id is not None:
            parent = await s.get(ForumComment, body.parent_id)
            if parent is None or parent.thread_id != thread_id:
                raise HTTPException(422, "parent comment is not in this thread")
        s.add(ForumComment(thread_id=thread_id, parent_id=body.parent_id, author_uid=user.uid,
                           body=text, created_at=_now(svc)))

    await svc._write(tx)
    return await get_thread(thread_id, svc)
