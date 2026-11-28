"""Real-estate wording: number cards for prices and areas, and room icons."""
from app.services import icons
from app.services.planner import _first_number_scene, _keywords


def test_price_wins_over_area_and_gets_rupiah():
    s = _first_number_scene("Luas tanahnya 240 meter persegi dengan harga 4,5 miliar.")
    assert (s["prefix"], s["value"], s["suffix"], s["label"]) == ("Rp", 4.5, " miliar", "Harga")


def test_area_gets_square_metres():
    s = _first_number_scene("Luas tanahnya 240 meter persegi.")
    assert (s["value"], s["suffix"], s["label"]) == (240.0, " m²", "Luas tanah")
    assert _first_number_scene("The house is 2,400 square feet")["suffix"] == " sqft"


def test_other_numbers_unchanged():
    s = _first_number_scene("Penjualan di cluster ini naik 30 persen tahun lalu.")
    assert (s["prefix"], s["value"], s["suffix"]) == ("", 30.0, "%")
    assert _first_number_scene("Dibangun tahun 2024") is None  # years are labels


def test_fillers_stay_out_of_headlines():
    assert _keywords("Em, lokasinya dekat tol dan sekolah internasional.") == "lokasinya dekat tol sekolah"


def test_room_icons():
    assert icons.resolve(None, "Kamar tidur utama luas dengan walk in closet.") == "bed-double"
    assert icons.resolve(None, "Dapurnya ada kitchen island") == "chef-hat"
    assert icons.resolve(None, "Kolam renang pribadi") == "waves-ladder"
    assert icons.strict("lokasinya") == "map-pin"
