"""Accounts stored in our own database (SQLite by default). No third-party auth service.

Passwords
    Hashed with scrypt (Python standard library): a random 16-byte salt per user and
    a memory-hard cost, so a stolen database cannot be cracked quickly. We store
    `scrypt$n$r$p$salt$hash` and compare with a constant-time check.

Sessions
    Signing in creates a random 256-bit token. The browser keeps it and sends
    `Authorization: Bearer <token>`. We store only SHA-256(token), so the database
    alone cannot be used to sign in. Signing out deletes the row; rows expire after
    SESSION_DAYS (30).

Routes: POST /api/auth/register, POST /api/auth/login, POST /api/auth/logout.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import re
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Header, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from .config import settings
from .models import Session, User

router = APIRouter()

_SCRYPT = {"n": 2**14, "r": 8, "p": 1}
_EMAIL = re.compile(r"^[^@\s]{1,64}@[^@\s]+\.[^@\s]{2,}$")
# A real hash to compare against when the email does not exist, so a wrong email
# takes as long as a wrong password and response time does not reveal who has an account.
_DUMMY_HASH: str | None = None


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, dklen=32, **_SCRYPT)
    b64 = lambda b: base64.b64encode(b).decode()  # noqa: E731
    return f"scrypt${_SCRYPT['n']}${_SCRYPT['r']}${_SCRYPT['p']}${b64(salt)}${b64(digest)}"


def verify_password(password: str, stored: str) -> bool:
    try:
        algo, n, r, p, salt, digest = stored.split("$")
        if algo != "scrypt":
            return False
        expected = base64.b64decode(digest)
        got = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt), dklen=len(expected),
                             n=int(n), r=int(r), p=int(p))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(got, expected)


def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def _now(request: Request) -> datetime:
    return datetime.fromtimestamp(request.app.state.service.clock(), timezone.utc)


class RegisterIn(BaseModel):
    email: str = Field(..., max_length=255)
    password: str = Field(..., min_length=8, max_length=128)
    display_name: str | None = Field(None, max_length=80)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        v = v.strip().lower()
        if not _EMAIL.match(v):
            raise ValueError("enter a valid email address")
        return v

    @field_validator("display_name")
    @classmethod
    def _name(cls, v: str | None) -> str | None:
        return v.strip() or None if v else None


class LoginIn(BaseModel):
    email: str = Field(..., max_length=255)
    password: str = Field(..., max_length=128)


def _user_out(u: User) -> dict:
    return {"uid": u.uid, "email": u.email, "display_name": u.display_name}


async def _new_session(request: Request, uid: str) -> str:
    svc = request.app.state.service
    token = secrets.token_urlsafe(32)
    now = _now(request)

    async def tx(s: AsyncSession):
        s.add(Session(token_hash=token_hash(token), user_uid=uid, created_at=now,
                      expires_at=now + timedelta(days=settings.session_days)))
        await s.execute(delete(Session).where(Session.user_uid == uid, Session.expires_at < now))

    await svc._write(tx)
    return token


@router.post("/api/auth/register", status_code=201, summary="Create an account and sign in")
async def register(body: RegisterIn, request: Request):
    svc = request.app.state.service
    pw_hash = hash_password(body.password)
    uid = "u_" + secrets.token_hex(8)
    made: list[User] = []

    async def tx(s: AsyncSession):
        if await s.scalar(select(User.uid).where(User.email == body.email)):
            raise HTTPException(409, "an account with this email already exists")
        user = User(uid=uid, email=body.email, password_hash=pw_hash, created_at=_now(request),
                    display_name=body.display_name or body.email.split("@")[0])
        s.add(user)
        made.append(user)

    await svc._write(tx)
    return {"token": await _new_session(request, uid), "user": _user_out(made[0])}


@router.post("/api/auth/login", summary="Sign in with email and password")
async def login(body: LoginIn, request: Request):
    global _DUMMY_HASH
    svc = request.app.state.service
    async with svc.sm() as s:
        user = await s.scalar(select(User).where(User.email == body.email.strip().lower()))
    if user is None:
        _DUMMY_HASH = _DUMMY_HASH or hash_password("not-a-real-password")
        verify_password(body.password, _DUMMY_HASH)  # same cost as a real check
        raise HTTPException(401, "wrong email or password")
    if not verify_password(body.password, user.password_hash):
        raise HTTPException(401, "wrong email or password")
    return {"token": await _new_session(request, user.uid), "user": _user_out(user)}


@router.post("/api/auth/logout", summary="Sign this browser out")
async def logout(request: Request, authorization: str | None = Header(None)):
    if authorization and authorization.lower().startswith("bearer "):
        h = token_hash(authorization[7:].strip())

        async def tx(s: AsyncSession):
            await s.execute(delete(Session).where(Session.token_hash == h))

        await request.app.state.service._write(tx)
    return {"signed_out": True}


async def current_user(request: Request, authorization: str | None = Header(None)) -> User:
    """FastAPI dependency: the signed-in user, or 401."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(401, "sign in required", headers={"WWW-Authenticate": "Bearer"})
    h = token_hash(authorization[7:].strip())
    async with request.app.state.service.sm() as s:
        row = (await s.execute(
            select(User, Session.expires_at).join(Session, Session.user_uid == User.uid)
            .where(Session.token_hash == h))).first()
    if row is None or _utc(row[1]) <= _now(request):
        raise HTTPException(401, "your session has expired, please sign in again",
                            headers={"WWW-Authenticate": "Bearer"})
    return row[0]
