"""Accounts in SQLite: register, login, logout, session expiry, password storage."""
from sqlalchemy import select

from app.auth import hash_password, token_hash, verify_password
from app.main import app
from app.models import Session, User

PW = "correct horse battery"


def test_password_hashing():
    h = hash_password(PW)
    assert h.startswith("scrypt$") and PW not in h
    assert verify_password(PW, h) and not verify_password("wrong password", h)
    assert hash_password(PW) != h  # random salt per hash
    assert not verify_password(PW, "garbage") and not verify_password(PW, "md5$x$y$z$a$b")


def test_register_login_logout(client):
    r = client.post("/api/auth/register", json={"email": "  Ann@NYU.edu ", "password": PW, "display_name": "Ann L"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["user"]["email"] == "ann@nyu.edu" and body["user"]["display_name"] == "Ann L"
    h1 = {"Authorization": f"Bearer {body['token']}"}
    assert client.get("/api/me", headers=h1).json()["email"] == "ann@nyu.edu"

    # same email, any case, is taken
    assert client.post("/api/auth/register", json={"email": "ANN@nyu.edu", "password": PW}).status_code == 409
    # wrong password and unknown email give the same message
    bad1 = client.post("/api/auth/login", json={"email": "ann@nyu.edu", "password": "nope nope nope"})
    bad2 = client.post("/api/auth/login", json={"email": "who@nyu.edu", "password": PW})
    assert bad1.status_code == bad2.status_code == 401 and bad1.json() == bad2.json()

    # a second browser gets its own session; logging out one leaves the other signed in
    t2 = client.post("/api/auth/login", json={"email": "ANN@nyu.edu", "password": PW}).json()["token"]
    h2 = {"Authorization": f"Bearer {t2}"}
    assert client.post("/api/auth/logout", headers=h1).status_code == 200
    assert client.get("/api/me", headers=h1).status_code == 401
    assert client.get("/api/me", headers=h2).status_code == 200


def test_register_validation(client):
    for payload in ({"email": "not-an-email", "password": PW}, {"email": "a@b.co", "password": "short"},
                    {"email": "a@b.co"}):
        assert client.post("/api/auth/register", json=payload).status_code == 422


def test_session_expires(client, clock):
    tok = client.post("/api/auth/register", json={"email": "e@x.edu", "password": PW}).json()["token"]
    h = {"Authorization": f"Bearer {tok}"}
    clock.advance(29 * 86400)
    assert client.get("/api/me", headers=h).status_code == 200
    clock.advance(2 * 86400)
    r = client.get("/api/me", headers=h)
    assert r.status_code == 401 and "expired" in r.json()["detail"]


def test_database_never_holds_password_or_token(client):
    tok = client.post("/api/auth/register", json={"email": "p@x.edu", "password": PW}).json()["token"]
    svc = app.state.service

    async def read():
        async with svc.sm() as s:
            user = await s.scalar(select(User).where(User.email == "p@x.edu"))
            sessions = list(await s.scalars(select(Session.token_hash).where(Session.user_uid == user.uid)))
        return user, sessions

    user, sessions = client.portal.call(read)  # run on the app's own event loop
    assert PW not in user.password_hash
    assert sessions == [token_hash(tok)] and tok not in sessions
