#!/usr/bin/env python3
"""Foxpost csomagfigyelő – a kiküldött csomagok állapota a hivatalos Foxpost WebAPI-ból.

A csomaglista titkosítva van a repóban (a nyilvános repóban így senki nem látja a
címzetteket és a csomagszámokat):

    PBKDF2-SHA256(PKG_PASSWORD, SALT, 600 000 kör) -> 48 bájt
        0..31   AES-256-GCM kulcs
        32..47  fájlazonosító  ->  data/p/<id>.json

Nyilvános csomagkövetés (rendeles.html): minden csomagszámhoz és rendelésszámhoz külön, kis
titkosított fájl készül, amelynek a kulcsa maga a szám (ugyanaz a séma, külön sóval):

    PBKDF2-SHA256(normalizált szám, TRACK_SALT, 600 000 kör) -> 48 bájt  ->  data/t/<id>.json

    A számok végigpróbálgatással kitalálhatók, ezért ezt a tartalmat NYILVÁNOSNAK kell tekinteni:
    csak a TRACK_KEYS mezői kerülhetnek bele (állapot, státuszkódok idővel, automaták azonosítója) –
    név, telefon, e-mail, cím, megjegyzés, tétel, ár, üzenet és felhasználónév soha.

Környezeti változók (GitHub Secrets):
    PKG_PASSWORD                       – a csomagoldal jelszava
    FOXPOST_USER, FOXPOST_PASS, FOXPOST_APIKEY – Foxpost üzleti fiók (Beállítások)
    PKG_CMD (opcionális)               – parancs a weboldalról / Gmail-importból:
        "enc:<iv>.<ct>"  titkosított JSON {"add":[{"code","note","src"}], "remove":[code], "note":{code:note},
                         "gh":"kulcs", "shop":{"addr","lat","lng"} (a raktár helye a térképhez; üres érték = törlés),
                         "aut":{code:automata-azonosító} (célautomata utólag),
                         "plat":{code:"fb"|"bl"|"web"} (honnan jött a rendelés),
                         "goal":{"amount":összeg,"cur":"EUR"} (havi eladási cél; null = törlés),
                         "dropped":{code:{"at":ISO idő,"apm":place_id}} (beraktuk az automatába; null = visszavonás)}
        vagy sima szöveg: soronként egy csomagszám, utána opcionálisan " | megjegyzés"

BrickLink (BL_* kulcsok): a feladásra váró rendelések az "orders", a már feladottak (SHIPPED) a "shipped" listába
kerülnek; a rendeléshez tartozó csomag megkapja a rendelés BrickLink-állapotát ("blSt", "blAt").

Kézi használat:
    python3 scripts/packages.py               # frissítés
    python3 scripts/packages.py show          # visszafejtett lista kiírása
"""
import base64, hashlib, html, json, os, re, sys, time, urllib.error, urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

SALT = b"matthewsfigs.hu/packages/v1"
TRACK_SALT = b"matthewsfigs.hu/track/v1"            # nyilvános csomagkövetés (data/t)
INBOX_SALT = b"matthewsfigs.hu/packages/inbox-v1"   # csak parancsok titkosítására (Gmail-import)
ROUNDS = 600_000
OUT = Path(__file__).resolve().parent.parent / "data" / "p"
TRACK_OUT = OUT.parent / "t"
TRACK_DAYS = 30                                       # ennyi napig kereshető a lezárt csomag
TRACK_KEYS = {"v", "kind", "stage", "history", "dest", "drop", "parcel", "updated"}
API = os.environ.get("FOXPOST_API", "https://webapi.foxpost.hu/api")

FINAL = {"RECEIVE", "HDRECEIVE", "RETURNDELIVERED", "BACKTOSENDER", "DESTROYED"}


def now():
    return datetime.now(timezone.utc).replace(microsecond=0)


def derive(password):
    raw = hashlib.pbkdf2_hmac("sha256", password.strip().encode(), SALT, ROUNDS, 48)
    return raw[:32], raw[32:].hex()


def inbox_key(password):
    return hashlib.pbkdf2_hmac("sha256", password.strip().encode(), INBOX_SALT, ROUNDS, 32)


def seal(key, obj):
    iv = os.urandom(12)
    ct = AESGCM(key).encrypt(iv, json.dumps(obj, ensure_ascii=False).encode(), None)
    return iv, ct


def load(key, fid):
    f = OUT / f"{fid}.json"
    if not f.exists():
        return {"packages": []}
    blob = json.loads(f.read_text())
    pt = AESGCM(key).decrypt(base64.b64decode(blob["iv"]), base64.b64decode(blob["ct"]), None)
    return json.loads(pt)


def save(key, fid, data):
    iv, ct = seal(key, data)
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{fid}.json").write_text(json.dumps(
        {"v": 1, "iv": base64.b64encode(iv).decode(), "ct": base64.b64encode(ct).decode()}))


def norm(code):
    return re.sub(r"\s+", "", code or "").upper()


def parse_cmd(key, raw, ikey=None):
    raw = (raw or "").strip()
    if not raw:
        return {}
    if raw[:4] in ("enc:", "inb:"):
        iv_b64, ct_b64 = raw[4:].split(".", 1)
        k = key if raw.startswith("enc:") else ikey
        pt = AESGCM(k).decrypt(base64.b64decode(iv_b64), base64.b64decode(ct_b64), None)
        return json.loads(pt)
    if os.environ.get("GITHUB_ACTIONS"):
        sys.exit("Titkosítatlan parancs a nyilvános naplóban – elutasítva.")
    add = []
    for line in raw.replace(",", "\n").splitlines():
        code, _, note = line.partition("|")
        if norm(code):
            add.append({"code": norm(code), "note": note.strip(), "src": "gmail"})
    return {"add": add}


def when(d):
    """Időpont időzónával; a Foxpost időzóna nélküli ideje magyar idő. Ha nem értelmezhető: None."""
    try:
        t = datetime.fromisoformat(str(d))
    except ValueError:
        return None
    return t if t.tzinfo else t.replace(tzinfo=ZoneInfo("Europe/Budapest"))


def foxpost_events(p):
    return [h for h in p.get("history") or [] if h.get("s") and h["s"] != "CREATE"]


def valid_drop(p, v):
    """„Beraktam az automatába” – az idő nem lehet jövőbeli (5 perc óraeltérés belefér) és a csomag létrejötte előtti."""
    if not isinstance(v, dict) or not isinstance(v.get("at"), str) or not re.search(r"(?:Z|[+-]\d\d:\d\d)$", v["at"]):
        return None
    at, apm = when(v["at"]), str(v.get("apm") or "")
    if at is None or not re.fullmatch(r"\d{1,10}", apm) or foxpost_events(p) or p.get("status") not in (None, "CREATE"):
        return None
    made = [t for t in [when(p.get("added"))] + [when(h.get("d")) for h in p.get("history") or []] if t]
    if at > now() + timedelta(minutes=5) or (made and at < min(made).replace(second=0, microsecond=0)):
        return None
    return {"at": min(at, now()).astimezone(timezone.utc).replace(microsecond=0).isoformat(), "apm": apm}


def valid_shop(s):
    num = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool)
    return (isinstance(s, dict) and isinstance(s.get("addr"), str) and 0 < len(s["addr"].strip()) <= 200
            and num(s.get("lat")) and num(s.get("lng"))
            and 45.5 <= s["lat"] <= 48.8 and 15.9 <= s["lng"] <= 23.1)      # nagyjából Magyarország


def valid_goal(g):
    a = g.get("amount") if isinstance(g, dict) else None
    return (isinstance(a, (int, float)) and not isinstance(a, bool) and 0 < a <= 10_000_000      # NaN és végtelen is kiesik
            and isinstance(g.get("cur"), str) and re.fullmatch(r"[A-Z]{3}", g["cur"]) is not None)


PLATS = {"fb", "bl", "web"}                          # honnan jött a rendelés: Facebook, BrickLink, matthewsfigs.hu


def apply_cmd(data, cmd):
    pk = {p["code"]: p for p in data["packages"]}
    changed = False
    for a in cmd.get("add", []):
        code = norm(a.get("code"))
        if not code:
            continue
        if code in pk:
            if a.get("note") and not pk[code].get("note"):
                pk[code]["note"] = a["note"]
                changed = True
            continue
        p = {"code": code, "note": a.get("note", ""), "src": a.get("src", "kézi"),
             "added": now().isoformat(), **({"plat": a["plat"]} if a.get("plat") in PLATS else {})}
        data["packages"].append(p)
        pk[code] = p
        changed = True
    for code, note in (cmd.get("note") or {}).items():
        if norm(code) in pk:
            pk[norm(code)]["note"] = note
            changed = True
    if isinstance(cmd.get("gh"), str):      # a csomagoldal GitHub kulcsa (titkosítva marad a listában)
        if cmd["gh"].strip():
            data["gh"] = cmd["gh"].strip()
        else:
            data.pop("gh", None)
        changed = True
    for code, aut in (cmd["aut"].items() if isinstance(cmd.get("aut"), dict) else []):   # célautomata kézzel megadva
        code = norm(code)
        if code in pk and not aut and "aut" in pk[code]:
            del pk[code]["aut"]
            changed = True
        elif code in pk and isinstance(aut, (str, int)) and locker_id(aut, True):
            pk[code]["aut"] = locker_id(aut, True)
            changed = True
    for code, v in (cmd["plat"].items() if isinstance(cmd.get("plat"), dict) else []):   # melyik platformról jött
        if norm(code) in pk and v in PLATS and pk[norm(code)].get("plat") != v:
            pk[norm(code)]["plat"] = v
            changed = True
    for code, v in (cmd["dropped"].items() if isinstance(cmd.get("dropped"), dict) else []):   # beraktuk az automatába
        p = pk.get(norm(code))
        if p is None:
            continue
        if v is None:
            changed |= p.pop("dropped", None) is not None
        elif valid_drop(p, v):
            p["dropped"] = valid_drop(p, v)
            changed = True
    if "shop" in cmd:                       # a saját raktár helye a térképhez (titkosítva marad a listában)
        shop = cmd["shop"]
        if shop is None or shop == "" or shop == {}:
            data.pop("shop", None)
            changed = True
        elif valid_shop(shop):
            data["shop"] = {"addr": shop["addr"].strip(), "lat": float(shop["lat"]), "lng": float(shop["lng"])}
            changed = True
    if "goal" in cmd:                       # havi eladási cél (titkosítva marad a listában)
        if cmd["goal"] is None:
            changed |= data.pop("goal", None) is not None
        elif valid_goal(cmd["goal"]):
            data["goal"] = {"amount": round(float(cmd["goal"]["amount"]), 2), "cur": cmd["goal"]["cur"]}
            changed = True
    rm = {norm(c) for c in cmd.get("remove", [])}
    if rm:
        before = len(data["packages"])
        for p in data["packages"]:
            if p["code"] in rm:
                bl_mark(data, p)                # a kivett csomagot a BrickLink-szinkron ne vegye fel újra
        data["packages"] = [p for p in data["packages"] if p["code"] not in rm]
        changed |= len(data["packages"]) != before
    return changed


def track(code, auth, apikey):
    req = urllib.request.Request(f"{API}/tracking/{urllib.request.quote(code)}", headers={
        "Authorization": "Basic " + auth, "Api-key": apikey,
        "Content-Type": "application/json", "Accept": "application/json",
        "User-Agent": "matthewsfigs.hu csomagfigyelo"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        body = e.read()[:500].decode("utf-8", "replace")
        return e.code, {"_error": body}
    except Exception as e:  # hálózati hiba
        return 0, {"_error": str(e)[:200]}


def refresh(data):
    user, pw, apikey = (os.environ.get(k, "").strip() for k in ("FOXPOST_USER", "FOXPOST_PASS", "FOXPOST_APIKEY"))
    if not (user and pw and apikey):
        print("Nincsenek Foxpost kulcsok – lekérdezés kihagyva.")
        return
    auth = base64.b64encode(f"{user}:{pw}".encode()).decode()
    t = now()
    fails = 0
    for p in data["packages"]:
        # lezárt csomag: egy napig még nézzük (pl. visszaküldés), utána nem
        if p.get("final") and p.get("finalAt") and \
                datetime.fromisoformat(p["finalAt"]) < t - timedelta(days=1):
            continue
        code, res = track(p["code"], auth, apikey)
        p["checked"] = t.isoformat()
        if code == 200 and isinstance(res, dict) and res.get("traces") is not None:
            traces = res.get("traces") or []
            p.pop("error", None)
            p["clFox"] = res.get("clFox") or p["code"]
            p["eta"] = res.get("estimatedDelivery")
            p["sendType"] = res.get("sendType")
            p["parcelType"] = res.get("parcelType")
            p["related"] = res.get("relatedParcel")
            p["history"] = [{"s": tr.get("status"), "n": tr.get("longName") or tr.get("shortName"),
                             "sn": tr.get("shortName"), "d": tr.get("statusDate"),
                             "st": tr.get("statusStatidionId") or tr.get("statusStationId")}
                            for tr in traces]
            cur = p["history"][0] if p["history"] else {}
            p["status"] = cur.get("s")
            if p["status"] in FINAL:
                if not p.get("final"):
                    p["final"], p["finalAt"] = True, t.isoformat()
            else:
                p.pop("final", None); p.pop("finalAt", None)
        else:
            fails += 1
            p["error"] = {404: "A Foxpost nem ismeri ezt a csomagszámot (még).",
                          401: "Hibás Foxpost felhasználónév / jelszó.",
                          403: "A Foxpost elutasította (API-kulcs?).",
                          0: "A Foxpost nem érhető el."}.get(code, f"Foxpost hiba ({code})")
            p["errorDetail"] = str(res.get("_error", ""))[:300] if isinstance(res, dict) else ""
        time.sleep(0.3)
    data["checked"] = t.isoformat()
    print(f"Lekérdezve: {len(data['packages'])} csomag, {fails} hiba.")


# ---------- célautomata: a WebAPI nem adja vissza, a Foxpost nyilvános nyomkövető oldala viszont igen ----------
TRACK_PAGE = "https://foxpost.hu/csomagkovetes/?code="
DEST_TRIES, DEST_WAIT = 8, timedelta(hours=3)      # sikertelen kiolvasás után ennyiszer és ilyen ritkán próbáljuk újra


def parse_dest(page):
    """A „Kézbesítés módja” sor automata-hivatkozása (/~/hu5843) -> „hu5843”; házhoz szállításnál None."""
    m = re.search(r"<dt>\s*Kézbesítés módja\s*</dt>(.*?)(?:<dt>|</dl>|$)", page or "", re.S)
    a = re.search(r'href="(?:https://(?:www\.)?foxpost\.hu)?/~/([A-Za-z0-9]+)/?"', m.group(1)) if m else None
    return locker_id(a.group(1), True) if a else None


def fetch_dest(code):
    req = urllib.request.Request(TRACK_PAGE + urllib.request.quote(code), headers={
        "Accept": "text/html", "Accept-Language": "hu", "User-Agent": "matthewsfigs.hu csomagfigyelo"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return parse_dest(r.read(2_000_000).decode("utf-8", "replace"))


def fill_dest(data, fetch=fetch_dest):
    """Ahol nincs célautomata (a címke nem itt készült, vagy régi), ott kiolvassuk. A kézzel megadottat nem írja felül."""
    t, found, miss = now(), 0, 0
    for p in data["packages"]:
        tr = p.get("autTry") or {}
        if p.get("aut") or p.get("error") or tr.get("n", 0) >= DEST_TRIES or (tr.get("at") and datetime.fromisoformat(tr["at"]) > t - DEST_WAIT):
            continue
        if p.get("final") and p.get("finalAt") and datetime.fromisoformat(p["finalAt"]) < t - timedelta(days=TRACK_DAYS):
            continue
        try:
            dest = fetch(p["code"])
        except Exception as e:                  # a csomagfigyelőt nem állíthatja meg; csomagszám nem kerülhet a naplóba
            print(f"A célautomata most nem olvasható ({type(e).__name__}).")
            dest = None
        if dest:
            p["aut"] = dest
            p.pop("autTry", None)
            found += 1
        else:
            p["autTry"] = {"n": tr.get("n", 0) + 1, "at": t.isoformat()}
            miss += 1
        time.sleep(0.5)
    if found or miss:
        print(f"Célautomata: {found} kiolvasva, {miss} nem.")


# ---------- csomag létrehozása + címke (a csomagoldal "Csomagcímke létrehozása" gombja) ----------
JOBS = OUT / "j"


def creds():
    user, pw, apikey = (os.environ.get(k, "").strip() for k in ("FOXPOST_USER", "FOXPOST_PASS", "FOXPOST_APIKEY"))
    if not (user and pw and apikey):
        return None
    return base64.b64encode(f"{user}:{pw}".encode()).decode(), apikey


def api(method, path, body=None, pdf=False):
    auth, apikey = creds()
    req = urllib.request.Request(f"{API}{path}", method=method,
                                 data=None if body is None else json.dumps(body).encode(),
                                 headers={"Authorization": "Basic " + auth, "Api-key": apikey,
                                          "Content-Type": "application/json",
                                          "Accept": "application/pdf" if pdf else "application/json",
                                          "User-Agent": "matthewsfigs.hu csomagfigyelo"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            raw = r.read()
            return r.status, raw if pdf else json.loads(raw or b"{}")
    except urllib.error.HTTPError as e:
        raw = e.read()[:2000]
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"_error": raw.decode("utf-8", "replace")}


def errtext(res):
    """Foxpost hibaüzenet(ek) emberi formában."""
    out = []
    def walk(x):
        if isinstance(x, dict):
            if x.get("message") or x.get("field"):
                out.append(" ".join(str(v) for v in (x.get("field"), x.get("message")) if v))
            for k in ("errors", "parcels", "fieldErrors"):
                walk(x.get(k))
            if x.get("error") and isinstance(x["error"], str):
                out.append(x["error"])
            if x.get("_error"):
                out.append(str(x["_error"])[:200])
        elif isinstance(x, list):
            for y in x:
                walk(y)
    walk(res)
    hu = {"recipientName": "név", "recipientPhone": "telefonszám", "recipientEmail": "e-mail",
          "destination": "automata", "size": "méret", "cod": "utánvét", "INVALID_FORMAT": "hibás formátum",
          "INVALID_APM_ID": "ismeretlen", "REQUIRED": "hiányzik", "TOO_LONG": "túl hosszú"}
    txt = "; ".join(dict.fromkeys(o for o in out if o))[:400] or "ismeretlen hiba"
    for k, v in hu.items():
        txt = txt.replace(k, v)
    return txt


def write_job(key, rid, obj):
    JOBS.mkdir(parents=True, exist_ok=True)
    iv, ct = seal(key, obj)
    (JOBS / f"{rid}.json").write_text(json.dumps(
        {"v": 1, "iv": base64.b64encode(iv).decode(), "ct": base64.b64encode(ct).decode()}))


def create_parcels(key, data, jobs):
    done = data.setdefault("jobs", {})
    for j in jobs or []:
        rid = re.sub(r"[^a-f0-9]", "", str(j.get("rid", "")))[:32]
        if not rid or rid in done:
            continue
        if not creds():
            write_job(key, rid, {"ok": False, "error": "Nincsenek Foxpost kulcsok a GitHubon."})
            continue
        body = {"recipientName": j.get("nev", "")[:150], "recipientPhone": j.get("tel", ""),
                "recipientEmail": j.get("email", ""), "destination": str(j.get("aut", "")),
                "size": (j.get("size") or "s").lower(), "refCode": rid[:30]}
        if j.get("cod"):
            body["cod"] = int(j["cod"])
        if j.get("comment"):
            body["comment"] = str(j["comment"])[:50]
        st, res = api("POST", "/parcel?isWeb=true", [body])
        parcel = (res.get("parcels") or [{}])[0] if isinstance(res, dict) else {}
        code = parcel.get("clFoxId") or parcel.get("barcode") or parcel.get("newBarcode")
        if st not in (200, 201) or not code or res.get("valid") is False:
            print(f"Csomag létrehozása sikertelen ({st}).")
            write_job(key, rid, {"ok": False, "error": f"A Foxpost nem fogadta el: {errtext(res)}"})
            done[rid] = {"ok": False, "at": now().isoformat()}
            continue
        code = norm(code)
        note = j.get("note") or j.get("nev", "")
        if not any(p["code"] == code for p in data["packages"]):
            data["packages"].append({"code": code, "note": note, "src": "címke", "added": now().isoformat(),
                                     "status": "CREATE", **({"bl": str(j["bl"])} if j.get("bl") else {}),
                                     **({"aut": str(j["aut"])} if j.get("aut") else {}),
                                     **({"plat": "bl"} if j.get("bl") else {"plat": j["plat"]} if j.get("plat") in PLATS else {})})
        if j.get("bl"):
            data.setdefault("blDone", {})[str(j["bl"])] = code
        pdf = None
        for _ in range(3):
            pst, praw = api("POST", f"/label/{j.get('page') or 'A6'}", [code], pdf=True)
            if pst == 200 and isinstance(praw, bytes) and praw[:4] == b"%PDF":
                pdf = base64.b64encode(praw).decode()
                break
            time.sleep(3)
        write_job(key, rid, {"ok": True, "code": code, "pdf": pdf,
                             "error": None if pdf else "A csomag létrejött, de a címkét nem sikerült lekérni – a Foxpost felületén letöltheted."})
        done[rid] = {"ok": True, "code": code, "at": now().isoformat()}
        print("Csomag létrehozva" + (" + címke." if pdf else ", címke nélkül."))
    # régi címkefájlok és naplóbejegyzések takarítása (2 nap)
    lim = now() - timedelta(days=2)
    for rid, v in list(done.items()):
        if datetime.fromisoformat(v["at"]) < lim:
            done.pop(rid)
            f = JOBS / f"{rid}.json"
            if f.exists():
                f.unlink()


def cancel_parcels(key, data, items):
    """Még fel nem adott csomag sztornózása a Foxpostnál (DELETE /parcel/{barcode})."""
    done = data.setdefault("jobs", {})
    for it in items or []:
        rid = re.sub(r"[^a-f0-9]", "", str(it.get("rid", "")))[:32]
        code = norm(it.get("code"))
        if not rid or not code or rid in done:
            continue
        if not creds():
            write_job(key, rid, {"ok": False, "error": "Nincsenek Foxpost kulcsok a GitHubon."})
            continue
        st, res = api("DELETE", f"/parcel/{urllib.request.quote(code)}")
        ok = st in (200, 202, 204)
        if ok:
            for p in data["packages"]:
                if p["code"] == code:
                    bl_mark(data, p, cancelled=True)
            data["packages"] = [p for p in data["packages"] if p["code"] != code]
        write_job(key, rid, {"ok": ok, "code": code,
                             "error": None if ok else f"A Foxpost nem törölte ({st}): {errtext(res)}"})
        done[rid] = {"ok": ok, "at": now().isoformat()}
        print("Sztornó: " + ("sikeres." if ok else f"sikertelen ({st})."))


# ---------- BrickLink: a még fel nem adott rendelések a címkéhez, a feladottak a nyomon követéshez ----------
BL_OPEN = "PENDING,UPDATED,PROCESSING,READY,PAID,PACKED"
BL_SENT = "SHIPPED"          # a BrickLinken ez az egyetlen „elküldve, de még nincs lezárva” állapot
FILED_DAYS = 90              # irattárazott (filed) feladott rendelés csak akkor aktív, ha ennyi napon belül változott
ADD_DAYS = 45                # ennél régebben feladott rendelés Foxpost csomagját már nem vesszük fel magától
SHIP_FETCH, SHIP_FAILS = 40, 3                 # futásonként legfeljebb ennyi részletlekérés, illetve egymás utáni hiba
RECHECK, RECHECK_NONE = timedelta(hours=24), timedelta(hours=6)   # az utólag beírt követési számot csak a részletek mutatják


def bl_ids(p):
    """A csomaghoz tartozó BrickLink-rendelésszámok (egy csomagban több rendelés is mehet)."""
    ids = [str(x) for x in [p.get("bl"), *(p.get("blMore") or [])] if x]
    return list(dict.fromkeys(ids + re.findall(r"\b(?:BL|BRICKLINK)\s*#?\s*(\d{6,10})\b", str(p.get("note") or ""), re.I)))


def bl_mark(data, p, cancelled=False):
    """Megjegyzi, hogy a rendelésnek volt már csomagja a listában, így törlés után nem kerül vissza magától."""
    seen = data.setdefault("blSeen", {})
    for oid in bl_ids(p):
        codes = {*(seen.get(oid) or {}).get("c", []), norm(p["code"]), norm(p.get("clFox"))} - {""}
        seen[oid] = {"c": sorted(codes), **({"x": 1} if cancelled else {})}


def fox_codes(tracking):
    return list(dict.fromkeys(re.findall(r"CLFOX\d{8,20}", norm(str(tracking or "")))))


def has_tracking(tracking):
    """Van-e valódi követési szám? A mezőbe szöveg is írható, pl. „SENT WITHOUT TRACKING”. (Ugyanez: csomagok.html shipCarrier)"""
    t = str(tracking or "")
    return len(re.findall(r"\d", t)) >= 6 and not re.search(r"without|untracked|no tracking|nélkül|nincs", t, re.I)


def recent(row, days, unknown):
    t = when(row.get("date_status_changed") or row.get("date_ordered") or "")
    return unknown if t is None else t > now() - timedelta(days=days)


def bl_total(d):
    c, x = d.get("cost") or {}, d.get("disp_cost") or {}
    return (c.get("disp_grandtotal") or x.get("grand_total") or c.get("grandtotal") or c.get("grand_total"),
            c.get("display_currency_code") or (x.get("grand_total") and x.get("currency_code")) or c.get("currency_code"))


def bl_items(batches):
    flat = [x for batch in (batches or []) for x in (batch if isinstance(batch, list) else [batch])]
    return [{"no": (x.get("item") or {}).get("no"), "name": (x.get("item") or {}).get("name"),
             "type": (x.get("item") or {}).get("type"), "qty": x.get("quantity")} for x in flat][:40]


def bl_shipped(BL, data, rows, sent, complete):
    """data["shipped"]: a feladott rendelések, a lehető legkevesebb személyes adattal (cím, telefon, e-mail, üzenet nélkül).
    Amelyiknek van csomagja a listában, az itt nem szerepel. "hide": a csomagját Máté kivette a listából."""
    t, pk = now(), data["packages"]
    prev = {str(o["id"]): o for o in data.get("shipped") or []}
    items0 = {str(o["id"]): o.get("items") for o in data.get("orders") or []}
    seen, done = data.setdefault("blSeen", {}), data.get("blDone") or {}
    linked = {oid for p in pk for oid in bl_ids(p)}
    by_code = {c: p for p in pk for c in (norm(p["code"]), norm(p.get("clFox"))) if c}
    out, fetched, fails, added = [], 0, 0, 0
    for oid, r in sorted(sent.items(), key=lambda kv: str(kv[1].get("date_ordered") or ""), reverse=True):
        if oid in linked:
            continue
        rec = dict(prev.get(oid) or {"id": oid, "date": r.get("date_ordered"), "name": r.get("buyer_name") or "", "tracking": None})
        at = when(rec.get("detAt") or "")
        wait = RECHECK if has_tracking(rec.get("tracking")) else RECHECK_NONE
        if (at is None or rec.get("statusAt") != r.get("date_status_changed") or at < t - wait) and fetched < SHIP_FETCH and fails < SHIP_FAILS:
            fetched += 1
            try:
                d = BL.oauth_get(f"{BL.API}/orders/{oid}")
                items = rec.get("items") or items0.get(oid) or bl_items(BL.oauth_get(f"{BL.API}/orders/{oid}/items"))
                ship = d.get("shipping") or {}
                addr = ship.get("address") or {}
                total, cur = bl_total(d)
                rec.update({"name": (addr.get("name") or {}).get("full") or d.get("buyer_name") or rec["name"],
                            "country": addr.get("country_code") or "", "tracking": str(ship.get("tracking_no") or "")[:80],
                            "method": ship.get("method") or "", "sentAt": ship.get("date_shipped"),
                            "total": total, "cur": cur, "items": items, "detAt": t.isoformat()})
                fails = 0
            except (Exception, SystemExit) as e:
                fails += 1
                print(f"Egy feladott rendelés részletei nem érhetők el ({type(e).__name__}).")
        rec["status"], rec["statusAt"] = r.get("status"), r.get("date_status_changed")
        rec.pop("hide", None)
        codes, had = fox_codes(rec.get("tracking")), seen.get(oid)
        hits = [by_code[c] for c in codes if c in by_code]
        if hits:                                # a követési szám egy már meglévő csomagé
            for p in hits:
                if not p.get("bl"):
                    p["bl"] = oid
                else:
                    p["blMore"] = [*(p.get("blMore") or []), oid]
            continue
        if codes and not had and oid not in done and recent(r, ADD_DAYS, True):
            for c in codes:
                p = {"code": c, "note": f"BL #{oid} – {html.unescape(rec['name'])}".strip(" –"), "src": "bricklink", "added": t.isoformat(), "bl": oid, "plat": "bl"}
                pk.append(p)
                bl_mark(data, p)
                by_code[c] = p
                added += 1
            continue
        if not (had or {}).get("x"):            # sztornózott címkénél a rendelés látszik tovább
            known = {*(had or {}).get("c", []), norm(done.get(oid))}
            if known & set(codes) or (had and rec.get("detAt") and not has_tracking(rec.get("tracking"))):
                rec["hide"] = True
        out.append(rec)
    if not complete:                            # az irattárazottak listája most nem jött meg: ami onnan való volt, marad
        out += [o for oid, o in prev.items() if oid not in rows and oid not in linked]
    data["shipped"] = sorted(out, key=lambda o: str(o.get("date") or ""), reverse=True)
    print(f"BrickLink: {sum(not o.get('hide') for o in out)} feladott rendelés csomag nélkül, {added} csomag felvéve.")


def bl_sync(data):
    if not all(os.environ.get(k) for k in ("BL_CONSUMER_KEY", "BL_CONSUMER_SECRET", "BL_TOKEN", "BL_TOKEN_SECRET")):
        return
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import sync_bricklink as BL
    info = data.setdefault("blInfo", {})
    # A rendeléslista egyben jön (nincs lapozás), de az irattárazott (filed) rendeléseket külön kell kérni.
    try:
        unfiled = BL.oauth_get(f"{BL.API}/orders", {"direction": "in", "filed": "false"}) or []
    except (Exception, SystemExit) as e:
        info["error"] = f"{type(e).__name__}: {str(e)[:200]}"
        print(f"BrickLink rendelések most nem érhetők el ({type(e).__name__}).")
        return
    try:
        filed, complete = BL.oauth_get(f"{BL.API}/orders", {"direction": "in", "filed": "true"}) or [], True
    except (Exception, SystemExit) as e:
        filed, complete = [], False
        print(f"Az irattárazott BrickLink rendelések most nem érhetők el ({type(e).__name__}).")
    allrows = {str(r.get("order_id")): r for r in [*filed, *unfiled]}
    if complete and not allrows and info.get("statuses"):   # eddig voltak rendelések: az üres válasz hiba, nem nulla rendelés
        info["error"] = "üres rendeléslista"
        print("A BrickLink üres rendeléslistát adott – a korábbi adatok maradnak.")
        return
    info.pop("error", None); info.pop("probe", None); info.pop("keys", None)
    cnt = {}
    for r in allrows.values():
        cnt[r.get("status")] = cnt.get(r.get("status"), 0) + 1
    info["statuses"], info["at"] = cnt, now().isoformat()
    rows = [r for r in unfiled if r.get("status") in BL_OPEN.split(",")]
    inbox = {str(r.get("order_id")) for r in unfiled}
    sent = {oid: r for oid, r in allrows.items() if r.get("status") == BL_SENT and (oid in inbox or recent(r, FILED_DAYS, False))}
    bl_shipped(BL, data, allrows, sent, complete)
    for p in data["packages"]:                  # a csomagok rendelésének állapota, a lezártaké is
        r = next((allrows[x] for x in bl_ids(p) if x in allrows), None)
        if r:
            p["blSt"], p["blAt"] = r.get("status"), r.get("date_status_changed")
        bl_mark(data, p)
    if complete:                                # lezárt rendelésnél nincs mire emlékezni
        live = {BL_SENT, *BL_OPEN.split(",")}
        data["blSeen"] = {k: v for k, v in data["blSeen"].items() if (allrows.get(k) or {}).get("status") in live}
    # mezőnevek egy friss (akár már lezárt) rendelésből – a címkéhez szükséges adatok felderítéséhez
    old = {str(o["id"]): o for o in data.get("orders", [])}
    out = []
    for r in rows:
        oid = str(r.get("order_id"))
        prev = old.get(oid)
        try:
            d = BL.oauth_get(f"{BL.API}/orders/{oid}")
            items = BL.oauth_get(f"{BL.API}/orders/{oid}/items")
            try:
                msgs = BL.oauth_get(f"{BL.API}/orders/{oid}/messages")
            except (Exception, SystemExit):
                msgs = []
        except (Exception, SystemExit) as e:
            print(f"Egy rendelés részletei nem érhetők el ({type(e).__name__}).")
            if prev:
                out.append({**prev, "status": r.get("status")})
            continue
        ship = d.get("shipping") or {}
        addr = ship.get("address") or {}
        name = (addr.get("name") or {}).get("full") or d.get("buyer_name") or ""
        total, cur = bl_total(d)
        out.append({
            "_v": 2, "id": oid, "date": d.get("date_ordered"), "status": d.get("status"),
            "buyer": d.get("buyer_name"), "name": name, "email": d.get("buyer_email") or "",
            "phone": addr.get("phone_number") or addr.get("phone") or "",
            "country": addr.get("country_code") or "", "addr": addr.get("full") or "",
            "addrParts": {k: addr.get(k) for k in ("address1", "address2", "city", "postal_code") if addr.get(k)},
            "method": ship.get("method") or "", "tracking": ship.get("tracking_no") or "",
            "remarks": (d.get("remarks") or "")[:500],
            "pay": (d.get("payment") or {}).get("status") or "",
            "total": total, "cur": cur,
            "msgs": [{"from": m.get("from"), "to": m.get("to"), "subject": (m.get("subject") or "")[:120],
                      "body": re.sub(r"<[^>]+>", " ", m.get("body") or "")[:800], "at": m.get("dateSent") or m.get("date_sent")}
                     for m in (msgs or [])][-12:],
            "items": bl_items(items),
            "methodId": ship.get("method_id"),
        })
    data["orders"] = sorted(out, key=lambda o: o.get("date") or "", reverse=True)
    print(f"BrickLink: {len(out)} nyitott rendelés.")


# ---------- nyilvános csomagkövetés ----------
# a státuszkódok csoportjai – ugyanaz, mint a terkep.js-ben (DROPPED: mi jelöltük, hogy az automatában van)
T_ORIGIN = {"DROPPED", "C2CIN", "MPSIN", "C2BIN", "WBXIN"}
T_TODEPO = {"OPEROUT", "COLLECTED", "COLLECTSENT", "WBXOUT"}
T_DEPO = {"SORTIN", "INWAREHOUSE", "HDDEPO", "MISSORT"}
T_TOLOCK = {"SORTOUT", "HDSENT", "HDINTRANSIT", "HDCOURIER", "RESENT", "REDIRECT", "PREREDIRECT"}
T_LOCKER = {"OPERIN", "EXTOPERIN", "PREPAREDFORPD"}
T_DONE = {"RECEIVE", "HDRECEIVE"}
T_BACK = {"RETURNDELIVERED", "BACKTOSENDER", "RETURN", "RETURNED", "RETURNCOURIER", "EXTRETURN", "HDRETURN"}
T_PROBLEM = {"OVERTIMEOUT", "OVERTIMED", "HDUNDELIVERABLE", "BACKLOGINFULL", "BACKLOGINFAIL", "EMPTYSLOT", "DESTROYED"}


def track_norm(number):
    """Ugyanaz, mint a rendeles.js norm() függvénye: szóköz, kötőjel, # és a BL előtag nem számít."""
    s = re.sub(r"[^A-Z0-9]", "", str(number or "").upper())
    return re.sub(r"^(?:BRICKLINK|BL)(?=\d)", "", s)


def track_derive(number):
    return hashlib.pbkdf2_hmac("sha256", number.encode(), TRACK_SALT, ROUNDS, 48)


def track_stage(status):
    for stage, codes in (("drop", T_ORIGIN), ("todepot", T_TODEPO), ("depot", T_DEPO), ("tolocker", T_TOLOCK),
                         ("locker", T_LOCKER), ("done", T_DONE), ("back", T_BACK), ("problem", T_PROBLEM)):
        if status in codes:
            return stage
    return "label" if not status or status == "CREATE" else "transit"


def locker_id(v, own=False):
    """Automata azonosítója (pl. hu5689 vagy 1568263). A Foxpost állapotaiban lévő 1–3 jegyű értékről nem
    tudni biztosan, hogy az-e; amit mi választottunk ki (own), az igen."""
    v = str(v or "").strip()
    return v if re.fullmatch(r"[A-Za-z]{1,4}\d{1,8}|\d{%d,10}" % (1 if own else 4), v) else None


def track_parcel(p):
    """Egy csomag nyilvános adatai. A Foxpost szövegeit (sn, n) szándékosan nem másoljuk: csak a kód és az idő megy át."""
    hs, hist, status = list(p.get("history") or []), [], p.get("status")
    mark = p.get("dropped")
    if mark:                                   # a bejelölt feladás eseményként; a Foxpost eseménye felülírja
        fox = foxpost_events(p)
        first = when(fox[-1].get("d")) if fox else None
        if not any(h["s"] in T_ORIGIN for h in fox) and not (first and first < when(mark["at"])):
            k = next((i for i, h in enumerate(hs) if h.get("s") == "CREATE"), len(hs))
            hs.insert(k, {"s": "DROPPED", "d": mark["at"], "st": mark["apm"]})
        if not fox and status in (None, "CREATE"):
            status = "DROPPED"
    for h in hs:
        s, d = str(h.get("s") or ""), str(h.get("d") or "")
        if re.fullmatch(r"[A-Z0-9_]{2,24}", s) and re.fullmatch(r"\d{4}-\d\d-\d\d[T ][\d:.]{5,12}(?:Z|[+-]\d\d:?\d\d)?", d):
            hist.append({"s": s, "d": d})
    at = lambda codes, seq: next((h.get("st") for h in seq if h.get("s") in codes), None)
    out = {"v": 1, "stage": track_stage(status), "history": hist[:30]}
    dest = locker_id(p.get("aut"), True) or locker_id(at(T_LOCKER | T_DONE, hs))
    drop = (locker_id(mark["apm"], True) if mark else None) or locker_id(at(T_ORIGIN, hs[::-1])) or locker_id(at(T_TODEPO, hs[::-1]))   # „feladva” esemény nem mindig van
    if dest:
        out["dest"] = dest
    if drop:
        out["drop"] = drop
    return out


def track_wanted(data):
    """{normalizált szám: nyilvános tartalom} – csomagszám és rendelésszám szerint."""
    want, lim = {}, now() - timedelta(days=TRACK_DAYS)
    expired = set()
    for p in data["packages"]:
        orders = [track_norm(x) for x in (p.get("bl"), *(p.get("blMore") or []), p.get("ord")) if x]
        if p.get("final") and p.get("finalAt") and datetime.fromisoformat(p["finalAt"]) < lim:
            expired.update(orders)
            continue
        base, tail = track_parcel(p), norm(p["code"])[-4:]
        for o in orders:
            want[o] = {**base, "kind": "order", "parcel": tail}
        for c in {track_norm(p["code"]), track_norm(p.get("clFox"))} - {""}:
            want[c] = {**base, "kind": "parcel"}
    for o in data.get("orders") or []:         # nyitott BrickLink rendelés, csomag nélkül
        n = track_norm(o.get("id"))
        if n and n not in want and n not in expired:
            want[n] = {"v": 1, "kind": "order", "history": [],
                       "stage": "packed" if o.get("status") in ("PACKED", "READY") or n in (data.get("blDone") or {}) else "order"}
    for o in data.get("shipped") or []:        # feladott rendelés más szállítóval: csak annyit közlünk, hogy elindult
        n = track_norm(o.get("id"))
        if n and n not in want and n not in expired and not o.get("hide"):
            want[n] = {"v": 1, "kind": "order", "history": [], "stage": "transit"}
    return {k: v for k, v in want.items() if len(k) >= 5}


def track_sync(data, out=None):
    """data/t frissítése. Csak azt a fájlt írja újra, amelynek a tartalma változott; a lejártakat törli.
    Igazat ad vissza, ha az azonosítók gyorsítótára (data["trk"], a titkosított listában) változott."""
    out = Path(out or TRACK_OUT)
    want, cache = track_wanted(data), data.get("trk") or {}
    ids, new, wrote = set(), {}, 0
    for num, pub in want.items():
        raw = base64.b64decode(cache[num]) if num in cache else track_derive(num)
        new[num] = base64.b64encode(raw).decode()
        key, fid = raw[:32], raw[32:].hex()
        ids.add(fid)
        if not set(pub) <= TRACK_KEYS:
            raise ValueError("nem engedélyezett mező")
        f, old = out / f"{fid}.json", None
        if f.exists():
            try:
                b = json.loads(f.read_text())
                old = json.loads(AESGCM(key).decrypt(base64.b64decode(b["iv"]), base64.b64decode(b["ct"]), None))
            except Exception:
                old = None
        if old and {k: v for k, v in old.items() if k != "updated"} == pub:
            continue
        iv, ct = seal(key, {**pub, "updated": now().isoformat()})
        out.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps({"v": 1, "iv": base64.b64encode(iv).decode(), "ct": base64.b64encode(ct).decode()}))
        wrote += 1
    gone = [f for f in out.glob("*.json") if f.stem not in ids] if out.exists() else []
    for f in gone:
        f.unlink()
    if wrote or gone:
        print(f"Csomagkövetés: {wrote} fájl írva, {len(gone)} törölve.")
    changed = new != (data.get("trk") or {})
    data["trk"] = new
    return changed


def main():
    pw = os.environ.get("PKG_PASSWORD", "").strip()
    if not pw:
        print("Nincs PKG_PASSWORD – kihagyva.")
        return
    key, fid = derive(pw)
    data = load(key, fid)
    if len(sys.argv) > 1 and sys.argv[1] == "inboxkey":
        print(inbox_key(pw).hex())
        return
    if len(sys.argv) > 1 and sys.argv[1] == "show":
        print(json.dumps(data, ensure_ascii=False, indent=2))
        return
    old = json.dumps(data.get("packages"), sort_keys=True, ensure_ascii=False)
    old_checked = data.get("checked")
    bl_state = lambda: json.dumps([data.get("orders"), data.get("shipped"), data.get("blSeen"),
                                   bool((data.get("blInfo") or {}).get("error"))], sort_keys=True)
    old_bl = bl_state()
    cmd = parse_cmd(key, os.environ.get("PKG_CMD"), inbox_key(pw))
    apply_cmd(data, cmd)
    create_parcels(key, data, cmd.get("create"))
    cancel_parcels(key, data, cmd.get("cancel"))
    bl_sync(data)
    refresh(data)
    fill_dest(data)
    try:
        trk = track_sync(data)
    except Exception as e:                  # a nyilvános követés hibája ne állítsa meg a csomagfigyelőt
        print(f"A csomagkövetés frissítése nem sikerült ({type(e).__name__}).")
        trk = False
    # a "checked" mezőkön kívül változott-e valami?
    strip = lambda ps: json.dumps([{k: v for k, v in p.items() if k != "checked"} for p in ps or []],
                                  sort_keys=True, ensure_ascii=False)
    changed = strip(json.loads(old)) != strip(data["packages"]) or old_bl != bl_state()
    stale = not old_checked or datetime.fromisoformat(old_checked) < now() - timedelta(hours=3)
    if changed or stale or cmd or trk or os.environ.get("PKG_FORCE") == "true":
        save(key, fid, data)
        print("Mentve." if changed else "Mentve (időbélyeg).")
    else:
        print("Nincs változás.")


if __name__ == "__main__":
    main()
