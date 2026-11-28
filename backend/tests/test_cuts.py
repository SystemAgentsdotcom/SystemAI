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
