import io
import json

from PIL import Image

from app.services import jobs, tour


def _png(w=64, h=48, color=(120, 140, 160)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (w, h), color).save(buf, "PNG")
    return buf.getvalue()


def test_clean_settings_defaults_and_limits():
    s = tour.clean_settings({"formats": ["horizontal", "vertical", "square"], "transition": "nope", "transition_seconds": 9,
                             "look": "warm", "music": "upload", "title": "  A   house  ", "music_volume": -3})
    assert s["formats"] == ["horizontal", "vertical"]
    assert s["transition"] == "crossfade" and s["transition_seconds"] == 1.5
    assert s["look"] == "warm" and s["title"] == "A house" and s["music_volume"] == 0.0
    assert s["music"] == "none"  # "upload" without an uploaded file
    assert tour.clean_settings({"music": "upload"}, has_music_upload=True)["music"] == "upload"
    assert tour.clean_settings({})["formats"] == ["vertical"]


def test_clean_shots_order_and_bounds():
    shots = tour.clean_shots([{"photo": 2, "move": "orbit_left", "duration": 99}, {"photo": 7}, {"photo": 0, "move": "x"}], 3)
    assert [s["photo"] for s in shots] == [2, 0]
    assert shots[0]["duration"] == 10.0 and shots[1]["move"] == "auto"
    assert len(tour.clean_shots([], 4)) == 4


def test_auto_moves_vary_and_fit_the_photo():
    photos = [{"width": 1600, "height": 1000}] * 6
    shots = tour.resolve_moves(tour.clean_shots([], 6), photos, 9 / 16)
    moves = [s["move"] for s in shots]
    assert moves[0] == "push_in" and moves[-1] == "pull_out"
    assert all(a != b for a, b in zip(moves, moves[1:]))
    assert len(set(moves)) >= 4  # varied, not the same two moves over and over
    square = tour.resolve_moves(tour.clean_shots([], 8), [{"width": 1000, "height": 1000}] * 8, 1.0)
    assert len(set(s["move"] for s in square[:5])) == 5
    # A very wide photo in a vertical frame travels sideways.
    assert moves[1] in ("pan_right", "pan_left", "orbit_right")
    # A fixed move is kept.
    fixed = tour.resolve_moves([{"photo": 0, "move": "tilt_down", "duration": 3, "intensity": 1}], photos, 9 / 16)
    assert fixed[0]["move"] == "tilt_down"


def test_timeline_overlaps_for_crossfade_only():
    shots = [{"photo": 0, "move": "push_in", "duration": 3.0, "intensity": 1}] * 3
    spans, total, trans = tour.timeline(shots, tour.clean_settings({"transition": "crossfade", "transition_seconds": 0.5}))
    assert trans == 15 and spans[1][0] == 90 - 15 and total == 3 * 90 - 2 * 15
    spans, total, _ = tour.timeline(shots, tour.clean_settings({"transition": "cut"}))
    assert spans[1][0] == 90 and total == 270


def test_build_props_both_formats():
    photos = [{"file": "photo_0.jpg", "depth": "depth_0.png", "width": 1200, "height": 800},
              {"file": "photo_1.jpg", "depth": None, "width": 800, "height": 1200}]
    settings = tour.clean_settings({"music": "builtin:warm-ambient", "title": "Villa", "motion": "depth"})
    shots = tour.clean_shots([], 2)
    v = tour.build_props(shots, photos, settings, "vertical", lambda n: f"http://x/{n}")
    h = tour.build_props(shots, photos, settings, "horizontal", lambda n: f"http://x/{n}")
    assert (v["width"], v["height"]) == (1080, 1920) and (h["width"], h["height"]) == (1920, 1080)
    assert v["composition"] == "PropertyTour" and v["shots"][0]["depthSrc"] == "http://x/depth_0.png"
    assert v["shots"][1]["depthSrc"] is None and v["music"]["src"] == "builtin:warm-ambient"


def test_create_tour_job(signed_in):
    opts = {"shots": [{"photo": 1, "move": "orbit_left", "duration": 4}, {"photo": 0, "move": "auto", "duration": 3}],
            "settings": {"formats": ["vertical", "horizontal"], "transition": "whip", "title": "Villa Asri"}}
    files = [("photos", ("a.png", _png(), "image/png")), ("photos", ("b.png", _png(color=(10, 20, 30)), "image/png"))]
    r = signed_in.post("/api/jobs", data={"mode": "property_tour", "title": "Villa", "tour_options": json.dumps(opts)}, files=files)
    assert r.status_code == 201, r.text
    job = r.json()
    assert job["mode"] == "property_tour" and job["photos"] == 2 and job["status"] == "queued"
    ti = job["tour_input"]
    assert ti["settings"]["formats"] == ["vertical", "horizontal"] and ti["shots"][0]["photo"] == 1
    assert (jobs.job_dir(job["id"]) / "input_photo_1.png").exists()
    # Not rendered yet: the editor is not available.
    assert signed_in.get(f"/api/jobs/{job['id']}/tour").status_code == 409


def test_create_tour_rejects_bad_files(signed_in):
    r = signed_in.post("/api/jobs", data={"mode": "property_tour"}, files=[("photos", ("a.gif", b"GIF89a", "image/gif"))])
    assert r.status_code == 400
    r = signed_in.post("/api/jobs", data={"mode": "property_tour"}, files=[("photos", ("a.jpg", b"not an image", "image/jpeg"))])
    assert r.status_code == 400 and "readable" in r.json()["detail"]
    r = signed_in.post("/api/jobs", data={"mode": "property_tour"})
    assert r.status_code == 400


def test_prepare_photo_applies_exif_rotation(tmp_path):
    src = tmp_path / "rotated.jpg"
    im = Image.new("RGB", (80, 40), (200, 10, 10))
    exif = im.getexif()
    exif[0x0112] = 6  # rotate 90° when displayed
    im.save(src, exif=exif)
    assert tour.prepare_photo(src, tmp_path / "out.jpg") == (40, 80)


def test_tour_options_endpoint(signed_in):
    r = signed_in.get("/api/tour/options")
    assert r.status_code == 200
    body = r.json()
    assert "orbit_left" in body["moves"] and "warm-ambient" in body["music"]


def test_reel_style_is_kept_and_unknown_styles_fall_back():
    assert tour.clean_settings({"style": "reel"})["style"] == "reel"
    assert tour.clean_settings({"style": "nope"})["style"] == "classic"
    assert tour.clean_settings({})["style"] == "classic"


def test_reel_auto_moves_fly_in_first_and_never_repeat():
    photos = [{"file": f"p{i}.jpg", "width": 1600, "height": 1200} for i in range(6)]
    shots = [{"photo": i, "move": "auto", "duration": 1.8, "intensity": 1.3} for i in range(6)]
    moves = [s["move"] for s in tour.resolve_moves(shots, photos, 9 / 16, "reel")]
    assert moves[0] == "fly_in" and moves[-1] == "spin_out"
    assert all(a != b for a, b in zip(moves, moves[1:]))
    props = tour.build_props(shots, photos, tour.clean_settings({"style": "reel", "transition": "cut"}), "vertical", lambda n: n)
    assert props["style"] == "reel"


def test_real_photo_motion_is_the_default_and_never_uses_depth():
    s = tour.clean_settings({})
    assert s["motion"] == "photo" and s["transition"] == "crossfade" and s["transition_seconds"] == 0.6
    assert tour.clean_settings({"motion": "nope"})["motion"] == "photo"
    assert tour.clean_settings({"motion": "depth", "depth_strength": 7})["depth_strength"] == 1.0
    photos = [{"file": "photo_0.jpg", "depth": "depth_0.png", "width": 1200, "height": 800}]
    props = tour.build_props(tour.clean_shots([], 1), photos, s, "horizontal", lambda n: f"http://x/{n}")
    assert props["motion"] == "photo" and props["depthStrength"] == 0
    assert props["shots"][0]["depthSrc"] is None  # the photo is never warped
    depth = tour.build_props(tour.clean_shots([], 1), photos, tour.clean_settings({"motion": "depth", "depth_strength": 0.4}),
                             "horizontal", lambda n: f"http://x/{n}")
    assert depth["shots"][0]["depthSrc"] == "http://x/depth_0.png" and depth["depthStrength"] == 0.4


def test_walk_transition_overlaps_shots():
    shots = [{"photo": 0, "move": "push_in", "duration": 3.0, "intensity": 1}] * 2
    spans, total, trans = tour.timeline(shots, tour.clean_settings({"transition": "walk", "transition_seconds": 0.8}))
    assert trans == 24 and spans[1][0] == 90 - 24 and total == 180 - 24


def test_real_photo_auto_moves_walk_forward_without_repeats():
    photos = [{"width": 1200, "height": 1000}] * 8
    moves = [s["move"] for s in tour.resolve_moves(tour.clean_shots([], 8), photos, 1.2, "classic", "photo")]
    assert moves[0] == "push_in" and moves[-1] == "pull_out"
    assert all(a != b for a, b in zip(moves, moves[1:]))
    assert moves.count("push_in") >= 3  # mostly walking into rooms
    assert not {"orbit_left", "orbit_right", "crane_up", "spin_in", "spin_out", "fly_in"} & set(moves)


def test_old_tours_keep_their_3d_look_when_edited(signed_in, monkeypatch):
    job = {"mode": "property_tour", "current_version": 1}
    monkeypatch.setattr("app.routes.jobs._job_or_404", lambda job_id: job)
    monkeypatch.setattr(jobs, "tour_data", lambda job_id: {
        "photos": [{"file": "photo_0.jpg", "width": 10, "height": 10}], "shots": [], "resolved": [],
        "settings": {"style": "classic", "transition": "crossfade"}})
    settings = signed_in.get("/api/jobs/x/tour").json()["settings"]
    assert settings["motion"] == "depth" and settings["depth_strength"] == 1.0
