from app.services import checks, face


def test_crop_follows_the_face_on_wide_footage():
    f = {"x": 0.8, "y": 0.4, "size": 0.3, "coverage": 0.9, "spread": 0.01}
    assert face.crop_x(f, 1920, 1080) == 0.8  # window centred on the face
    window = (9 / 16) * 1080 / 1920
    x = face.crop_x({**f, "x": 0.97}, 1920, 1080)
    assert abs(x - (1 - window / 2)) < 1e-3  # face near the edge: window stops at the edge
    assert face.crop_x(f, 1080, 1920) is None  # vertical footage: nothing to choose
    assert face.crop_x(None, 1920, 1080) is None


def test_face_y_in_output_frame():
    assert face.face_y_in_frame(None, 1920, 1080) == 0.36
    assert face.face_y_in_frame({"y": 0.4}, 1920, 1080) == 0.4
    # 3:4 portrait is wider than 9:16, so its full height stays.
    assert face.face_y_in_frame({"y": 0.3}, 1080, 1440) == 0.3


def test_check_report(monkeypatch, tmp_path):
    monkeypatch.setattr(checks.media, "loudness", lambda p: -14.2)
    plan = {"face": None, "photos": [{"label": "Dapur"}, {"label": "Kolam"}], "stumbles_removed": 4}
    scenes = [{"layout": "broll", "photo": 0}, {"layout": "speaker"}]
    words = [{"start": 0, "end": 1}, {"start": 3, "end": 4}]
    job = {"th_options": {"remove_stumbles": True}, "cut_silences": False}
    out = checks.run(tmp_path / "v.mp4", plan, scenes, words, 120, job)
    text = " | ".join(c["text"] for c in out)
    assert "-14 LUFS" in text and "No face" in text and "1 of 2 property photos" in text
    assert "Not shown: Kolam" in text and "Removed 4 words" in text and "1 pauses" in text and "120 s" in text
