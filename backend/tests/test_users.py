"""Accounts, saved papers, history, alerts, inbox, feed, related papers, forum."""
from datetime import timedelta

import pytest

from app.alerts import AlertRunner
from app.models import AlertSubscription, User
from tests.conftest import NEWEST, aid



def signup(client, email: str) -> dict:
    r = client.post("/api/auth/register", json={"email": email, "password": "correct horse battery"})
    assert r.status_code == 201, r.text
    return {"Authorization": f"Bearer {r.json()['token']}"}


@pytest.fixture
def ANN(client):
    return signup(client, "ann@nyu.edu")


@pytest.fixture
def BOB(client):
    return signup(client, "bob@nyu.edu")


def test_auth_required_and_bad_tokens(client):
    assert client.get("/api/me").status_code == 401
    assert client.get("/api/me", headers={"Authorization": "Bearer made-up-token"}).status_code == 401
    assert client.get("/api/me", headers={"Authorization": "Basic abc"}).status_code == 401


def test_me_creates_user(client, ANN):
    r = client.get("/api/me", headers=ANN)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["uid"].startswith("u_") and body["email"] == "ann@nyu.edu"
    assert body["display_name"] == "ann" and body["saved"] == 0


def test_save_unsave_is_idempotent_and_private(client, fake, ANN, BOB):
    for _ in range(2):
        assert client.put(f"/api/me/saved/{aid(3)}v2", headers=ANN).json() == {"arxiv_id": aid(3), "saved": True}
    client.put(f"/api/me/saved/{aid(4)}", headers=ANN)
    saved = client.get("/api/me/saved", headers=ANN).json()["results"]
    assert [s["article"]["arxiv_id"] for s in saved] == [aid(4), aid(3)]  # newest first
    assert client.get("/api/me/saved", headers=BOB).json()["results"] == []
    client.delete(f"/api/me/saved/{aid(3)}", headers=ANN)
    assert [s["article"]["arxiv_id"] for s in client.get("/api/me/saved", headers=ANN).json()["results"]] == [aid(4)]
    assert client.put("/api/me/saved/not-an-id", headers=ANN).status_code == 422


def test_save_unknown_paper_404(client, fake, ANN):
    fake.missing.add(aid(9))
    assert client.put(f"/api/me/saved/{aid(9)}", headers=ANN).status_code == 404


def test_history_dedupes_and_counts(client, clock, ANN):
    client.post(f"/api/me/history/{aid(1)}", headers=ANN)
    clock.advance(10)
    client.post(f"/api/me/history/{aid(2)}", headers=ANN)
    clock.advance(10)
    client.post(f"/api/me/history/{aid(1)}", headers=ANN)
    items = client.get("/api/me/history", headers=ANN).json()["results"]
    assert [(i["article"]["arxiv_id"], i["view_count"]) for i in items] == [(aid(1), 2), (aid(2), 1)]
    client.delete("/api/me/history", headers=ANN)
    assert client.get("/api/me/history", headers=ANN).json()["results"] == []


def test_alert_validation(client, ANN, BOB):
    assert client.post("/api/me/alerts", json={}, headers=ANN).status_code == 422
    assert client.post("/api/me/alerts", json={"category": "cs.NOPE"}, headers=ANN).status_code == 422
    assert client.post("/api/me/alerts", json={"category": " ", "keyword": " "}, headers=ANN).status_code == 422
    r = client.post("/api/me/alerts", json={"category": "cs.DB", "keyword": "  joins "}, headers=ANN)
    assert r.status_code == 201 and r.json()["label"] == 'cs.DB + "joins"'
    assert client.delete(f"/api/me/alerts/{r.json()['id']}", headers=BOB).status_code == 404


def test_alerts_notify_once_and_group_queries(client, fake, clock, ANN, BOB):
    clock.t = (NEWEST + timedelta(hours=1)).timestamp()
    a = client.post("/api/me/alerts", json={"category": "cs.DB"}, headers=ANN).json()
    client.post("/api/me/alerts", json={"category": "cs.DB"}, headers=BOB)
    calls = len(fake.requests)

    summary = client.post("/api/me/alerts/run", headers=ANN).json()
    # cutoff = created - 3 days = NEWEST - 71h, so papers 0..70 are new; capped at 50 per run
    assert summary["new_notifications"] == 50 and summary["queries"] == 1
    assert len(fake.requests) == calls + 1
    inbox = client.get("/api/me/notifications", headers=ANN).json()
    assert inbox["unread"] == 50 and inbox["results"][0]["alert"] == "cs.DB"
    assert inbox["results"][0]["article"]["arxiv_id"] == aid(0)

    again = client.post("/api/me/alerts/run", headers=ANN).json()
    assert again["new_notifications"] == 21  # the 71 - 50 left over by the cap, never repeats
    all_ids = [n["article"]["arxiv_id"] for n in client.get("/api/me/notifications?limit=200", headers=ANN).json()["results"]]
    assert len(all_ids) == len(set(all_ids))

    client.post("/api/me/notifications/read", json={"ids": [inbox["results"][0]["id"]]}, headers=ANN)
    assert client.get("/api/me", headers=ANN).json()["unread_notifications"] == len(all_ids) - 1
    client.post("/api/me/notifications/read", json={}, headers=ANN)
    assert client.get("/api/me/notifications?unread_only=true", headers=ANN).json()["results"] == []
    # Bob's alert was not run (user-scoped run), and deleting Ann's alert clears its inbox
    assert client.get("/api/me/notifications", headers=BOB).json()["unread"] == 0
    client.delete(f"/api/me/alerts/{a['id']}", headers=ANN)
    assert client.get("/api/me/notifications", headers=ANN).json()["results"] == []


@pytest.mark.asyncio
async def test_alert_runner_groups_users_and_emails(make_svc, fake, clock):
    clock.t = (NEWEST + timedelta(hours=1)).timestamp()
    svc = await make_svc()
    sent = []
    runner = AlertRunner(svc, sender=lambda to, subj, body: sent.append((to, subj, body)), lookback_days=1)
    now = NEWEST + timedelta(hours=1)

    async def setup(s):
        for uid in ("u1", "u2", "u3"):
            s.add(User(uid=uid, email=f"{uid}@x.edu", display_name=uid, password_hash="x", created_at=now))
        await s.flush()
        s.add(AlertSubscription(user_uid="u1", category="cs.DB", channel="email", created_at=now))
        s.add(AlertSubscription(user_uid="u2", category="cs.DB", channel="in_app", created_at=now))
        s.add(AlertSubscription(user_uid="u3", category="cs.DB", keyword="Joins", channel="email", created_at=now))

    await svc._write(setup)
    out = await runner.run()
    # u1 and u2 share one query; u3's keyword ("joins", case-folded) is a second one
    assert out["queries"] == 2 and out["subscriptions"] == 3
    assert out["new_notifications"] == 23 * 3  # cutoff NEWEST-23h: papers 0..22 are newer
    assert sorted(to for to, *_ in sent) == ["u1@x.edu", "u3@x.edu"]
    assert "23 new paper(s)" in sent[0][2] and "/paper/2410.00000" in sent[0][2]
    again = await runner.run()
    assert again["new_notifications"] == 0 and again["emails_sent"] == 0


def test_feed_cold_start_then_personalized(client, ANN):
    assert client.get("/api/me/feed", headers=ANN).json()["cold_start"] is True
    client.post(f"/api/me/history/{aid(5)}", headers=ANN)
    client.put(f"/api/me/saved/{aid(6)}", headers=ANN)
    body = client.get("/api/me/feed?k=10", headers=ANN).json()
    assert body["cold_start"] is False and body["categories"] == ["cs.DB"]
    got = [r["article"]["arxiv_id"] for r in body["results"]]
    assert len(got) == 10 and aid(5) not in got and aid(6) not in got
    assert got[0] == aid(0)  # newest wins when interest is equal
    assert body["results"][0]["reason"].startswith("New in cs.DB")


def test_related_falls_back_to_category(client):
    client.get("/api/browse/cs.DB")  # cache 100 cs.DB papers
    body = client.get(f"/api/related/{aid(7)}?k=5").json()
    assert len(body["results"]) == 5
    assert all(r["reason"] == "Recent in cs.DB" for r in body["results"])
    assert aid(7) not in [r["article"]["arxiv_id"] for r in body["results"]]


def test_forum_threads_and_nested_replies(client, ANN, BOB):
    assert client.post("/api/forum/threads", json={"arxiv_id": aid(1), "title": "Q", "body": "x"},
                       headers=ANN).status_code == 422  # title too short
    t = client.post("/api/forum/threads", json={"arxiv_id": aid(1), "title": "Does it scale?", "body": "Curious."},
                    headers=ANN)
    assert t.status_code == 201, t.text
    t = t.json()
    root = t["comments"][0]
    assert root["author"] == "ann" and root["depth"] == 0
    r = client.post(f"/api/forum/threads/{t['id']}/comments", json={"body": "Yes", "parent_id": root["id"]}, headers=BOB)
    reply = r.json()["comments"][0]["replies"][0]
    client.post(f"/api/forum/threads/{t['id']}/comments", json={"body": "Why?", "parent_id": reply["id"]}, headers=ANN)
    full = client.get(f"/api/forum/threads/{t['id']}").json()
    assert full["comment_count"] == 3
    assert full["comments"][0]["replies"][0]["replies"][0]["depth"] == 2
    assert client.post(f"/api/forum/threads/{t['id']}/comments", json={"body": "   "}, headers=BOB).status_code == 422
    assert client.post(f"/api/forum/threads/{t['id']}/comments", json={"body": "x", "parent_id": 999},
                       headers=BOB).status_code == 422
    assert client.post(f"/api/forum/threads/{t['id']}/comments", json={"body": "x"}).status_code == 401
    listing = client.get(f"/api/forum/threads?arxiv_id={aid(1)}v1").json()["results"]
    assert listing[0]["comments"] == 3 and listing[0]["paper_title"] == f"Paper {aid(1)}"
    assert client.get("/api/forum/threads/999").status_code == 404


def test_cors_allows_writes(client):
    r = client.options("/api/me/saved/2410.00001", headers={
        "Origin": "http://localhost:5173", "Access-Control-Request-Method": "PUT",
        "Access-Control-Request-Headers": "authorization"})
    assert r.status_code == 200 and "PUT" in r.headers["access-control-allow-methods"]
