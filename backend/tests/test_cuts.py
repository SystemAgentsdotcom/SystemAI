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


# --- English stumbles ---

def test_one_letter_stutter():
    w = _words("I I think it's great.")
    assert _texts(w, cuts.find_stumbles(w)) == "I think it's great."


def test_broken_off_words():
    w = _words("th- the house has a bea- beautiful kitchen.")
    assert _texts(w, cuts.find_stumbles(w)) == "the house has a beautiful kitchen."


def test_hyphen_inside_normal_speech_is_kept():
    w = _words("It's a well- known area. Two- or three-bedroom homes.")
    assert cuts.find_stumbles(w) == set()


def test_retake_after_a_long_pause():
    w = _words("We have a pool, we have a pool and a garden.", gap_after={3: 4.0})
    assert _texts(w, cuts.find_stumbles(w)) == "we have a pool and a garden."


def test_retake_window_has_a_limit():
    w = _words("We have a pool, we have a pool and a garden.", gap_after={3: cuts.RETAKE_GAP + 1})
    assert cuts.find_stumbles(w) == set()


def test_extra_drop_is_cut():
    w = _words("Hi everyone. You know, so yeah. This house is great.")
    keep, kept, n = cuts.cut_plan(w, 3.5, silences=False, stumbles=True, extra_drop={2, 3, 4, 5})
    assert n == 4 and " ".join(x["text"] for x in kept) == "Hi everyone. This house is great."


def test_pauses_found_in_a_noisy_recording(tmp_path):
    """Speech only ~8 dB above the room noise (air conditioning): the pause is still found."""
    import wave

    import numpy as np

    from app.services import media

    rate = 16000
    rng = np.random.default_rng(0)
    noise = rng.normal(0, 0.02, rate * 4)
    loud = np.zeros(rate * 4)
    loud[: rate] = 1
    loud[rate * 3:] = 1                      # talking 0–1 s and 3–4 s, a 2 s pause between
    signal = noise * (1 + 1.6 * loud)        # ~8 dB louder while talking
    path = tmp_path / "noisy.wav"
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes((np.clip(signal, -1, 1) * 32767).astype(np.int16).tobytes())
    quiet = media.find_silences(path)
    assert any(a <= 1.2 and b >= 2.8 for a, b in quiet)


def test_retake_with_a_lead_in_word():
    w = _words("So the price is, the price is only four hundred thousand.")
    assert _texts(w, cuts.find_stumbles(w)) == "the price is only four hundred thousand."


def test_lead_in_alone_is_not_a_retake():
    w = _words("So we bought it. We love it.")
    assert cuts.find_stumbles(w) == set()


def test_sounds_without_words_are_found():
    words = [{"text": "Hi", "start": 0.2, "end": 0.5}, {"text": "there.", "start": 0.55, "end": 0.9},
             {"text": "So", "start": 3.0, "end": 3.2}]
    # 0.9–3.0 has no words: quiet 0.9–1.3 and 2.4–3.0, so 1.3–2.4 is a sound (an "ehh" Whisper skipped).
    sounds = cuts.untranscribed_sounds(words, [(0.9, 1.3), (2.4, 3.0), (3.2, 4.0)], 4.0)
    assert sounds == [{"start": 1.3, "end": 2.4}]
    assert cuts.untranscribed_sounds(words, [], 4.0) == []   # no quiet map: don't guess


def test_marked_sounds_are_cut_without_pause_removal():
    words = [{"text": "Hi", "start": 0.2, "end": 0.5}, {"text": "So", "start": 3.0, "end": 3.2}]
    keep, _, n = cuts.cut_plan(words, 3.5, silences=False, stumbles=False, extra_spans=[{"start": 1.3, "end": 2.4}])
    assert n == 0 and sum(b - a for a, b in keep) < 3.5 - 1.0
    assert all(not (a < 1.8 < b) for a, b in keep)
