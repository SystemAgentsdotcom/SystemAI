import json
import time

from app.routes import jobs as routes
from app.services import jobs
from app.services.render import build_props


def test_create_job_validates_input(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "voiceover"})
    assert r.status_code == 400
    r = signed_in.post("/api/jobs", data={"mode": "voiceover"}, files={"audio": ("a.txt", b"x")})
    assert r.status_code == 400
    r = signed_in.post("/api/jobs", data={"mode": "nope"}, files={"audio": ("a.mp3", b"x")})
    assert r.status_code == 400


def test_create_voiceover_job_is_queued(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "voiceover", "title": "Test"}, files={"audio": ("voice.mp3", b"ID3fake")})
    assert r.status_code == 201
    job = r.json()
    assert job["status"] == "queued" and job["title"] == "Test"
    assert (jobs.job_dir(job["id"]) / "input_audio.mp3").exists()
    assert signed_in.get(f"/api/jobs/{job['id']}").json()["id"] == job["id"]


def test_empty_upload_is_refused(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "voiceover"}, files={"audio": ("voice.mp3", b"")})
    assert r.status_code == 400


def test_download_works_with_cookie(signed_in):
    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    jobs.create_job(job_id, "Clip", "", "a.mp3")
    (d / "video_v1.mp4").write_bytes(b"mp4")
    jobs._update(job_id, status="done", current_version=1)
    r = signed_in.get(f"/api/jobs/{job_id}/download")
    assert r.status_code == 200 and r.content == b"mp4"


def test_renderer_urls_carry_internal_token():
    beats = [{"start": 0.0, "end": 2.0, "text": "hello"}]
    scenes = [{"type": "kinetic", "headline": "hello"}]
    props = build_props("abc", beats, scenes, [], 2.0, "en", True)
    assert "internal=" in props["audioSrc"]


def test_proposal_survives_restart():
    job_id = jobs.new_job_id()
    jobs.job_dir(job_id).mkdir(parents=True)
    with routes._proposal_lock:
        routes._set_proposal(job_id, {"status": "ready", "instruction": "x", "scenes": []})
        routes._proposals.clear()  # simulate a restart
        assert routes._get_proposal(job_id)["status"] == "ready"
        routes._set_proposal(job_id, {"status": "thinking", "instruction": "y"})
        routes._proposals.clear()
        assert routes._get_proposal(job_id)["status"] == "failed"
        routes._set_proposal(job_id, None)
        assert routes._get_proposal(job_id) is None


def test_cleanup_deletes_only_old_finished_jobs():
    old_id, new_id, busy_id = jobs.new_job_id(), jobs.new_job_id(), jobs.new_job_id()
    for job_id in (old_id, new_id, busy_id):
        jobs.job_dir(job_id).mkdir(parents=True)
        jobs.create_job(job_id, "x", "", "a.mp3")
    jobs._update(old_id, status="done")
    jobs._update(new_id, status="done")
    jobs._update(busy_id, status="processing")
    week_ago = time.time() - 8 * 86400
    for job_id in (old_id, busy_id):
        jobs._jobs[job_id]["updated_at"] = week_ago
    assert jobs.cleanup_old_jobs(7) == [old_id]
    assert not jobs.job_dir(old_id).exists()
    assert jobs.get_job(new_id) and jobs.get_job(busy_id)
    assert jobs.cleanup_old_jobs(0) == []
    json.dumps(jobs.list_jobs())


def test_talking_head_with_broll_and_options(signed_in):
    import io

    from PIL import Image

    buf = io.BytesIO()
    Image.new("RGB", (40, 30), (200, 100, 50)).save(buf, "JPEG")
    files = [("video", ("clip.mp4", b"fakevideo")),
             ("photos", ("dapur_1.jpg", buf.getvalue())), ("photos", ("IMG_0001.jpg", buf.getvalue()))]
    data = {"mode": "talking_head", "photo_labels": '["", "Kolam renang"]', "remove_stumbles": "true",
            "clean_audio": "false", "music_track": "none", "music_volume": "3"}
    r = signed_in.post("/api/jobs", data=data, files=files)
    assert r.status_code == 201, r.text
    job = jobs.get_job(r.json()["id"])
    opts = job["th_options"]
    assert [p["label"] for p in opts["broll"]] == ["Dapur", "Kolam renang"]
    assert opts["remove_stumbles"] and not opts["clean_audio"] and opts["music_volume"] == 1.0
    assert (jobs.job_dir(job["id"]) / opts["broll"][1]["input"]).exists()


def test_talking_head_rejects_unknown_music(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "talking_head", "music_track": "builtin:nope"},
                       files={"video": ("clip.mp4", b"x")})
    assert r.status_code == 400


def test_originals_are_removed_after_the_first_version(tmp_path, monkeypatch):
    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    for name in ("input_video.mp4", "input_broll_0.jpg", "proxy.mp4", "broll_0.jpg", "input_music.mp3"):
        (d / name).write_bytes(b"x")
    jobs.create_job(job_id, "T", "", "v.mp4", mode="talking_head", th_options={"broll": []})
    monkeypatch.setattr(jobs, "_process_mode", lambda jid: jobs._update(jid, status="done"))
    jobs._process(job_id)
    left = sorted(p.name for p in d.iterdir())
    # The talking-head footage stays for Edit cuts; the B-roll originals are no longer needed.
    assert "input_video.mp4" in left and "input_broll_0.jpg" not in left
    assert {"proxy.mp4", "broll_0.jpg", "input_music.mp3"} <= set(left)


def test_voiceover_original_is_removed_after_the_first_version(monkeypatch):
    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    (d / "input_audio.mp3").write_bytes(b"x")
    jobs.create_job(job_id, "T", "", "a.mp3")
    monkeypatch.setattr(jobs, "_process_mode", lambda jid: jobs._update(jid, status="done"))
    jobs._process(job_id)
    assert not (d / "input_audio.mp3").exists()


def test_failed_first_version_keeps_originals(monkeypatch):
    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    (d / "input_audio.mp3").write_bytes(b"x")
    jobs.create_job(job_id, "T", "", "a.mp3")

    def boom(jid):
        raise RuntimeError("render failed")
    monkeypatch.setattr(jobs, "_process_mode", boom)
    try:
        jobs._process(job_id)
    except RuntimeError:
        pass
    assert (d / "input_audio.mp3").exists()  # needed for "Retry"


def test_double_click_queues_one_revision(monkeypatch):
    job_id = jobs.new_job_id()
    jobs.job_dir(job_id).mkdir(parents=True)
    jobs.create_job(job_id, "T", "", "a.mp3")
    jobs._update(job_id, status="done")
    jobs.queue_revision(job_id, [], True, "a")
    try:
        jobs.queue_revision(job_id, [], True, "b")
        raise AssertionError("second revision was queued")
    except RuntimeError:
        pass



def test_new_jobs_use_the_built_in_theme(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "voiceover"}, files={"audio": ("a.mp3", b"ID3")})
    assert r.status_code == 201 and jobs.get_job(r.json()["id"])["template"] == "modern"


def test_talking_head_caption_style(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "talking_head"}, files={"video": ("v.mp4", b"x")})
    assert r.status_code == 201
    assert jobs.get_job(r.json()["id"])["th_options"]["caption_style"] == "word"  # new default
    r = signed_in.post("/api/jobs", data={"mode": "talking_head", "caption_style": "phrase"}, files={"video": ("v.mp4", b"x")})
    assert jobs.get_job(r.json()["id"])["th_options"]["caption_style"] == "phrase"
    r = signed_in.post("/api/jobs", data={"mode": "talking_head", "caption_style": "weird"}, files={"video": ("v.mp4", b"x")})
    assert jobs.get_job(r.json()["id"])["th_options"]["caption_style"] == "word"


def test_th_props_carry_caption_style():
    from app.services.render import build_th_props
    beats = [{"start": 0.0, "end": 2.0, "text": "hello"}]
    scenes = [{"type": "kinetic", "headline": "hello", "layout": "speaker"}]
    assert build_th_props("abc", beats, scenes, [], 2.0, "en", True, caption_style="word")["captionStyle"] == "word"
    assert build_th_props("abc", beats, scenes, [], 2.0, "en", True)["captionStyle"] == "phrase"
