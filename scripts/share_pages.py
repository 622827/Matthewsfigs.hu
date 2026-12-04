#!/usr/bin/env python3
"""Shareable product links with a proper link preview (Messenger, Facebook, Viber, WhatsApp…).

Link previews are made by crawlers that do NOT run JavaScript, so termek.html?no=… always showed the
generic site picture. For every product this script writes a tiny static page  t/<no>.html
(served by GitHub Pages as  https://matthewsfigs.hu/t/<no>) that carries the product's own
title, description and picture in its Open Graph tags, and sends visitors on to termek.html?no=<no>.
The product page then shows /t/<no> in the address bar, so whatever gets copied and pasted is the
link with the right preview.

Preview pictures (1200×630, the size Messenger/Facebook show large):
  products in stock / pre-order -> assets/og/<no>.jpg, the product photo on the site's cream background
  every other product           -> BrickLink's / Rebrickable's catalogue picture, linked directly
assets/og/index.json remembers which source picture each one was made from; only new or changed ones
are rebuilt. No prices in the preview on purpose: Facebook keeps previews for days.

Output: t/<no>.html, t/index.json (list of numbers that have a page), assets/og/<no>.jpg, assets/og/index.json
Requires: pip install pillow
"""
import hashlib, html, io, json, re, sys, urllib.request
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SITE = "https://matthewsfigs.hu"
BRAND = "Matthew's Fig Supply Co."
OUT = ROOT / "t"
OG = ROOT / "assets" / "og"
BG = (245, 241, 227)          # the site's cream background
W, H = 1200, 630
IMG = "https://img.bricklink.com/ItemImage/"
UA = {"User-Agent": "Mozilla/5.0 matthewsfigs.hu"}
OG_VERSION = 1                 # raise to rebuild every preview picture after a design change


def load(p, default):
    try:
        return json.loads((ROOT / p).read_text())
    except Exception:
        return default


def unent(s):
    return html.unescape(str(s or "")).strip()


def short_no(no, typ):
    return re.sub(r"-1$", "", no) if typ == "SET" else no


def fig_img(no):
    return f"https://cdn.rebrickable.com/media/sets/{no}.jpg" if no.startswith("fig-") else f"{IMG}MN/0/{no}.png"


# ---------- which products exist and what we know about them ----------
def catalogue():
    inv = load("data/inventory.json", {}).get("items", [])
    det = load("data/details.json", {}).get("items", {})
    graph = load("data/graph.json", {})
    items = {}

    def put(no, **kw):
        if not no:
            return
        cur = items.setdefault(no, {"no": no})
        for k, v in kw.items():
            if v not in (None, "", 0) and not cur.get(k):
                cur[k] = v

    for i in inv:   # our own stock first: its status wins
        status = "pre" if i.get("preorder") else "in"
        prev = items.get(i["no"], {}).get("status")
        put(i["no"], type=i["type"], name=unent(i["name"]), stock=True, img=i.get("img"))
        if prev != "in":
            items[i["no"]]["status"] = status
    for no, d in det.items():
        put(no, type=d.get("type") or ("SET" if re.search(r"-\d+$", no) else "MINIFIG"), name=unent(d.get("name")))
        for f in d.get("minifigs") or []:
            put(f.get("no"), type="MINIFIG", name=unent(f.get("name")))
        for v in d.get("versions") or []:
            put(v.get("no"), type="SET", name=unent(v.get("name")), img=v.get("img"))
        for s in d.get("sets") or []:
            put(s.get("no"), type="SET", name=unent(s.get("name")))
    for no, v in (graph.get("sets") or {}).items():
        put(no, type="SET", name=unent(v[0]))
    for no, name in (graph.get("figs") or {}).items():
        put(no, type="MINIFIG", name=unent(name))
    for it in items.values():
        it.setdefault("type", "SET" if re.search(r"-\d+$", it["no"]) else "MINIFIG")
        it.setdefault("name", it["no"])
        it.setdefault("status", "src")
        d = det.get(it["no"]) or {}
        it["year"], it["pieces"], it["theme"] = d.get("year"), d.get("pieces"), d.get("category")
        it["photos"] = d.get("photos") or []
    aliases = {a: t for a, t in (graph.get("alias") or {}).items() if t in items}
    return items, aliases


# ---------- preview pictures ----------
def source_for(it):
    """The picture a preview is made from: local file (no download) or URL."""
    no = it["no"]
    if it["type"] == "SET":
        box = ROOT / "assets" / "boxes" / f"{no}-front.jpg"
        if box.exists():
            return f"local:assets/boxes/{no}-front.jpg"
        front = next((u for u in it["photos"] if re.search(r"_box[1-4]_|/sets/images/", u, re.I)), None)
        return front or f"{IMG}SN/0/{no}.png"
    fig = ROOT / "assets" / "figs" / f"{no}.webp"
    if fig.exists() and (load("assets/figs/index.json", {}).get(no)):
        return f"local:assets/figs/{no}.webp"
    return it.get("img") or fig_img(no)


def open_src(src):
    if src.startswith("local:"):
        return Image.open(ROOT / src[6:])
    req = urllib.request.Request(src, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        return Image.open(io.BytesIO(r.read()))


def compose(im, is_fig):
    """Product picture centred on a 1200×630 cream card (white catalogue backgrounds blended away)."""
    im = im.convert("RGBA")
    # a plain white photo background becomes transparent, so the product sits on the cream card
    if im.getextrema()[3][0] == 255:
        px = im.load(); w, h = im.size
        corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1]]
        if all(min(c[:3]) >= 245 for c in corners):
            from PIL import ImageChops, ImageOps
            g = ImageOps.grayscale(im.convert("RGB"))
            mask = g.point(lambda v: 0 if v >= 250 else 255)
            # only the white that touches the edge (flood fill from the corners), not white parts of the model
            from PIL import ImageDraw
            m = mask.convert("L").copy()
            for xy in [(0, 0), (w - 1, 0), (0, h - 1), (w - 1, h - 1)]:
                if m.getpixel(xy) == 0:
                    ImageDraw.floodfill(m, xy, 128)
            alpha = m.point(lambda v: 0 if v == 128 else 255)
            im.putalpha(ImageChops.multiply(im.getchannel("A"), alpha))
    bbox = im.getchannel("A").point(lambda v: 255 if v > 16 else 0).getbbox()
    if bbox:
        im = im.crop(bbox)
    box_w, box_h = (700, 560) if is_fig else (1100, 560)
    s = min(box_w / im.width, box_h / im.height)
    im = im.resize((max(1, round(im.width * s)), max(1, round(im.height * s))), Image.LANCZOS)
    card = Image.new("RGBA", (W, H), BG + (255,))
    card.alpha_composite(im, ((W - im.width) // 2, (H - im.height) // 2))
    logo = ROOT / "assets" / "logo-round.png"
    if logo.exists():
        lg = Image.open(logo).convert("RGBA"); lg.thumbnail((92, 92))
        card.alpha_composite(lg, (W - lg.width - 22, H - lg.height - 20))
    return card.convert("RGB")


def build_images(items):
    OG.mkdir(parents=True, exist_ok=True)
    idx_path = OG / "index.json"
    index = load("assets/og/index.json", {})
    made = failed = 0
    for it in items.values():
        if not it.get("stock"):
            continue
        no, src = it["no"], source_for(it)
        key = f"{OG_VERSION}|{src}"
        if index.get(no) == key and (OG / f"{no}.jpg").exists():
            continue
        try:
            compose(open_src(src), it["type"] != "SET").save(OG / f"{no}.jpg", "JPEG", quality=84, optimize=True, progressive=True)
            index[no] = key; made += 1
        except Exception as e:
            print(f"  {no}: nincs előnézeti kép ({e.__class__.__name__})", file=sys.stderr)
            failed += 1
    idx_path.write_text(json.dumps(index, indent=1, sort_keys=True))
    print(f"Előnézeti képek: {made} új, {failed} sikertelen.")
    return index


# ---------- the pages ----------
def describe(it):
    set_ = it["type"] == "SET"
    bits = []
    theme = it.get("theme")
    bits.append(f"LEGO® {theme} szett" if set_ and theme else "LEGO® szett" if set_ else
                f"Eredeti LEGO® {theme} minifigura" if theme else "Eredeti LEGO® minifigura")
    if set_ and it.get("pieces"):
        bits.append(f"{it['pieces']} elem")
    if it.get("year"):
        bits.append(str(it["year"]))
    bits.append({"in": "Raktáron" if not set_ else "Raktáron, bontatlan",
                 "pre": "Elfogyott – előrendelhető",
                 "src": "Egyedi rendelésre beszerezzük"}[it["status"]])
    return " · ".join(bits)


def page(it, og_index, as_no=None):
    no = it["no"]; shown = as_no or no
    sn = short_no(no, it["type"])
    title = f"{sn} {it['name']}" if it["name"] != no else sn
    desc = describe(it)
    if og_index.get(no) and (OG / f"{no}.jpg").exists():
        img, iw, ih = f"{SITE}/assets/og/{no}.jpg?v={hashlib.md5(og_index[no].encode()).hexdigest()[:8]}", W, H
    else:
        img, iw, ih = (source_for(it) if not source_for(it).startswith("local:") else f"{SITE}/{source_for(it)[6:]}"), None, None
    e = lambda s: html.escape(str(s), quote=True)
    target = "/termek.html?no=" + urllib.request.quote(shown, safe="")
    dims = f'\n<meta property="og:image:width" content="{iw}">\n<meta property="og:image:height" content="{ih}">' if iw else ""
    return f"""<!doctype html>
<html lang="hu">
<head>
<meta charset="utf-8">
<title>{e(title)} – {e(BRAND)}</title>
<meta name="description" content="{e(desc)}">
<link rel="canonical" href="{SITE}/t/{e(no)}">
<meta property="og:type" content="product">
<meta property="og:site_name" content="{e(BRAND)}">
<meta property="og:locale" content="hu_HU">
<meta property="og:url" content="{SITE}/t/{e(no)}">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:image" content="{e(img)}">{dims}
<meta property="og:image:alt" content="{e(title)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/assets/logo-round.png">
<script>location.replace({json.dumps(target)} + (location.search ? "&" + location.search.slice(1) : "") + location.hash);</script>
</head>
<body style="font-family:system-ui,sans-serif;background:#f5f1e3;text-align:center;padding:3rem 1rem">
<p><a href="{e(target)}">{e(title)}</a></p>
</body>
</html>
"""


def main():
    items, aliases = catalogue()
    og_index = build_images(items) if "--no-images" not in sys.argv else load("assets/og/index.json", {})
    OUT.mkdir(exist_ok=True)
    written = 0
    pages = {no: page(it, og_index) for no, it in items.items()}
    for a, t in aliases.items():
        if a not in pages:
            pages[a] = page(items[t], og_index, as_no=a)
    for no, body in pages.items():
        if "/" in no or no.startswith("."):
            continue
        f = OUT / f"{no}.html"
        if not f.exists() or f.read_text() != body:
            f.write_text(body); written += 1
    (OUT / "index.json").write_text(json.dumps(sorted(pages), separators=(",", ":")))
    print(f"Megosztási oldalak: {len(pages)} db, {written} új/módosult.")


if __name__ == "__main__":
    main()
