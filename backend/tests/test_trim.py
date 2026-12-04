from app.services import cuts, llm, trim
from tests.test_cuts import _words

SPEECH = "Hi everyone. Today I'm showing you this house. You know, so yeah. It has three bedrooms. Thanks for watching!"


def _phrases(w):
    return [p for p in cuts._phrases(w)]


def test_no_cloud_key_means_no_ai_cuts():
    # conftest sets AI_PROVIDER=ollama: no cloud AI, so the step is skipped (no slow local model).
    assert trim.find_unneeded(_words(SPEECH)) == (set(), 0)


def test_ai_cuts_the_marked_phrase(monkeypatch):
    w = _words(SPEECH)
    monkeypatch.setattr(llm, "cloud_available", lambda: True)
    monkeypatch.setattr(llm, "call_json", lambda *a, **k: ({"remove": [{"phrase": 3, "reason": "filler"}, {"phrase": 4}]}, "test"))
    drop, n = trim.find_unneeded(w)
    assert n == 2 and " ".join(w[i]["text"] for i in sorted(drop)) == "You know, so yeah."


def test_last_phrase_and_bad_numbers_are_ignored(monkeypatch):
    w = _words(SPEECH)
    last = len(_phrases(w))
    monkeypatch.setattr(llm, "cloud_available", lambda: True)
    monkeypatch.setattr(llm, "call_json", lambda *a, **k: ({"remove": [last, 0, 99, "x", {"phrase": None}]}, "test"))
    assert trim.find_unneeded(w) == (set(), 0)


def test_too_big_a_cut_is_refused(monkeypatch):
    w = _words(SPEECH)
    monkeypatch.setattr(llm, "cloud_available", lambda: True)
    monkeypatch.setattr(llm, "call_json", lambda *a, **k: ({"remove": [1, 2, 3, 4, 5]}, "test"))
    assert trim.find_unneeded(w) == (set(), 0)


def test_ai_failure_means_no_cuts(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("quota")
    monkeypatch.setattr(llm, "cloud_available", lambda: True)
    monkeypatch.setattr(llm, "call_json", boom)
    assert trim.find_unneeded(_words(SPEECH)) == (set(), 0)
