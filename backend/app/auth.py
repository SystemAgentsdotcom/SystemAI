"""Website password, browser session cookie and protection of the media files.

When APP_PASSWORD is set:
- API calls must send the header X-App-Password, or the session cookie set by /api/auth/check.
- /media (videos, thumbnails, uploads) need the same, so a leaked link alone is not
  enough. The cookie is what lets <video>, <img> and download links work, since they cannot send headers.
- The headless renderer fetches job media with a per-process internal token in the URL.
- Too many wrong passwords from one IP address are refused for a while.
"""
from __future__ import annotations

import hashlib
import hmac
import secrets
import threading
import time
from collections import defaultdict, deque

from fastapi import Header, HTTPException, Request
from fastapi.staticfiles import StaticFiles
from starlette.responses import JSONResponse

from app.config import APP_PASSWORD, LOGIN_MAX_FAILURES, LOGIN_WINDOW_MINUTES, SESSION_DAYS

COOKIE_NAME = "aivg_session"
# Changes on every server start; only the renderer (started by this process) ever sees it.
INTERNAL_TOKEN = secrets.token_urlsafe(32)


def _sign(expires: int) -> str:
    return hmac.new(APP_PASSWORD.encode(), f"aivg-session:{expires}".encode(), hashlib.sha256).hexdigest()


def make_session() -> tuple[str, int]:
    """(cookie value, max age in seconds). The value is signed with the password, so changing the
    password logs every browser out."""
    max_age = int(SESSION_DAYS * 86400)
    expires = int(time.time()) + max_age
    return f"{expires}.{_sign(expires)}", max_age


def valid_session(value: str | None) -> bool:
    if not value or "." not in value:
        return False
    expires, sig = value.split(".", 1)
    if not expires.isdigit() or int(expires) < time.time():
        return False
    return hmac.compare_digest(sig, _sign(int(expires)))


def password_ok(value: str) -> bool:
    return bool(APP_PASSWORD) and hmac.compare_digest(value.encode(), APP_PASSWORD.encode())


def authorized(request: Request, header_password: str = "") -> bool:
    if not APP_PASSWORD:
        return True
    return password_ok(header_password) or valid_session(request.cookies.get(COOKIE_NAME))


def client_ip(request: Request) -> str:
    """Real visitor address; behind a reverse proxy uvicorn's --proxy-headers fills request.client."""
    return request.client.host if request.client else "unknown"


# ---------- brute-force protection ----------

_failures: dict[str, deque] = defaultdict(deque)
_fail_lock = threading.Lock()


def _recent(ip: str) -> deque:
    window = LOGIN_WINDOW_MINUTES * 60
    q = _failures[ip]
    while q and q[0] < time.time() - window:
        q.popleft()
    return q


def login_blocked(ip: str) -> bool:
    with _fail_lock:
        return LOGIN_MAX_FAILURES > 0 and len(_recent(ip)) >= LOGIN_MAX_FAILURES


def record_failure(ip: str) -> None:
    with _fail_lock:
        _recent(ip).append(time.time())


def clear_failures(ip: str) -> None:
    with _fail_lock:
        _failures.pop(ip, None)


# ---------- FastAPI dependency ----------

def require_password(request: Request, x_app_password: str = Header(default="")) -> None:
    if not APP_PASSWORD or valid_session(request.cookies.get(COOKIE_NAME)):
        return
    if x_app_password:
        ip = client_ip(request)
        # Checked before the password itself, so guessing stays blocked even with the right answer.
        if login_blocked(ip):
            raise HTTPException(status_code=429, detail="Too many wrong passwords. Try again in a few minutes.")
        if password_ok(x_app_password):
            return
        record_failure(ip)
    raise HTTPException(status_code=401, detail="Wrong password.")


# ---------- protected static files ----------

class ProtectedFiles(StaticFiles):
    """StaticFiles that requires the password, the session cookie or the renderer's internal token."""

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] == "http" and APP_PASSWORD:
            request = Request(scope)
            token = request.query_params.get("internal", "")
            internal = bool(token) and hmac.compare_digest(token, INTERNAL_TOKEN)
            if not internal and not authorized(request, request.headers.get("x-app-password", "")):
                await JSONResponse({"detail": "Sign in to view this file."}, status_code=401)(scope, receive, send)
                return
        await super().__call__(scope, receive, send)
