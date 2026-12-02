"""Free cloud AI layer, looks / video types / one-click changes, and script → voice jobs."""
import io
import json
import urllib.error
from pathlib import Path

import pytest

from app.routes import jobs as routes
from app.services import jobs, llm, planner, presets, tour, tts
from app.services.render import build_props, build_th_props


# ---------- AI layer

def test_parse_json_tolerates_fences_and_chatter():
    assert llm.parse_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert llm.parse_json('Sure! Here it is: {"scenes": []} Hope that helps') == {"scenes": []}
    with pytest.raises(ValueError):
        llm.parse_json("[1, 2]")


def _use_cloud(monkeypatch, provider="gemini"):
    monkeypatch.setattr(llm, "AI_PROVIDER", provider)
    monkeypatch.setattr(llm, "AI_API_KEY", "test-key")
    monkeypatch.setattr(llm, "AI_MODEL", "")
    monkeypatch.setattr(llm, "AI_BASE_URL", "")


def test_cloud_provider_defaults(monkeypatch):
    _use_cloud(monkeypatch, "gemini")
    c = llm._cloud()
    assert c["base_url"].startswith("https://generativelanguage.googleapis.com") and c["model"] == "gemini-flash-latest"
    _use_cloud(monkeypatch, "groq")
    assert llm._cloud()["base_url"] == "https://api.groq.com/openai/v1"
    monkeypatch.setattr(llm, "AI_API_KEY", "")
    assert llm._cloud() is None


def test_cloud_answer_is_used(monkeypatch):
    _use_cloud(monkeypatch)
    sent = {}

    def fake_post(url, key, payload, timeout):
        sent.update(url=url, key=key, payload=payload)
        return {"choices": [{"message": {"content": '{"scenes": [{"beat": 1, "type": "hook", "headline": "Hi"}]}'}}]}

    monkeypatch.setattr(llm, "_post", fake_post)
    answer, model = llm.call_json("plan this", {"type": "object"})
    assert answer["scenes"][0]["type"] == "hook"
    assert model == "gemini:gemini-flash-latest"
    assert sent["url"].endswith("/chat/completions") and sent["key"] == "test-key"
    assert sent["payload"]["messages"][0]["role"] == "system"


def test_cloud_drops_json_mode_when_unsupported(monkeypatch):
    _use_cloud(monkeypatch, "openrouter")
    calls = []

    def fake_post(url, key, payload, timeout):
        calls.append(dict(payload))
        if "response_format" in payload:
            raise urllib.error.HTTPError(url, 400, "bad", {}, io.BytesIO(b"response_format not supported"))
        return {"choices": [{"message": {"content": '{"ok": true}'}}]}

    monkeypatch.setattr(llm, "_post", fake_post)
    assert llm.call_cloud("x", {}) == {"ok": True}
    assert len(calls) == 2 and "response_format" not in calls[1]


def test_cloud_failure_falls_back_to_rules(monkeypatch):
    _use_cloud(monkeypatch)

    def boom(*a, **k):
        raise urllib.error.HTTPError("u", 401, "no", {}, io.BytesIO(b"bad key"))

    monkeypatch.setattr(llm, "_post", boom)
    monkeypatch.setattr(llm, "ollama_available", lambda *a: False)
    beats = [{"start": 0, "end": 5, "text": "Prices rose 12% this year"}, {"start": 5, "end": 10, "text": "Call us today"}]
    scenes, name = planner.plan_scenes(beats, None, "en", presets.use("promo")["brief"])
    assert name == "rules" and len(scenes) == 2 and scenes[0]["type"] == "hook"


def test_video_type_brief_reaches_the_prompt(monkeypatch):
    seen = {}

    def fake(prompt, schema, temperature=0.5, images=None):
        seen["prompt"] = prompt
        return {"scenes": []}, "test"

    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "call_json", fake)
    beats = [{"start": 0, "end": 5, "text": "Three tips for buyers"}]
    planner.plan_scenes(beats, None, "en", presets.use("tips")["brief"])
    assert "VIDEO TYPE: This is an EDUCATIONAL" in seen["prompt"]
    planner.plan_talking_head(beats, None, "en", "")
    assert "VIDEO TYPE" not in seen["prompt"]


# ---------- presets & website options

def test_presets_endpoint(signed_in):
    data = signed_in.get("/api/presets").json()
    assert {s["id"] for s in data["styles"]} == {"modern", "bold", "minimal", "luxury", "fresh"}
    assert all("brief" not in u for u in data["uses"]) and data["uses"][0]["id"] == "auto"
    assert all("instruction" not in a for a in data["quick_actions"])
    assert any(v["id"] == tts.DEFAULT_VOICE for v in data["voices"])


def test_presets_match_renderer_themes():
    text = (Path(__file__).resolve().parents[2] / "renderer" / "src" / "themes.ts").read_text(encoding="utf-8")
    for sid in presets.STYLE_IDS:
        assert f"  {sid}: {{" in text, sid
    for u in presets.USES:
        assert u["style"] in presets.STYLE_IDS
        assert u["music"] is None or u["music"] in tour.music_tracks()


def test_job_keeps_style_and_video_type(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "voiceover", "template": "luxury", "use_case": "promo"},
                       files={"audio": ("voice.mp3", b"ID3fake")})
    assert r.status_code == 201
    job = r.json()
    assert job["template"] == "luxury" and job["use_case"] == "promo"
    r = signed_in.post("/api/jobs", data={"mode": "voiceover", "template": "nope", "use_case": "nope"},
                       files={"audio": ("voice.mp3", b"ID3fake")})
    assert r.json()["template"] == "modern" and r.json()["use_case"] == "auto"


def test_style_reaches_render_props():
    beats = [{"start": 0.0, "end": 2.0, "text": "hello"}]
    scenes = [{"type": "kinetic", "headline": "hello"}]
    assert build_props("abc", beats, scenes, [], 2.0, "en", True, "fresh")["template"] == "fresh"
    assert build_props("abc", beats, scenes, [], 2.0, "en", True, "bad")["template"] == "modern"
    assert build_th_props("abc", beats, scenes, [], 2.0, "en", True, template="luxury")["template"] == "luxury"


# ---------- script → voice

def test_script_job(signed_in):
    script = "Austin home prices fell twelve percent this year. Here is what that means for first-time buyers."
    r = signed_in.post("/api/jobs", data={"mode": "voiceover", "script": script, "voice": "bm_george", "use_case": "numbers"})
    assert r.status_code == 201, r.text
    job = r.json()
    assert job["tts_options"] == {"voice": "bm_george", "speed": "normal"}
    assert (jobs.job_dir(job["id"]) / "script.txt").read_text(encoding="utf-8") == script
    assert job["title"].startswith("Austin home prices")
    r = signed_in.post("/api/jobs", data={"mode": "voiceover", "script": "Too short"})
    assert r.status_code == 400


def test_script_cleaning_and_chunks():
    assert tts.clean_script("**Hello** [music] there (pause)") == "Hello there"
    parts = tts.chunks("One. " * 200)
    assert all(len(p) <= 350 for p in parts) and "".join(parts).count("One") == 200


# ---------- one-click changes

def _finished_job(mode="voiceover"):
    job_id = jobs.new_job_id()
    d = jobs.job_dir(job_id)
    d.mkdir(parents=True)
    jobs.create_job(job_id, "Clip", "", "a.mp3", mode=mode)
    beats = [{"start": 0, "end": 4, "text": "Hello there"}, {"start": 4, "end": 8, "text": "Bye now"}]
    scenes = [{"type": "hook", "headline": "Hello"}, {"type": "outro", "headline": "Bye"}]
    (d / "plan.json").write_text(json.dumps({"beats": beats, "scenes": scenes}), encoding="utf-8")
    (d / "scenes_v1.json").write_text(json.dumps({"scenes": scenes, "template": "modern", "captions": True}), encoding="utf-8")
    jobs._update(job_id, status="done", current_version=1, versions=[{"number": 1}])
    return job_id


def test_quick_action_starts_a_labelled_revision(signed_in, monkeypatch):
    job_id = _finished_job()
    monkeypatch.setattr(routes.threading, "Thread", lambda target, args, daemon: type("T", (), {"start": lambda self: None})())
    r = signed_in.post(f"/api/jobs/{job_id}/revise", json={"action": "punchier"})
    assert r.status_code == 202 and r.json()["label"] == "Shorter, punchier text"
    with routes._proposal_lock:
        routes._set_proposal(job_id, None)
    r = signed_in.post(f"/api/jobs/{job_id}/revise", json={"action": "scene", "scene": 2})
    assert r.status_code == 202 and "scene 2" in r.json()["instruction"]
    with routes._proposal_lock:
        routes._set_proposal(job_id, None)
    assert signed_in.post(f"/api/jobs/{job_id}/revise", json={"action": "more_speaker"}).status_code == 400  # talking-head only
    assert signed_in.post(f"/api/jobs/{job_id}/revise", json={"action": "nope"}).status_code == 400


def test_one_click_style_change_queues_a_render(signed_in, monkeypatch):
    job_id = _finished_job()
    queued = {}
    monkeypatch.setattr(jobs._queue, "put", lambda item: queued.update(item=item))
    r = signed_in.post(f"/api/jobs/{job_id}/versions", json={"template": "bold"})
    assert r.status_code == 202, r.text
    kind, _, payload = queued["item"]
    assert kind == "render" and payload["template"] == "bold" and payload["note"] == "Style: Bold"
    assert payload["scenes"][0]["headline"] == "Hello"
    jobs._update(job_id, status="done")
    assert signed_in.post(f"/api/jobs/{job_id}/versions", json={"template": "nope"}).status_code == 400
    r = signed_in.post(f"/api/jobs/{job_id}/versions", json={"captions": False})
    assert r.status_code == 202 and queued["item"][2]["captions"] is False and queued["item"][2]["note"] == "Subtitles off"


def test_busy_model_hands_over_to_a_backup(monkeypatch):
    _use_cloud(monkeypatch, "gemini")
    monkeypatch.setattr(llm.time, "sleep", lambda s: None)
    monkeypatch.setenv("GROQ_API_KEY", "groq-key")
    tried = []

    def fake_post(url, key, payload, timeout):
        tried.append(payload["model"])
        if payload["model"] == "gemini-flash-latest":
            raise urllib.error.HTTPError(url, 503, "busy", {}, io.BytesIO(b"high demand"))
        return {"choices": [{"message": {"content": '{"ok": 1}'}}]}

    monkeypatch.setattr(llm, "_post", fake_post)
    answer, model = llm.call_json("x", {})
    assert answer == {"ok": 1} and model == "gemini:gemini-flash-lite-latest"
    assert tried == ["gemini-flash-latest"] * 3 + ["gemini-flash-lite-latest"]
    labels = [t["label"] for t in llm._targets()]
    assert labels[0] == "gemini:gemini-flash-latest" and labels[-1] == "groq:openai/gpt-oss-120b"
