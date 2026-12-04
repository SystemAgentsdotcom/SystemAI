"""Animation energy (calm / dynamic / hype) and the per-scene effect choices."""
from app.services import jobs, planner, presets
from app.services.render import build_props

BEAT = {"start": 0.0, "end": 4.0, "text": "Prices went up a lot this year"}


def _scene(raw, energy="dynamic", strict=True):
    return planner._validate(dict({"type": "kinetic", "headline": "Prices went up"}, **raw), BEAT, [], 1, 3, [],
                             strict=strict, energy=energy)


def test_planner_keeps_allowed_effects():
    s = _scene({"motion": "whip", "text_fx": "slam"}, "hype")
    assert (s["motion"], s["text_fx"]) == ("whip", "slam")


def test_calm_energy_never_gets_hard_effects():
    s = _scene({"motion": "glitch", "text_fx": "slam"}, "calm")
    calm_motions, calm_text = planner.ENERGY_FX["calm"]
    assert s["motion"] in calm_motions and s["text_fx"] in calm_text


def test_user_edits_may_use_any_effect():
    s = _scene({"motion": "glitch", "text_fx": "slam"}, "calm", strict=False)
    assert (s["motion"], s["text_fx"]) == ("glitch", "slam")


def test_missing_or_unknown_effects_get_a_default():
    s = _scene({"motion": "spin", "text_fx": None})
    assert s["motion"] in planner.MOTIONS and s["text_fx"] in planner.TEXT_FX


def test_job_energy_is_stored_and_validated(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "voiceover", "energy": "hype"}, files={"audio": ("a.mp3", b"ID3")})
    assert r.status_code == 201 and r.json()["energy"] == "hype"
    r = signed_in.post("/api/jobs", data={"mode": "voiceover", "energy": "wild"}, files={"audio": ("a.mp3", b"ID3")})
    assert r.json()["energy"] == presets.DEFAULT_ENERGY


def test_energies_are_offered_to_the_website(signed_in):
    ids = [e["id"] for e in signed_in.get("/api/presets").json()["energies"]]
    assert ids == ["calm", "dynamic", "hype"]


def test_energy_reaches_the_renderer():
    props = build_props("j", [{"start": 0, "end": 2, "text": "Hi"}], [{"type": "hook", "headline": "Hi", "sub": "", "emphasis": "",
                         "value": None, "prefix": "", "suffix": "", "items": [], "icon": "star"}], [], 2.0, "en", True,
                        "modern", "hype")
    assert props["energy"] == "hype"


def test_one_click_energy_change(monkeypatch):
    job_id = jobs.new_job_id()
    jobs.job_dir(job_id).mkdir(parents=True)
    jobs.create_job(job_id, "T", "", "a.mp3", energy="calm")
    jobs._update(job_id, status="done")
    queued = []
    monkeypatch.setattr(jobs._queue, "put", lambda item: queued.append(item))
    jobs.queue_revision(job_id, [], True, "Energy: Hype", energy="hype")
    assert queued[0][2]["energy"] == "hype"
    jobs._update(job_id, status="done")
    jobs.queue_revision(job_id, [], True, "Edit")      # no energy given: keeps the job's
    assert queued[1][2]["energy"] == "calm"
