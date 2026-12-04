"""Edit cuts: the original talking-head footage is cut again with the user's choice of words."""
import json
import shutil
import subprocess

import pytest

from app.services import jobs, media

WORDS = [  # "Hi everyone. Um, this this house is great." with a long pause after "everyone."
    {"text": "Hi", "start": 0.2, "end": 0.5}, {"text": "everyone.", "start": 0.55, "end": 1.0},
    {"text": "Um,", "start": 2.2, "end": 2.5}, {"text": "this", "start": 2.6, "end": 2.8},
    {"text": "this", "start": 2.9, "end": 3.1}, {"text": "house", "start": 3.15, "end": 3.5},
    {"text": "is", "start": 3.55, "end": 3.7}, {"text": "great.", "start": 3.75, "end": 4.2},
]


def _job_with_cuts(video: bool = True) -> str:
    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    jobs.create_job(job_id, "T", "", "v.mp4", mode="talking_head", th_options={"broll": [], "remove_stumbles": True})
    (d / "cuts.json").write_text(json.dumps({"words": WORDS, "suggested": [2, 3], "removed": [2, 3], "quiet": [],
                                             "duration": 4.5, "width": 1080, "height": 1920, "face": None}))
    if video:
        (d / "input_video.mp4").write_bytes(b"x")
    jobs._update(job_id, status="done")
    return job_id


def test_cuts_are_offered_for_editing(signed_in):
    job_id = _job_with_cuts()
    data = signed_in.get(f"/api/jobs/{job_id}/cuts").json()
    assert data["can_edit"] and data["removed"] == [2, 3] and len(data["words"]) == len(WORDS)
    assert data["video_url"] == f"/media/{job_id}/input_video.mp4"


def test_older_videos_cannot_edit_cuts(signed_in):
    job_id = jobs.new_job_id()
    jobs.job_dir(job_id).mkdir(parents=True)
    jobs.create_job(job_id, "T", "", "v.mp4", mode="talking_head", th_options={"broll": []})
    assert signed_in.get(f"/api/jobs/{job_id}/cuts").status_code == 409


def test_new_cuts_queue_a_recut(signed_in, monkeypatch):
    job_id = _job_with_cuts()
    queued = []
    monkeypatch.setattr(jobs._queue, "put", lambda item: queued.append(item))
    r = signed_in.post(f"/api/jobs/{job_id}/cuts", json={"removed": [2, 4, 4, 99, -1]})
    assert r.status_code == 202
    assert queued[0][2] == {"recut": [2, 4], "recut_sounds": [], "note": "Edited cuts"}


def test_cutting_everything_or_without_the_original_is_refused(signed_in):
    job_id = _job_with_cuts()
    assert signed_in.post(f"/api/jobs/{job_id}/cuts", json={"removed": list(range(len(WORDS)))}).status_code == 400
    gone = _job_with_cuts(video=False)
    assert signed_in.get(f"/api/jobs/{gone}/cuts").json()["can_edit"] is False
    assert signed_in.post(f"/api/jobs/{gone}/cuts", json={"removed": [2]}).status_code == 409


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_recut_rebuilds_the_footage(monkeypatch):
    job_id = _job_with_cuts()
    d = jobs.job_dir(job_id)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x568:r=30:d=4.5",
                    "-f", "lavfi", "-i", "sine=f=300:d=4.5", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac",
                    "-shortest", str(d / "input_video.mp4")], check=True)
    rendered = {}
    monkeypatch.setattr(jobs, "_render_version", lambda jid, scenes, *a, **k: rendered.update(scenes=scenes, note=a[2]))
    step = lambda *a, **k: None  # noqa: E731

    jobs._cut_plan_render(job_id, [2, 3], "Edited cuts", step, pdf_data=None, photos=[])
    kept = [w["text"] for w in json.loads((d / "transcript.json").read_text())]
    assert kept == ["Hi", "everyone.", "this", "house", "is", "great."]
    short = media.audio_duration(d / "proxy.mp4")
    assert short < 3.6  # the 1.2 s pause and the removed words are gone
    assert rendered["note"] == "Edited cuts" and rendered["scenes"]
    assert json.loads((d / "cuts.json").read_text())["removed"] == [2, 3]

    # Put a word back: the video gets longer again, the transcript has it.
    jobs._cut_plan_render(job_id, [3], "Edited cuts", step, pdf_data=None, photos=[])
    kept = [w["text"] for w in json.loads((d / "transcript.json").read_text())]
    assert kept[2] == "Um," and media.audio_duration(d / "proxy.mp4") > short


@pytest.mark.skipif(not shutil.which("ffmpeg"), reason="needs ffmpeg")
def test_cuts_fade_the_audio_so_there_is_no_click(tmp_path):
    import wave

    import numpy as np

    src = tmp_path / "in.mp4"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x568:r=30:d=6",
                    "-f", "lavfi", "-i", "sine=f=440:d=6", "-c:v", "libx264", "-preset", "ultrafast", "-c:a", "aac",
                    "-shortest", str(src)], check=True)
    keep = [(0.5, 1.733), (2.911, 4.2)]  # cuts that land mid-waveform
    out = tmp_path / "proxy.mp4"
    media.make_proxy(src, out, keep, lambda f: None)
    wav = tmp_path / "a.wav"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(out), "-ac", "1", "-ar", "48000", str(wav)], check=True)
    with wave.open(str(wav)) as w:
        a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(float)
    join = int((keep[0][1] - keep[0][0]) * 48000)
    around = np.sqrt(np.mean(a[join - 96: join + 96] ** 2))   # ±2 ms around the join
    overall = np.sqrt(np.mean(a[join - 9600: join - 4800] ** 2))
    assert around < 0.3 * overall                               # faded down: no click
    assert abs(len(a) / 48000 - sum(b - x for x, b in keep)) < 0.1
    assert abs(media.audio_duration(out) - media.probe_video(out)["duration"]) < 0.15
