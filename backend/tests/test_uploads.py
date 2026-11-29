"""Chunked uploads: large files sent in pieces, then used to create a job."""
from app.config import STORAGE_DIR


def _start(client, size, name="clip.mp4"):
    r = client.post("/api/uploads", json={"filename": name, "size": size})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def test_pieces_then_job(signed_in):
    data = b"x" * 2500
    uid = _start(signed_in, len(data))
    for off in range(0, len(data), 1000):
        r = signed_in.put(f"/api/uploads/{uid}?offset={off}", content=data[off:off + 1000])
        assert r.status_code == 200, r.text
        assert r.json()["received"] == min(off + 1000, len(data))
    r = signed_in.post("/api/jobs", data={"mode": "talking_head", "video_upload": uid})
    assert r.status_code == 201, r.text
    job = r.json()
    saved = STORAGE_DIR / "jobs" / job["id"] / "input_video.mp4"
    assert saved.read_bytes() == data
    assert not (STORAGE_DIR / "uploads" / f"{uid}.part").exists()


def test_wrong_offset_reports_progress(signed_in):
    uid = _start(signed_in, 10)
    assert signed_in.put(f"/api/uploads/{uid}?offset=0", content=b"abcd").status_code == 200
    r = signed_in.put(f"/api/uploads/{uid}?offset=0", content=b"abcd")
    assert r.status_code == 409 and r.json()["detail"] == "received=4"


def test_incomplete_upload_rejected(signed_in):
    uid = _start(signed_in, 10)
    signed_in.put(f"/api/uploads/{uid}?offset=0", content=b"abc")
    r = signed_in.post("/api/jobs", data={"mode": "talking_head", "video_upload": uid})
    assert r.status_code == 400 and "incomplete" in r.json()["detail"]


def test_too_much_data_and_bad_id(signed_in):
    uid = _start(signed_in, 3)
    assert signed_in.put(f"/api/uploads/{uid}?offset=0", content=b"abcdef").status_code == 413
    assert signed_in.put("/api/uploads/../../etc?offset=0", content=b"a").status_code in (404, 405)
    assert signed_in.put("/api/uploads/nothex?offset=0", content=b"a").status_code == 404


def test_requires_password(client):
    assert client.post("/api/uploads", json={"filename": "a.mp4", "size": 1}).status_code == 401
