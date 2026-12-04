"""Photo enhancement for property tours (AI upscaling + gentle clean-up)."""
import numpy as np
import pytest
from PIL import Image

from app.services import enhance, tour


def _photo(w=160, h=120, noise=0.0, seed=0):
    """A synthetic 'room': smooth wall gradient, a window and some edges."""
    y, x = np.mgrid[0:h, 0:w]
    img = np.stack([120 + 60 * x / w, 110 + 40 * y / h, 100 + 30 * (x + y) / (w + h)], -1)
    img[h // 4: h // 2, w // 3: w // 2] = [230, 235, 240]
    img[:, w // 5: w // 5 + 3] = 40
    img = img + np.random.default_rng(seed).normal(0, noise, img.shape)
    return np.clip(img, 0, 255).astype(np.uint8)


def test_noise_is_measured_in_smooth_areas():
    assert enhance.noise_level(_photo()) < 1.5
    assert enhance.noise_level(_photo(noise=10)) > 4


@pytest.mark.skipif(not enhance.available(), reason="upscaler model or onnxruntime missing")
def test_small_photo_is_upscaled_to_the_target():
    out, rep = enhance.enhance(_photo(), 640)
    assert rep["upscaled"] and max(out.shape[:2]) == 640
    assert out.shape[1] / out.shape[0] == pytest.approx(160 / 120, rel=0.02)


def test_noisy_photo_is_cleaned():
    noisy = _photo(320, 240, noise=12)
    out, rep = enhance.enhance(noisy, 320)
    assert rep["denoised"] and not rep["upscaled"]
    assert enhance.noise_level(out) < enhance.noise_level(noisy) / 2


def test_good_photo_is_barely_changed():
    img = _photo(640, 480)
    out, rep = enhance.enhance(img, 640)
    assert not rep["upscaled"] and not rep["denoised"]
    assert np.abs(out.astype(int) - img.astype(int)).mean() < 16


def test_tour_setting_defaults_on_and_can_be_switched_off():
    assert tour.clean_settings({})["enhance"] is True
    assert tour.clean_settings({"enhance": False})["enhance"] is False


def test_prepare_photo_enhances_and_falls_back(tmp_path, monkeypatch):
    src = tmp_path / "small.jpg"
    Image.fromarray(_photo()).save(src, quality=60)
    info = {}
    w, h = tour.prepare_photo(src, tmp_path / "a.jpg", enhance=True, report=info)
    assert (w, h) == Image.open(tmp_path / "a.jpg").size and "noise" in info
    if enhance.available():
        assert max(w, h) == tour.MAX_SIDE
    # A failing enhancement never fails the tour: the photo is used as it is.
    def boom(*a, **k):
        raise RuntimeError("model broken")
    monkeypatch.setattr(enhance, "enhance", boom)
    assert tour.prepare_photo(src, tmp_path / "b.jpg", enhance=True) == (160, 120)
    assert tour.prepare_photo(src, tmp_path / "c.jpg") == (160, 120)
