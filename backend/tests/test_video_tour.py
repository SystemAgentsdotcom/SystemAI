"""Video tour: raw walkthrough clips → an edited tour."""
import shutil
import subprocess

import pytest

from app.config import STORAGE_DIR
from app.services import jobs
from app.services import video_tour as vt

needs_ffmpeg = pytest.mark.skipif(not shutil.which("ffmpeg"), reason="FFmpeg is not installed")


def _clip(path, seconds=3, size="320x568"):
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=size={size}:rate=30:duration={seconds}",
                    "-pix_fmt", "yuv420p", str(path)], check=True)


def _stage(client, data, name="walk.mp4"):
    uid = client.post("/api/uploads", json={"filename": name, "size": len(data)}).json()["id"]
    assert client.put(f"/api/uploads/{uid}?offset=0", content=data).status_code == 200
    return uid


def test_settings_are_cleaned():
    s = vt.clean_settings({"style": "nope", "length": 40, "formats": ["horizontal", "x"], "look": "warm", "music_volume": 7})
    assert s["style"] == "reel" and s["length"] == 45 and s["formats"] == ["horizontal"]
    assert s["look"] == "warm" and s["music_volume"] == 1.0
    assert vt.clean_settings({"music": "upload"})["music"] == "none"  # no file uploaded


def test_bad_footage_is_skipped():
    good = [1.0] * 50
    shaky = [1.0] * 15 + [-5.0] * 20 + [1.0] * 15
    clips = [{"duration": 10.0, "scores": shaky}, {"duration": 10.0, "scores": good}]
    windows = vt.pick_windows(clips, 6, 2.0)
    assert windows, "something must be chosen"
    for w in windows:
        if w.clip == 0:  # nothing from the shaky middle (3–7 s)
            assert w.start + w.length <= 3.0 + 0.01 or w.start >= 7.0 - 0.01
    # filming order and no overlaps
    assert windows == sorted(windows, key=lambda w: (w.clip, w.start))
    for a, b in zip(windows, windows[1:]):
        if a.clip == b.clip:
            assert b.start >= a.start + a.length


def test_all_bad_footage_still_gives_one_cut():
    clips = [{"duration": 6.0, "scores": [-4.0] * 30}]
    assert len(vt.pick_windows(clips, 3, 2.0)) == 1


def test_video_tour_needs_clips(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "video_tour", "clip_uploads": "[]"})
    assert r.status_code == 400


def test_video_tour_rejects_non_video(signed_in):
    uid = _stage(signed_in, b"hello", name="notes.txt")
    r = signed_in.post("/api/jobs", data={"mode": "video_tour", "clip_uploads": f'["{uid}"]'})
    assert r.status_code == 400 and "videos must be" in r.json()["detail"]


@needs_ffmpeg
def test_video_tour_job_is_created(signed_in, tmp_path):
    _clip(tmp_path / "a.mp4")
    uid = _stage(signed_in, (tmp_path / "a.mp4").read_bytes())
    r = signed_in.post("/api/jobs", data={"mode": "video_tour", "title": "Villa",
                                          "clip_uploads": f'["{uid}"]',
                                          "tour_options": '{"settings": {"style": "classic", "length": 15}}'})
    assert r.status_code == 201, r.text
    job = jobs.get_job(r.json()["id"])
    assert job["mode"] == "video_tour" and job["clips"] == 1
    assert job["video_input"]["settings"]["style"] == "classic"
    assert (STORAGE_DIR / "jobs" / job["id"] / "input_clip_0.mp4").exists()
    assert signed_in.get(f"/api/jobs/{job['id']}/plan").status_code == 409


@needs_ffmpeg
def test_make_builds_a_video(tmp_path):
    _clip(tmp_path / "a.mp4", seconds=6)
    _clip(tmp_path / "b.mp4", seconds=6, size="568x320")
    out = tmp_path / "tour.mp4"
    settings = vt.clean_settings({"style": "reel", "length": 15, "music": "none", "stabilize": False})
    res = vt.make([tmp_path / "a.mp4", tmp_path / "b.mp4"], settings, None, tmp_path / "work",
                  {"vertical": out}, lambda *_: None)
    assert out.exists() and res["cuts"] and res["duration"] > 1
    info = vt.probe(out)
    assert (info["width"], info["height"]) == (1080, 1920)
