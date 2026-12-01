from app import auth
from app.services import jobs

from .conftest import PASSWORD


def test_health_is_public(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["password_required"] is True


def test_api_needs_password(client):
    assert client.get("/api/jobs").status_code == 401
    assert client.get("/api/jobs", headers={"X-App-Password": "nope"}).status_code == 401
    assert client.get("/api/jobs", headers={"X-App-Password": PASSWORD}).status_code == 200


def test_login_sets_session_cookie(signed_in):
    assert auth.COOKIE_NAME in signed_in.cookies
    # The cookie alone is enough (this is what <video> and download links rely on).
    assert signed_in.get("/api/jobs").status_code == 200


def test_logout_clears_cookie(signed_in):
    assert signed_in.post("/api/auth/logout").status_code == 204
    assert signed_in.get("/api/jobs").status_code == 401


def test_forged_or_expired_session_is_rejected(client):
    client.cookies.set(auth.COOKIE_NAME, "9999999999.deadbeef")
    assert client.get("/api/jobs").status_code == 401
    client.cookies.set(auth.COOKIE_NAME, f"1.{auth._sign(1)}")  # correctly signed but expired
    assert client.get("/api/jobs").status_code == 401


def test_too_many_wrong_passwords_are_blocked(client):
    for _ in range(3):
        assert client.get("/api/jobs", headers={"X-App-Password": "wrong"}).status_code == 401
    # Blocked now, even with the right password, until the window passes.
    assert client.get("/api/jobs", headers={"X-App-Password": PASSWORD}).status_code == 429


def _media_job():
    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    (d / "video_v1.mp4").write_bytes(b"fake video")
    return job_id


def test_media_needs_sign_in(client):
    job_id = _media_job()
    assert client.get(f"/media/{job_id}/video_v1.mp4").status_code == 401
    assert client.get(f"/media/{job_id}/video_v1.mp4", headers={"X-App-Password": PASSWORD}).status_code == 200


def test_media_with_cookie(signed_in):
    job_id = _media_job()
    r = signed_in.get(f"/media/{job_id}/video_v1.mp4")
    assert r.status_code == 200 and r.content == b"fake video"


def test_media_with_renderer_token(client):
    job_id = _media_job()
    assert client.get(f"/media/{job_id}/video_v1.mp4?internal=wrong").status_code == 401
    assert client.get(f"/media/{job_id}/video_v1.mp4?internal={auth.INTERNAL_TOKEN}").status_code == 200



def test_website_pages_are_not_cached(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    from app.main import fresh_pages  # noqa: F401 - the middleware is registered on the app
    from app import main
    from fastapi import FastAPI
    from fastapi.responses import HTMLResponse, JSONResponse
    app = FastAPI()
    app.middleware("http")(main.fresh_pages)
    app.get("/")(lambda: HTMLResponse("<html></html>"))
    app.get("/api/x")(lambda: JSONResponse({}))
    c = TestClient(app)
    assert c.get("/").headers["cache-control"] == "no-cache"
    assert "cache-control" not in c.get("/api/x").headers
