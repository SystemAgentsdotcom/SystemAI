from app.services import brands, jobs
from app.services.render import build_props

KIT = {"name": "Acme", "bg": "#112233", "text": "#ffffff", "accent": "#FF6600", "accent2": "#00AAFF",
       "title_font": "Poppins", "body_font": "DM Sans", "uppercase": True, "subtitle_style": "outline",
       "backdrop": "rays", "emphasis": "serif_italic"}


def test_starter_kits_exist(signed_in):
    ids = [b["id"] for b in signed_in.get("/api/brands").json()]
    assert ids[:3] == ["modern", "bold", "minimal"]


def test_brands_need_password(client):
    assert client.get("/api/brands").status_code == 401


def test_create_update_delete(signed_in):
    r = signed_in.post("/api/brands", json=KIT)
    assert r.status_code == 201
    kit = r.json()
    assert kit["accent"] == "#FF6600" and kit["text"] == "#FFFFFF"
    assert jobs.valid_template(kit["id"])

    r = signed_in.put(f"/api/brands/{kit['id']}", json={**KIT, "name": "Acme 2", "accent": "#00FF00"})
    assert r.status_code == 200 and r.json()["name"] == "Acme 2"

    assert signed_in.delete(f"/api/brands/{kit['id']}").status_code == 204
    assert not jobs.valid_template(kit["id"])
    assert signed_in.delete(f"/api/brands/{kit['id']}").status_code == 404


def test_invalid_kits_are_refused(signed_in):
    assert signed_in.post("/api/brands", json={**KIT, "bg": "red"}).status_code == 400
    assert signed_in.post("/api/brands", json={**KIT, "title_font": "Comic Sans"}).status_code == 400
    assert signed_in.post("/api/brands", json={**KIT, "name": "  "}).status_code == 400
    assert signed_in.post("/api/brands", json={**KIT, "backdrop": "sparkles"}).status_code == 400


def test_render_look():
    brands.list_brands()
    # An untouched starter kit keeps its hand-tuned built-in theme.
    assert brands.render_look("bold") == ("bold", None)
    # An edited or new kit is sent to the renderer as a brand look.
    kit = brands.create(KIT)
    template, look = brands.render_look(kit["id"])
    assert template == "modern" and look["title_font"] == "Poppins" and "name" not in look
    props = build_props("abc", template, [], [], [], 2.0, "en", True, brand=look)
    assert props["brand"]["accent"] == "#FF6600" and props["template"] == "modern"
    # Unknown or deleted kits fall back to Modern.
    assert brands.render_look("nope") == ("modern", None)
    brands.delete(kit["id"])
