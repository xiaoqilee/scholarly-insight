"""Alerts: find new papers for every subscription and drop them in users' inboxes.

Data flow per run:

  1. Group active subscriptions by (category, keyword) in a hash map, so 50
     users following cs.LG cost ONE arXiv query, not 50.
  2. For each group, read the newest window (submittedDate, descending). It goes
     through the normal cache, so it is usually a database read, not an arXiv call.
  3. Binary search the sorted timestamps for each subscriber's cutoff
     (last check minus a lookback, because arXiv announces papers 1-3 days
     after their submission date). Everything left of the cutoff is new.
  4. Insert Notification rows. A unique (alert_id, arxiv_id) constraint plus a
     pre-check makes re-runs idempotent: nobody is notified twice.
  5. Optionally email each user one digest of their un-emailed notifications.

Runs on a timer inside the API process (ALERT_INTERVAL_MIN) and on demand
from POST /api/me/alerts/run or `python -m scripts.run_alerts`.
"""
from __future__ import annotations

import asyncio
import logging
import smtplib
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from typing import Callable

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .arxiv_client import ArxivError, ArxivRequest, ArxivUnavailable, build_search_query
from .config import settings
from .dsa.search import first_not_newer
from .models import AlertSubscription, Article, Notification, User

log = logging.getLogger("scholarly.alerts")

MAX_PER_ALERT_PER_RUN = 50

Sender = Callable[[str, str, str], None]  # (to, subject, body)


def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def smtp_sender(to: str, subject: str, body: str) -> None:
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = settings.smtp_from, to, subject
    msg.set_content(body)
    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=20) as s:
        s.starttls()
        if settings.smtp_user:
            s.login(settings.smtp_user, settings.smtp_password)
        s.send_message(msg)


def alert_label(category: str | None, keyword: str | None) -> str:
    parts = [p for p in (category, f'"{keyword}"' if keyword else None) if p]
    return " + ".join(parts)


class AlertRunner:
    def __init__(self, svc, sender: Sender | None = None, lookback_days: int = settings.alert_lookback_days):
        self.svc = svc
        self.sender = sender if sender is not None else (smtp_sender if settings.smtp_host else None)
        self.lookback = timedelta(days=lookback_days)
        self.runs = 0

    async def run(self, user_uid: str | None = None) -> dict:
        now = datetime.fromtimestamp(self.svc.clock(), timezone.utc)
        async with self.svc.sm() as s:
            q = select(AlertSubscription).where(AlertSubscription.active.is_(True))
            if user_uid:
                q = q.where(AlertSubscription.user_uid == user_uid)
            subs = list(await s.scalars(q))

        groups: dict[tuple[str | None, str | None], list[AlertSubscription]] = {}
        for sub in subs:
            groups.setdefault((sub.category, (sub.keyword or "").strip().lower() or None), []).append(sub)

        created = 0
        failed: list[str] = []
        for (category, keyword), members in groups.items():
            try:
                newest = await self._newest(category, keyword)
            except (ArxivError, ArxivUnavailable, ValueError) as e:
                log.warning("alert group %s failed: %s", alert_label(category, keyword), e)
                failed.append(alert_label(category, keyword))
                continue
            stamps = [_utc(a.published).timestamp() for a in newest]  # sorted newest first
            for sub in members:
                cutoff = _utc(sub.last_checked_at or sub.created_at) - self.lookback
                n = first_not_newer(stamps, cutoff.timestamp())
                ids = [a.arxiv_id for a in newest[:n]]
                created += await self._record(sub.id, sub.user_uid, ids, now)

        emailed = await self._send_emails(user_uid) if self.sender else 0
        self.runs += 1
        return {"subscriptions": len(subs), "queries": len(groups), "new_notifications": created,
                "emails_sent": emailed, "failed": failed}

    async def _newest(self, category: str | None, keyword: str | None) -> list[Article]:
        sq = build_search_query(category=category, q=keyword)
        base = ArxivRequest(search_query=sq, sort_by="submittedDate", sort_order="descending")
        res = await self.svc.search(base, 0, self.svc.window_size)
        return res.articles

    async def _record(self, alert_id: int, user_uid: str, ids: list[str], now: datetime) -> int:
        added = 0

        async def tx(s: AsyncSession):
            nonlocal added
            added = 0
            if ids:
                have = set(await s.scalars(select(Notification.arxiv_id).where(
                    Notification.alert_id == alert_id, Notification.arxiv_id.in_(ids))))
                fresh = [i for i in ids if i not in have][:MAX_PER_ALERT_PER_RUN]  # dedupe, then cap
                for arxiv_id in fresh:
                    s.add(Notification(user_uid=user_uid, alert_id=alert_id, arxiv_id=arxiv_id, created_at=now))
                    added += 1
            sub = await s.get(AlertSubscription, alert_id)
            if sub is not None:
                sub.last_checked_at = now

        await self.svc._write(tx)
        return added

    async def _send_emails(self, user_uid: str | None) -> int:
        async with self.svc.sm() as s:
            q = (
                select(Notification, Article, User, AlertSubscription)
                .join(Article, Article.arxiv_id == Notification.arxiv_id)
                .join(User, User.uid == Notification.user_uid)
                .join(AlertSubscription, AlertSubscription.id == Notification.alert_id)
                .where(Notification.emailed.is_(False), AlertSubscription.channel == "email",
                       User.email.is_not(None))
                .order_by(Notification.user_uid, Notification.id)
            )
            if user_uid:
                q = q.where(Notification.user_uid == user_uid)
            rows = (await s.execute(q)).all()

        by_user: dict[str, list] = {}
        for n, a, u, sub in rows:
            by_user.setdefault(u.uid, []).append((n, a, u, sub))

        sent = 0
        for uid, items in by_user.items():
            to = items[0][2].email
            lines = [f"{len(items)} new paper(s) matched your Scholarly Insight alerts:", ""]
            for n, a, _, sub in items:
                lines += [f"[{alert_label(sub.category, sub.keyword)}] {a.title}",
                          f"  {settings.public_app_url}/paper/{a.arxiv_id}", ""]
            lines.append(f"Manage alerts: {settings.public_app_url}/alerts")
            try:
                await asyncio.to_thread(self.sender, to, f"{len(items)} new papers for you", "\n".join(lines))
            except Exception as e:  # noqa: BLE001  (one bad address must not stop the rest)
                log.warning("email to %s failed: %s", to, e)
                continue
            ids = [n.id for n, *_ in items]

            async def tx(s: AsyncSession, ids=ids):
                for n in await s.scalars(select(Notification).where(Notification.id.in_(ids))):
                    n.emailed = True

            await self.svc._write(tx)
            sent += 1
        return sent


async def alert_loop(runner: AlertRunner, interval_min: int) -> None:
    """Background timer. Sleeps first, so startup (and tests) never wait on arXiv."""
    while True:
        await asyncio.sleep(interval_min * 60)
        try:
            summary = await runner.run()
            log.info("alert run: %s", summary)
        except Exception:  # noqa: BLE001
            log.exception("alert run crashed; will retry next interval")
