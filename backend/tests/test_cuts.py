from app.services import cuts


def _words(spec: str, start: float = 0.0, step: float = 0.3, gap_after: dict | None = None) -> list[dict]:
    """'a b c' → words 0.25 s long, `step` apart; gap_after={index: extra seconds}."""
    out, t = [], start
    for i, text in enumerate(spec.split()):
        out.append({"text": text, "start": round(t, 3), "end": round(t + 0.25, 3)})
        t += step + (gap_after or {}).get(i, 0)
    return out


def _texts(words, drop):
    return " ".join(w["text"] for i, w in enumerate(words) if i not in drop)


def test_retake_keeps_last_take():
    w = _words("Rumah ini, rumah ini punya tiga kamar tidur.")
    assert _texts(w, cuts.find_stumbles(w)) == "rumah ini punya tiga kamar tidur."


def test_chain_of_retakes():
    w = _words("Harganya cuma, harganya cuma, harganya cuma dua miliar.", gap_after={1: 0.5, 3: 0.5})
    assert _texts(w, cuts.find_stumbles(w)) == "harganya cuma dua miliar."


def test_stutter_and_fillers():
    w = _words("Ini ini rumah em yang bagus")
    assert _texts(w, cuts.find_stumbles(w)) == "ini rumah yang bagus"


def test_normal_speech_is_untouched():
    w = _words("Rumah ini punya tiga kamar. Kamar utama ada di lantai dua. Dapurnya luas sekali.")
    assert cuts.find_stumbles(w) == set()


def test_removed_words_are_cut_even_without_pause_removal():
    w = _words("Rumah ini, rumah ini punya kolam.")
    keep, kept, n = cuts.cut_plan(w, 3.0, silences=False, stumbles=True)
    assert n == 2 and kept[0]["text"] == "rumah"
    # The first take (0.0–0.55 s) is gone, the rest stays.
    assert keep[0][0] >= 0.55 and keep[-1][1] == 3.0


def test_pause_removal_does_not_bridge_a_removed_word():
    w = _words("Ini ini rumah bagus")
    keep, kept, n = cuts.cut_plan(w, 1.4, silences=True, stumbles=True)
    assert n == 1
    assert all(not (a < 0.1 < b) for a, b in keep)  # the first "Ini" (0.0–0.25 s) is not kept


def test_nothing_to_do():
    w = _words("Rumah ini bagus")
    assert cuts.cut_plan(w, 0.9, silences=False, stumbles=True) == (None, w, 0)


# --- pauses found in the sound (Whisper often stretches a word over the pause after it) ---

def _absorbed_words():
    # "one two three" then a 2 s pause hidden inside "three", then "four five"
    return [
        {"text": "one", "start": 0.0, "end": 0.4},
        {"text": "two", "start": 0.5, "end": 0.9},
        {"text": "three.", "start": 1.0, "end": 3.45},   # really ends at 1.4
        {"text": "four", "start": 3.5, "end": 3.9},
        {"text": "five", "start": 4.0, "end": 4.4},
    ]


def test_hidden_pause_is_cut_with_sound():
    words = _absorbed_words()
    without, _, _ = cuts.cut_plan(words, 4.6, True, False)
    assert without is None  # word timings alone see no pause
    keep, _, _ = cuts.cut_plan(words, 4.6, True, False, [(1.4, 3.5)])
    kept = sum(b - a for a, b in keep)
    assert 4.6 - kept > 1.5
    assert any(a <= 1.0 and b >= 1.3 for a, b in keep)   # "three" itself stays
    assert any(a <= 3.5 < b for a, b in keep)            # "four" stays


def test_quiet_word_start_is_never_cut():
    words = _absorbed_words()
    # the sound analysis wrongly calls the soft word "four" quiet too
    keep, _, _ = cuts.cut_plan(words, 4.6, True, False, [(1.4, 3.8)])
    assert any(a <= 3.5 and b >= 3.8 for a, b in keep)


def test_sound_pauses_ignored_when_pause_removal_is_off():
    words = _absorbed_words()
    keep, _, _ = cuts.cut_plan(words, 4.6, False, False, [(1.4, 3.5)])
    assert keep is None


def test_tight_pacing_and_jump_points():
    words = [{"text": "Hi", "start": 0.0, "end": 0.4}, {"text": "there.", "start": 0.5, "end": 0.9},
             {"text": "Big", "start": 2.0, "end": 2.3}, {"text": "news", "start": 2.35, "end": 2.8},
             {"text": "today.", "start": 3.6, "end": 4.0}]
    keep = cuts.keep_intervals(words, 4.5)
    # The 1.1 s pause and the 0.8 s pause are cut; the short gaps inside phrases stay.
    assert keep and len(keep) == 3
    assert sum(b - a for a, b in keep) < 3.0
    points = cuts.jump_points(keep)
    assert len(points) == 2 and all(p2 - p1 >= cuts.MIN_SHOT for p1, p2 in zip(points, points[1:]))
    assert cuts.jump_points(None) == [] and cuts.jump_points([(0, 5)]) == []
