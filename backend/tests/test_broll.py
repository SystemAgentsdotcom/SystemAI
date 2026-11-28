from app.services import broll


def _beats(texts, length=3.0):
    return [{"start": i * length, "end": (i + 1) * length, "text": t} for i, t in enumerate(texts)]


def _scenes(n, layout="speaker"):
    return [{"layout": layout, "accents": [{"kind": "icon"}]} for _ in range(n)]


PHOTOS = [{"label": "Dapur", "width": 1600, "height": 1067}, {"label": "Kolam renang", "width": 1600, "height": 1067},
          {"label": "Master bedroom", "width": 1600, "height": 1067}, {"label": "", "width": 1200, "height": 1600}]


def test_labels_from_file_names():
    assert broll.label_from_filename("kitchen_02.jpg") == "Kitchen"
    assert broll.label_from_filename("IMG_1234.JPG") == ""
    assert broll.label_from_filename("kolam-renang.webp") == "Kolam renang"


def test_room_tags_in_both_languages():
    assert broll.tags_of("Kamar mandinya pakai bathtub") == {"bathroom"}
    assert broll.tags_of("ada kamar mandi di dalam kamar tidur") == {"bathroom", "bedroom"}
    assert broll.tags_of("The kitchen has an island") == {"kitchen"}


def test_named_rooms_get_their_photo():
    beats = _beats(["Halo semua, hari ini kita lihat rumah ini", "Masuk ke dapur, ada kitchen island besar",
                    "Lalu kamar tidur utama di lantai dua", "Kamar utamanya luas", "Di belakang ada kolam renang pribadi",
                    "Harganya sangat menarik", "Cicilan bisa diatur", "Hubungi saya untuk jadwal survei"])
    out = broll.assign(_scenes(8), beats, PHOTOS)
    by_beat = {i: s.get("photo") for i, s in enumerate(out) if s["layout"] == "broll"}
    assert out[0]["layout"] == "speaker"  # the hook stays on the speaker
    assert by_beat[1] == 0 and by_beat[2] == 2 and by_beat[4] == 1
    assert all(s["accents"] == [] for s in out if s["layout"] == "broll")


def test_budget_and_graphics_are_respected():
    beats = _beats(["intro"] + ["dapur dapur"] * 9)
    scenes = _scenes(10)
    scenes[3]["layout"] = "split"
    out = broll.assign(scenes, beats, PHOTOS)
    assert out[3]["layout"] == "split"
    assert sum(1 for s in out if s["layout"] == "broll") * 3.0 <= 0.45 * 30
    # Never three B-roll beats in a row.
    layouts = [s["layout"] for s in out]
    assert "broll,broll,broll" not in ",".join(layouts)


def test_unnamed_photos_still_appear():
    beats = _beats(["intro", "rumah ini sangat nyaman", "lokasinya strategis", "harga terjangkau", "cocok untuk keluarga",
                    "segera hubungi"])
    out = broll.assign(_scenes(6), beats, [PHOTOS[3]])
    assert any(s.get("photo") == 0 for s in out)


def test_no_photos_no_change():
    scenes = _scenes(3)
    assert broll.assign(scenes, _beats(["a", "b", "c"]), []) == scenes
